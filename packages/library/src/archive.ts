/**
 * Packing and unpacking `.tgpkg` archives: a zip of the experiment folder plus `together-package.json`,
 * which records the format version, manifest hash and a sha-256 for every file. Unpacking trusts
 * nothing: names, entry types, sizes, file types, checksums and schema version are all checked
 * before any file is handed back.
 */
import { Inflate, deflateSync, zipSync, type Zippable } from 'fflate';
import { parse as parseYaml } from 'yaml';
import { hashManifest, parseManifest } from '@together/compiler';
import type { CompilerDiagnostic, ExperimentManifest } from '@together/protocol';
import {
  LIMITS, MANIFEST_FILE, emptyFiles, sizeLimitFor, META_FILE, PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION, SUPPORTED_FORMAT_VERSIONS,
  SUPPORTED_SCHEMAS, checkFiles, classifyPath, diag, fixtureLabel, formatBytes, hasErrors, isTextPath, normalizeLineEndings, toBytes, unsafePathReason,
  type FileKind, type FixtureLabel, type PackageFiles, type PackageFilesInput,
} from './format.js';
import { sha256Hex } from './sha256.js';

export interface PackageFileEntry {
  path: string;
  size: number;
  sha256: string;
  kind: FileKind;
  label?: FixtureLabel;
}

/** Contents of `together-package.json`. */
export interface PackageMeta {
  format: typeof PACKAGE_FORMAT;
  formatVersion: number;
  experiment: { id: string; version: string; schema: string };
  manifestHash: string;
  /** sha-256 over the sorted (path, sha256) list: identifies the package contents, independent of packedAt. */
  packageHash: string;
  files: PackageFileEntry[];
  packedAt: string;
}

export interface PackResult {
  archive: Uint8Array;
  hash: string;
  manifestHash: string;
  manifest: ExperimentManifest;
  meta: PackageMeta;
  diagnostics: CompilerDiagnostic[];
}

export interface UnpackResult {
  ok: boolean;
  manifest?: ExperimentManifest;
  /** Package files (without together-package.json). Empty when the archive is rejected. */
  files: PackageFiles;
  meta?: PackageMeta;
  diagnostics: CompilerDiagnostic[];
}

export class PackageError extends Error {
  constructor(message: string, readonly diagnostics: CompilerDiagnostic[]) {
    super(message);
    this.name = 'PackageError';
  }
}

/** Fixed zip timestamp so the same files always produce the same archive bytes (apart from packedAt). */
const ZIP_MTIME = new Date(2000, 0, 1);
const STORED_EXTENSIONS = /\.(png|jpe?g|webp|gif|glb)$/i;
/** Entries larger than this must not expand more than MAX_RATIO times: real files never do, bombs always do. */
export const RATIO_CHECK_MIN_BYTES = 64 * 1024;
export const MAX_RATIO = 100;

/**
 * The most compressed bytes a deflate stream of `size` output bytes can need: stored blocks cost 5 bytes per
 * 64 KiB, and encoders fall back to them when compression would expand the data. Generous slack for
 * other zip tools; anything beyond it carries data the declared size cannot account for.
 */
export function maxDeflatedSize(size: number): number {
  return size + 5 * Math.ceil(size / 16384) + 1024;
}

/** Input is fed to the decoder in pieces this big, so one piece can never expand into much work. */
const INFLATE_CHUNK = 4 * 1024;

/** Compression level for a file: stored when already compressed, or when deflate would exceed MAX_RATIO. */
function levelFor(path: string, bytes: Uint8Array): 0 | 6 {
  if (STORED_EXTENSIONS.test(path)) return 0;
  if (bytes.length > RATIO_CHECK_MIN_BYTES && bytes.length > MAX_RATIO * deflateSync(bytes, { level: 6 }).length) return 0;
  return 6;
}

export function computePackageHash(entries: readonly { path: string; sha256: string }[]): string {
  const lines = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((e) => `${e.path}\0${e.sha256}\n`);
  return sha256Hex(lines.join(''));
}

/** Reads the manifest's `schema` field without full validation, so an unknown version gets a clear message. */
function schemaCheck(yamlText: string): CompilerDiagnostic | null {
  let schema: unknown;
  try {
    schema = (parseYaml(yamlText, { maxAliasCount: 50 }) as { schema?: unknown } | null)?.schema;
  } catch {
    return null; // syntax errors are reported by parseManifest
  }
  if (typeof schema === 'string' && !SUPPORTED_SCHEMAS.includes(schema)) {
    return diag('error', 'UNSUPPORTED_SCHEMA', `${MANIFEST_FILE}#/schema`, `This experiment uses schema "${schema}", which this version of TOGETHER Science cannot read (supported: ${SUPPORTED_SCHEMAS.join(', ')}).`, 'Update TOGETHER Science, or ask the author for a package in a supported schema.');
  }
  return null;
}

