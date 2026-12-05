/**
 * The experiment package format: which files a package may hold, how big they may be, and the
 * content checks that keep packages free of code. Shared by packing, unpacking and validation,
 * so a folder that validates locally is exactly a folder that installs elsewhere.
 */
import type { CompilerDiagnostic, SourceKind } from '@together/protocol';

export const PACKAGE_FORMAT = 'together.package';
export const PACKAGE_FORMAT_VERSION = 1;
export const SUPPORTED_FORMAT_VERSIONS: readonly number[] = [1];
export const SUPPORTED_SCHEMAS: readonly string[] = ['together.experiment/0.1'];
export const MANIFEST_FILE = 'experiment.yaml';
export const META_FILE = 'together-package.json';
export const PACKAGE_EXTENSION = '.tgpkg';

const KiB = 1024;
const MiB = 1024 * KiB;

/** Size limits in bytes. Fixtures hold recorded runs, so they get the most room. */
export const LIMITS = {
  manifest: 256 * KiB,
  readme: 256 * KiB,
  content: 512 * KiB,
  fixture: 8 * MiB,
  asset: 4 * MiB,
  meta: 1 * MiB,
  total: 32 * MiB,
  files: 256,
} as const;

export type FileKind = 'manifest' | 'readme' | 'content' | 'fixture' | 'asset' | 'meta';
export type FixtureLabel = Extract<SourceKind, 'physical-recorded' | 'synthetic-fixture'>;

/** Files of a package, keyed by forward-slash path relative to the package root. */
export type PackageFiles = Record<string, Uint8Array>;
export type PackageFilesInput = Record<string, Uint8Array | string>;

const SIZE_LIMIT: Record<FileKind, number> = {
  manifest: LIMITS.manifest,
  readme: LIMITS.readme,
  content: LIMITS.content,
  fixture: LIMITS.fixture,
  asset: LIMITS.asset,
  meta: LIMITS.meta,
};

const CODE_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'pyc', 'pyw', 'exe', 'dll', 'so', 'dylib', 'bin',
  'html', 'htm', 'xhtml', 'shtml', 'php', 'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'wsf',
  'jar', 'class', 'wasm', 'msi', 'app', 'apk', 'com', 'scr', 'lnk', 'rb', 'pl', 'lua', 'ipynb',
]);

const ASSET_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'glb', 'gltf'];
const TEXT_ASSETS = new Set(['svg', 'gltf']);

export function diag(
  severity: CompilerDiagnostic['severity'],
  code: string,
  path: string,
  message: string,
  remedy?: string,
): CompilerDiagnostic {
  return { severity, code, path, message, remedies: remedy ? [{ label: remedy }] : [] };
}

export const hasErrors = (diagnostics: readonly CompilerDiagnostic[]): boolean =>
  diagnostics.some((d) => d.severity === 'error');

const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

const RESERVED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/** An empty file map with no prototype, so names like "__proto__" are ordinary keys. */
export const emptyFiles = (): PackageFiles => Object.create(null) as PackageFiles;

/** Size limit for a path's kind; unknown paths get the smallest limit (they are rejected later anyway). */
export function sizeLimitFor(path: string): number {
  const kind = classifyPath(path);
  return kind ? SIZE_LIMIT[kind] : LIMITS.manifest;
}

/** Rejects absolute paths, traversal, backslashes, hidden segments and odd characters. Returns a reason or null. */
export function unsafePathReason(path: string): string | null {
  if (path.length === 0) return 'empty file name';
  if (path.length > 200) return 'file name is longer than 200 characters';
  if (path.includes('\0')) return 'file name contains a NUL character';
  if (path.includes('\\')) return 'file name uses backslashes';
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return 'absolute path';
  const segments = path.split('/');
  for (const seg of segments) {
    if (seg === '..') return 'path leaves the package folder ("..")';
    if (seg === '' || seg === '.') return 'empty or "." path segment';
    if (seg.startsWith('.')) return 'hidden file or folder';
    if (RESERVED_SEGMENTS.has(seg)) return `"${seg}" is a reserved name`;
    if (!/^[\p{L}\p{N}._ -]+$/u.test(seg)) return `unsupported characters in "${seg}"`;
  }
  return null;
}

/** Which slot of the package format a path belongs to, or null if the format has no place for it. */
export function classifyPath(path: string): FileKind | null {
  if (path === MANIFEST_FILE) return 'manifest';
  if (path === 'README.md') return 'readme';
  if (path === META_FILE) return 'meta';
  if (/^content\/([a-z]{2,3}(-[A-Za-z0-9]{2,8})?\/)?[^/]+\.md$/.test(path)) return 'content';
  if (/^fixtures\/([^/]+\/)?[^/]+\.(ndjson|csv)$/i.test(path)) return 'fixture';
  if (/^assets\/([^/]+\/)?[^/]+$/.test(path) && ASSET_EXTENSIONS.includes(extensionOf(path))) return 'asset';
  return null;
}

/** Fixtures must say whether they were recorded on hardware or generated, by folder or file name. */
export function fixtureLabel(path: string): FixtureLabel | null {
  const lower = path.toLowerCase();
  if (/(^|[/._-])(synthetic|rehearsal)([/._-]|$)/.test(lower)) return 'synthetic-fixture';
  if (/(^|[/._-])recorded([/._-]|$)/.test(lower)) return 'physical-recorded';
  return null;
}

const startsWith = (bytes: Uint8Array, sig: readonly number[], at = 0): boolean =>
  sig.every((b, i) => bytes[at + i] === b);

const EXECUTABLE_SIGNATURES: { sig: number[]; what: string }[] = [
  { sig: [0x4d, 0x5a], what: 'a Windows program' },
  { sig: [0x7f, 0x45, 0x4c, 0x46], what: 'a Linux program' },
  { sig: [0xcf, 0xfa, 0xed, 0xfe], what: 'a macOS program' },
  { sig: [0xfe, 0xed, 0xfa, 0xce], what: 'a macOS program' },
  { sig: [0xfe, 0xed, 0xfa, 0xcf], what: 'a macOS program' },
  { sig: [0xca, 0xfe, 0xba, 0xbe], what: 'a compiled program' },
  { sig: [0x00, 0x61, 0x73, 0x6d], what: 'WebAssembly code' },
  { sig: [0x23, 0x21], what: 'a script ("#!")' },
  { sig: [0x50, 0x4b, 0x03, 0x04], what: 'a nested archive' },
];

const ASSET_SIGNATURE: Record<string, (b: Uint8Array) => boolean> = {
  png: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  jpeg: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  gif: (b) => startsWith(b, [0x47, 0x49, 0x46, 0x38]),
  webp: (b) => startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8),
  glb: (b) => startsWith(b, [0x67, 0x6c, 0x54, 0x46]),
};