/** Parses and schema-checks experiment.yaml from a file set. */
export function readManifest(files: PackageFiles): { manifest?: ExperimentManifest; diagnostics: CompilerDiagnostic[] } {
  const bytes = files[MANIFEST_FILE];
  if (!bytes) return { diagnostics: [] };
  const text = new TextDecoder().decode(bytes);
  const schemaProblem = schemaCheck(text);
  if (schemaProblem) return { diagnostics: [schemaProblem] };
  const parsed = parseManifest(text);
  return { manifest: parsed.manifest, diagnostics: [...parsed.diagnostics] };
}

/** Packs an experiment folder's files into a `.tgpkg` archive. Throws PackageError if the files are not a valid package. */
export async function packExperiment(
  input: PackageFilesInput,
  options: { packedAt?: string } = {},
): Promise<PackResult> {
  const files = toBytes(input);
  for (const path of Object.keys(files)) if (isTextPath(path)) files[path] = normalizeLineEndings(files[path]!);
  const diagnostics = checkFiles(files);
  const { manifest, diagnostics: manifestDiagnostics } = readManifest(files);
  diagnostics.push(...manifestDiagnostics);
  if (hasErrors(diagnostics) || !manifest) {
    throw new PackageError('The experiment folder is not a valid package.', diagnostics);
  }

  const manifestHash = await hashManifest(manifest);
  const entries: PackageFileEntry[] = Object.keys(files).sort().map((path) => {
    const bytes = files[path]!;
    const kind = classifyPath(path)!;
    const label = kind === 'fixture' ? fixtureLabel(path) ?? undefined : undefined;
    return { path, size: bytes.length, sha256: sha256Hex(bytes), kind, ...(label ? { label } : {}) };
  });
  const meta: PackageMeta = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    experiment: { id: manifest.id, version: manifest.version, schema: manifest.schema },
    manifestHash,
    packageHash: computePackageHash(entries),
    files: entries,
    packedAt: options.packedAt ?? new Date().toISOString(),
  };

  const zippable: Zippable = {
    [META_FILE]: [new TextEncoder().encode(JSON.stringify(meta, null, 2) + '\n'), { mtime: ZIP_MTIME }],
  };
  for (const { path } of entries) {
    zippable[path] = [files[path]!, { mtime: ZIP_MTIME, level: levelFor(path, files[path]!) }];
  }
  return { archive: zipSync(zippable), hash: meta.packageHash, manifestHash, manifest, meta, diagnostics };
}