const ACTIVE_CONTENT: { re: RegExp; what: string }[] = [
  { re: /<\s*script\b/i, what: 'a <script> tag' },
  { re: /<\s*(iframe|object|embed)\b/i, what: 'an embedded frame or object' },
  { re: /javascript\s*:/i, what: 'a javascript: link' },
  { re: /vbscript\s*:|data\s*:\s*text\/html/i, what: 'a script or HTML data link' },
  // Raw HTML with an event handler, including <img/onerror=...> and unquoted forms.
  { re: /<[a-z][^>]*[\s/"']on[a-z]+\s*=/i, what: 'an HTML event handler (onerror=, onload=...)' },
];

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Checks one file's name, type, size and content. */
export function checkFile(path: string, bytes: Uint8Array): CompilerDiagnostic[] {
  const out: CompilerDiagnostic[] = [];
  const unsafe = unsafePathReason(path);
  if (unsafe) {
    out.push(diag('error', 'UNSAFE_PATH', path, `"${path}" cannot be in a package: ${unsafe}.`, 'Keep every file inside the experiment folder with a plain name.'));
    return out;
  }
  const ext = extensionOf(path);
  if (CODE_EXTENSIONS.has(ext)) {
    out.push(diag('error', 'DISALLOWED_TYPE', path, `"${path}" is a .${ext} file. Packages may not contain code or web pages.`, 'Describe analysis with named operators in experiment.yaml and remove this file.'));
    return out;
  }
  const kind = classifyPath(path);
  if (!kind) {
    out.push(diag('error', 'UNEXPECTED_FILE', path, `"${path}" does not fit the package layout.`, 'Use experiment.yaml, README.md, content/*.md, fixtures/*.ndjson|csv or assets/* (png, jpg, webp, gif, svg, glb, gltf).'));
    return out;
  }
  const limit = SIZE_LIMIT[kind];
  if (bytes.length > limit) {
    out.push(diag('error', 'FILE_TOO_LARGE', path, `"${path}" is ${formatBytes(bytes.length)}; the limit for ${kind} files is ${formatBytes(limit)}.`, 'Shorten or compress the file.'));
    return out;
  }
  for (const { sig, what } of EXECUTABLE_SIGNATURES) {
    if (startsWith(bytes, sig)) {
      out.push(diag('error', 'EXECUTABLE_CONTENT', path, `"${path}" contains ${what}. Packages may not contain executable content.`, 'Remove the file.'));
      return out;
    }
  }
  const isText = kind !== 'asset' || TEXT_ASSETS.has(ext);
  if (isText) {
    let text: string;
    try {
      text = utf8.decode(bytes);
    } catch {
      out.push(diag('error', 'NOT_TEXT', path, `"${path}" should be UTF-8 text but is not.`, 'Save the file as UTF-8 text.'));
      return out;
    }
    for (const { re, what } of ACTIVE_CONTENT) {
      if (re.test(text)) {
        out.push(diag('error', 'EMBEDDED_SCRIPT', path, `"${path}" contains ${what}. Packages may not run code.`, 'Remove the script or link.'));
      }
    }
    if (ext === 'svg') {
      const problem = svgProblem(text);
      if (problem) out.push(diag('error', 'UNSAFE_SVG', path, `"${path}" cannot be used: ${problem}.`, 'Export a plain drawing (shapes, paths, text, gradients) without links, scripts, styles with url() or embedded content.'));
    }
  } else {
    const matches = ASSET_SIGNATURE[ext];
    if (matches && !matches(bytes)) {
      out.push(diag('error', 'TYPE_MISMATCH', path, `"${path}" does not contain a real .${ext} file.`, 'Re-export the file in the format its name says.'));
    }
  }
  if (kind === 'fixture' && !fixtureLabel(path)) {
    out.push(diag('error', 'FIXTURE_UNLABELLED', path, `"${path}" does not say whether it was recorded on hardware or generated.`, 'Put it in fixtures/recorded/ or fixtures/synthetic/, or include "recorded" or "synthetic" in its name.'));
  }
  return out;
}

/** Checks a whole file set: every file, the required manifest, file count and total size. */
export function checkFiles(files: PackageFiles, { allowMeta = false } = {}): CompilerDiagnostic[] {
  const out: CompilerDiagnostic[] = [];
  const paths = Object.keys(files);
  if (!paths.includes(MANIFEST_FILE)) {
    out.push(diag('error', 'MANIFEST_MISSING', MANIFEST_FILE, 'The package has no experiment.yaml.', 'Create one with npm run exp:new.'));
  }
  if (paths.length > LIMITS.files) {
    out.push(diag('error', 'TOO_MANY_FILES', '', `The package has ${paths.length} files; the limit is ${LIMITS.files}.`));
  }
  let total = 0;
  for (const path of paths) {
    const bytes = files[path]!;
    total += bytes.length;
    if (path === META_FILE && !allowMeta) {
      out.push(diag('error', 'RESERVED_FILE', path, `${META_FILE} is written by the packer and cannot be authored.`, 'Delete it from the experiment folder.'));
      continue;
    }
    out.push(...checkFile(path, bytes));
  }
  if (total > LIMITS.total) {
    out.push(diag('error', 'PACKAGE_TOO_LARGE', '', `The package holds ${formatBytes(total)}; the limit is ${formatBytes(LIMITS.total)}.`, 'Trim fixtures or assets.'));
  }
  if (!paths.includes('README.md')) {
    out.push(diag('warning', 'README_MISSING', 'README.md', 'The package has no README.md, so other teachers see no overview.'));
  }
  return out;
}

export function formatBytes(n: number): string {
  if (n < KiB) return `${n} B`;
  if (n < MiB) return `${(n / KiB).toFixed(n < 10 * KiB ? 1 : 0)} KiB`;
  return `${(n / MiB).toFixed(1)} MiB`;
}

export function toBytes(files: PackageFilesInput): PackageFiles {
  const enc = new TextEncoder();
  const out = emptyFiles();
  for (const [path, value] of Object.entries(files)) out[path] = typeof value === 'string' ? enc.encode(value) : value;
  return out;
}

/** True for paths whose bytes are text in the package format (manifest, readme, content, fixtures, svg/gltf). */
export function isTextPath(path: string): boolean {
  const kind = classifyPath(path);
  if (!kind || kind === 'meta') return false;
  return kind !== 'asset' || TEXT_ASSETS.has(extensionOf(path));
}

/**
 * CRLF and lone CR become LF in text files. A package's identity (its file checksums and package hash)
 * must not depend on the line-ending setting of the computer that packed it: the same experiment folder
 * checked out on Windows and on Linux has to produce the same package hash. Byte-level, so it is safe on
 * any UTF-8 text (0x0D never occurs inside a multi-byte sequence).
 */
export function normalizeLineEndings(bytes: Uint8Array): Uint8Array {
  if (!bytes.includes(0x0d)) return bytes;
  const out = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === 0x0d) {
      out[n++] = 0x0a;
      if (bytes[i + 1] === 0x0a) i++;
    } else out[n++] = b;
  }
  return out.slice(0, n);
}

// ---------------------------------------------------------------------------------------------
// SVG: an allowlist, not a blacklist. Only plain drawing elements, no links, no event handlers,
// no style url(), no DOCTYPE/entities. Anything the scanner cannot read is rejected.
// ---------------------------------------------------------------------------------------------

export const SVG_ELEMENTS: ReadonlySet<string> = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
  'defs', 'linearGradient', 'radialGradient', 'stop',
]);

const NAMED_ENTITIES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });

/** Decodes XML character references; returns null for anything else (custom entities need a DOCTYPE). */
function decodeEntities(value: string): string | null {
  let bad = false;
  const out = value.replace(/&([^;\s&]*);?/g, (_m, ref: string) => {
    const lower = ref.toLowerCase();
    let cp: number | undefined;
    if (/^#x[0-9a-f]+$/.test(lower)) cp = parseInt(lower.slice(2), 16);
    else if (/^#[0-9]+$/.test(lower)) cp = parseInt(lower.slice(1), 10);
    else if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, ref)) return NAMED_ENTITIES[ref]!;
    if (cp === undefined || cp > 0x10ffff) { bad = true; return ''; }
    return String.fromCodePoint(cp);
  });
  return bad ? null : out;
}

const SVG_TAG = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*\/?>/y;
const SVG_ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;

function attributeProblem(name: string, raw: string): string | null {
  const lname = name.toLowerCase();
  if (lname.startsWith('on')) return `event handler attribute "${name}"`;
  if (lname === 'href' || lname.endsWith(':href') || lname === 'xml:base') return `link attribute "${name}"`;
  const value = decodeEntities(raw);
  if (value === null) return `unknown entity in "${name}"`;
  // eslint-disable-next-line no-control-regex
  const compact = value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  if (compact.includes('script:')) return `script link in "${name}"`;
  if (lname === 'style' && /url\(|@import|expression\(/.test(compact)) return 'style with url(), @import or expression()';
  for (const m of compact.matchAll(/url\(['"]?([^)'"]*)/g)) {
    if (!m[1]!.startsWith('#')) return `"${name}" refers to something outside the drawing`;
  }
  return null;
}

/** Returns why an SVG is unsafe, or null if it only contains allowlisted drawing markup. */
export function svgProblem(text: string): string | null {
  const s = text.replace(/^\uFEFF/, '').replace(/^\s*<\?xml\s[^?<>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/<[!?]/.test(s)) return 'DOCTYPE, CDATA or processing instructions';
  let i = 0;
  let sawSvg = false;
  for (;;) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    SVG_TAG.lastIndex = lt;
    const m = SVG_TAG.exec(s);
    if (!m) return `unreadable markup near "${s.slice(lt, lt + 24)}"`;
    const [, closing, name, attrs] = m;
    if (!SVG_ELEMENTS.has(name!)) return `<${name}> is not an allowed SVG element`;
    if (!closing) {
      if (name === 'svg') sawSvg = true;
      for (const a of attrs!.matchAll(SVG_ATTR)) {
        const problem = attributeProblem(a[1]!, a[2] ?? a[3] ?? '');
        if (problem) return problem;
      }
    }
    i = SVG_TAG.lastIndex;
  }
  return sawSvg ? null : 'no <svg> root element';
}