interface CentralEntry {
  name: string;
  isDirectory: boolean;
  isSymlink: boolean;
  isExecutable: boolean;
  encrypted: boolean;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Reads the zip central directory. fflate does not expose entry attributes, which we need to spot symlinks. */
function readCentralDirectory(bytes: Uint8Array): CentralEntry[] | string {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return 'not a package archive (no zip directory found)';
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) return 'archive uses zip64, which packages never need';
  const entries: CentralEntry[] = [];
  const decoder = new TextDecoder();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) return 'corrupt zip directory';
    const madeByOs = dv.getUint8(p + 5);
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const external = dv.getUint32(p + 38, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const unixMode = madeByOs === 3 ? external >>> 16 : 0;
    const fileType = unixMode & 0o170000;
    entries.push({
      name,
      isDirectory: name.endsWith('/') || fileType === 0o040000 || (external & 0x10) !== 0,
      isSymlink: fileType === 0o120000,
      isExecutable: fileType !== 0o040000 && (unixMode & 0o111) !== 0,
      encrypted: (flags & 1) !== 0,
      method,
      compressedSize,
      size,
      localOffset,
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/**
 * Inflates one entry, counting real output bytes as it streams: decoding stops the moment output passes
 * the declared size (checked against the limits beforehand), so a stream that claims less than it holds
 * costs at most one small input piece of work, never its full expansion.
 */
function extractEntry(bytes: Uint8Array, e: CentralEntry): Uint8Array | string {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lh = e.localOffset;
  if (lh + 30 > bytes.length || dv.getUint32(lh, true) !== 0x04034b50) return 'corrupt local header';
  const start = lh + 30 + dv.getUint16(lh + 26, true) + dv.getUint16(lh + 28, true);
  const end = start + e.compressedSize;
  if (end > bytes.length) return 'entry runs past the end of the archive';
  const data = bytes.subarray(start, end);
  if (e.method === 0) return e.compressedSize === e.size ? data.slice() : 'stored entry size mismatch';
  if (e.method !== 8) return `unsupported compression method ${e.method}`;
  if (e.compressedSize > maxDeflatedSize(e.size)) return 'compressed data is larger than its declared size can need';
  const out = new Uint8Array(e.size);
  let produced = 0;
  let overflow = false;
  const inflater = new Inflate((chunk) => {
    if (overflow) return;
    if (produced + chunk.length > e.size) {
      overflow = true;
      return;
    }
    out.set(chunk, produced);
    produced += chunk.length;
  });
  try {
    for (let i = 0; i < data.length && !overflow; i += INFLATE_CHUNK) {
      const end = Math.min(i + INFLATE_CHUNK, data.length);
      inflater.push(data.subarray(i, end), end === data.length);
    }
    if (data.length === 0) inflater.push(new Uint8Array(0), true);
  } catch (err) {
    return (err as Error).message;
  }
  if (overflow) return 'entry expands beyond its declared size';
  return produced === e.size ? out : 'entry is shorter than declared';
}

const reject = (diagnostics: CompilerDiagnostic[]): UnpackResult => ({ ok: false, files: emptyFiles(), diagnostics });

/** Opens a `.tgpkg` archive and verifies it completely. Nothing is returned unless every check passes. */
export async function unpackExperiment(bytes: Uint8Array): Promise<UnpackResult> {
  const diagnostics: CompilerDiagnostic[] = [];
  if (bytes.length > LIMITS.total + LIMITS.meta) {
    return reject([diag('error', 'PACKAGE_TOO_LARGE', '', `The archive is ${formatBytes(bytes.length)}; packages are limited to ${formatBytes(LIMITS.total)}.`)]);
  }
  const central = readCentralDirectory(bytes);
  if (typeof central === 'string') return reject([diag('error', 'NOT_A_PACKAGE', '', `This file cannot be opened: ${central}.`)]);

  // 1. Entry-level checks, before anything is decompressed.
  const seen = new Set<string>();
  let declaredTotal = 0;
  const fileEntries = central.filter((e) => !e.isDirectory || e.isSymlink);
  if (fileEntries.length > LIMITS.files + 1) {
    diagnostics.push(diag('error', 'TOO_MANY_FILES', '', `The archive has ${fileEntries.length} files; the limit is ${LIMITS.files}.`));
  }
  for (const e of central) {
    const unsafe = unsafePathReason(e.isDirectory ? e.name.replace(/\/$/, '') : e.name);
    if (unsafe) {
      diagnostics.push(diag('error', 'UNSAFE_PATH', e.name, `"${e.name}" cannot be in a package: ${unsafe}.`));
      continue;
    }
    if (e.isSymlink) diagnostics.push(diag('error', 'SYMLINK', e.name, `"${e.name}" is a symbolic link. Packages may only contain regular files.`));
    else if (e.isDirectory) continue;
    else if (e.isExecutable) diagnostics.push(diag('error', 'EXECUTABLE_CONTENT', e.name, `"${e.name}" is marked as executable. Packages may not contain programs.`));
    if (e.encrypted) diagnostics.push(diag('error', 'ENCRYPTED_ENTRY', e.name, `"${e.name}" is encrypted and cannot be checked.`));
    const limit = e.name === META_FILE ? LIMITS.meta : sizeLimitFor(e.name);
    if (e.size > limit) {
      diagnostics.push(diag('error', 'FILE_TOO_LARGE', e.name, `"${e.name}" expands to ${formatBytes(e.size)}; the limit for this kind of file is ${formatBytes(limit)}.`));
    } else if (e.method === 8 && e.compressedSize > maxDeflatedSize(e.size)) {
      diagnostics.push(diag('error', 'COMPRESSION_BOMB', e.name, `"${e.name}" carries ${formatBytes(e.compressedSize)} of compressed data for a declared ${formatBytes(e.size)}; the archive was crafted to expand beyond its stated size.`));
    } else if (e.size > RATIO_CHECK_MIN_BYTES && e.size > MAX_RATIO * e.compressedSize) {
      diagnostics.push(diag('error', 'COMPRESSION_BOMB', e.name, `"${e.name}" expands ${Math.round(e.size / Math.max(1, e.compressedSize))} times; packages never compress more than ${MAX_RATIO} times.`));
    }
    if (seen.has(e.name)) diagnostics.push(diag('error', 'DUPLICATE_ENTRY', e.name, `"${e.name}" appears twice in the archive.`));
    seen.add(e.name);
    declaredTotal += e.size;
  }
  if (declaredTotal > LIMITS.total + LIMITS.meta) {
    diagnostics.push(diag('error', 'PACKAGE_TOO_LARGE', '', `The archive expands to ${formatBytes(declaredTotal)}; packages are limited to ${formatBytes(LIMITS.total)}.`));
  }
  if (hasErrors(diagnostics)) return reject(diagnostics);

  // 2. Decompress regular files only, each bounded by its checked declared size.
  const raw = emptyFiles();
  for (const e of central) {
    if (e.isDirectory) continue;
    const data = extractEntry(bytes, e);
    if (typeof data === 'string') return reject([diag('error', 'NOT_A_PACKAGE', e.name, `The archive is damaged at "${e.name}": ${data}.`)]);
    raw[e.name] = data;
  }

  // 3. Package metadata and format version.
  const metaBytes = raw[META_FILE];
  if (!metaBytes) return reject([diag('error', 'META_MISSING', META_FILE, `The archive has no ${META_FILE}, so it is not a TOGETHER Science package.`)]);
  let meta: PackageMeta;
  try {
    meta = JSON.parse(new TextDecoder().decode(metaBytes)) as PackageMeta;
  } catch {
    return reject([diag('error', 'META_INVALID', META_FILE, `${META_FILE} is not valid JSON.`)]);
  }
  if (meta?.format !== PACKAGE_FORMAT || !Array.isArray(meta.files)) {
    return reject([diag('error', 'META_INVALID', META_FILE, `${META_FILE} is not a TOGETHER Science package description.`)]);
  }
  if (!SUPPORTED_FORMAT_VERSIONS.includes(meta.formatVersion)) {
    return reject([diag('error', 'UNSUPPORTED_FORMAT_VERSION', META_FILE, `The package uses format version ${String(meta.formatVersion)}; this version of TOGETHER Science reads ${SUPPORTED_FORMAT_VERSIONS.join(', ')}.`, 'Update TOGETHER Science.')]);
  }

  // 4. File layout, types, sizes and content.
  diagnostics.push(...checkFiles(raw, { allowMeta: true }));

  // 5. Checksums: every file listed, every listed file present and unchanged.
  const files = emptyFiles();
  for (const [path, data] of Object.entries(raw)) if (path !== META_FILE) files[path] = data;
  const listed = new Map<string, PackageFileEntry>(meta.files.map((f) => [f.path, f]));
  for (const [path, data] of Object.entries(files)) {
    const entry = listed.get(path);
    if (!entry) diagnostics.push(diag('error', 'UNLISTED_FILE', path, `"${path}" is in the archive but not in ${META_FILE}; it may have been added after packing.`));
    else if (entry.size !== data.length || entry.sha256 !== sha256Hex(data)) {
      diagnostics.push(diag('error', 'CHECKSUM_MISMATCH', path, `"${path}" does not match its recorded checksum; the package was changed or damaged after packing.`, 'Download the package again from its source.'));
    }
  }
  for (const path of listed.keys()) {
    if (!(path in files)) diagnostics.push(diag('error', 'FILE_MISSING', path, `"${path}" is listed in ${META_FILE} but missing from the archive.`));
  }
  if (meta.packageHash !== computePackageHash(meta.files)) {
    diagnostics.push(diag('error', 'CHECKSUM_MISMATCH', META_FILE, 'The package hash does not match its file list.'));
  }

  // 6. The manifest itself: schema version, validity, and that it is the manifest that was hashed.
  const { manifest, diagnostics: manifestDiagnostics } = readManifest(files);
  diagnostics.push(...manifestDiagnostics);
  if (manifest) {
    const actual = await hashManifest(manifest);
    if (actual !== meta.manifestHash) {
      diagnostics.push(diag('error', 'CHECKSUM_MISMATCH', MANIFEST_FILE, 'The experiment does not match the manifest hash recorded when it was packed.'));
    }
    if (manifest.id !== meta.experiment?.id || manifest.version !== meta.experiment?.version) {
      diagnostics.push(diag('error', 'META_INVALID', META_FILE, `${META_FILE} describes ${meta.experiment?.id}@${meta.experiment?.version} but the manifest is ${manifest.id}@${manifest.version}.`));
    }
  }

  if (hasErrors(diagnostics) || !manifest) return reject(diagnostics);
  return { ok: true, manifest, files, meta, diagnostics };
}
