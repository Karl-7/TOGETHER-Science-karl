/**
 * Node-only helpers for the experiment CLI and the library build: reading experiment folders,
 * loading the module registry and checking a folder end to end. Not exported from the browser entry.
 */
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { compile } from '@together/compiler';
import { ModuleDescriptor, type CompileReport, type CompilerDiagnostic, type ExperimentManifest } from '@together/protocol';
import { readManifest } from './archive.js';
import { checkFiles, diag, emptyFiles, type PackageFiles } from './format.js';
import { formatDiagnostic, sortDiagnostics } from './explain.js';

export interface DirReadResult {
  files: PackageFiles;
  diagnostics: CompilerDiagnostic[];
}

/** Reads every file under an experiment folder. Hidden files are skipped; symlinks are reported, never followed. */
export async function readExperimentDir(dir: string): Promise<DirReadResult> {
  const files = emptyFiles();
  const diagnostics: CompilerDiagnostic[] = [];
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = join(current, entry.name);
      const rel = relative(dir, full).split(sep).join('/');
      const stat = await lstat(full);
      if (stat.isSymbolicLink()) {
        diagnostics.push(diag('error', 'SYMLINK', rel, `"${rel}" is a symbolic link. Packages may only contain regular files.`, 'Replace the link with a copy of the file.'));
      } else if (stat.isDirectory()) {
        await walk(full);
      } else if (stat.isFile()) {
        files[rel] = new Uint8Array(await readFile(full));
      }
    }
  };
  await walk(dir);
  return { files, diagnostics };
}

/** Experiment folder names under `experiments/`, skipping `_template` and other `_`/`.` folders. */
export async function listExperimentIds(experimentsRoot: string): Promise<string[]> {
  const entries = await readdir(experimentsRoot, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('_') && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
}

/** Loads `registry/modules/*.json` as ModuleDescriptors. Missing folder means an empty registry. */
export async function loadRegistry(registryDir: string): Promise<{ modules: ModuleDescriptor[]; diagnostics: CompilerDiagnostic[] }> {
  const modules: ModuleDescriptor[] = [];
  const diagnostics: CompilerDiagnostic[] = [];
  const names = await readdir(registryDir).catch(() => [] as string[]);
  for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
    const path = `registry/modules/${name}`;
    try {
      const parsed = ModuleDescriptor.safeParse(JSON.parse(await readFile(join(registryDir, name), 'utf8')));
      if (parsed.success) modules.push(parsed.data);
      else diagnostics.push(diag('warning', 'REGISTRY_INVALID', path, `${path} is not a valid module description and was ignored: ${parsed.error.issues[0]?.message ?? 'invalid'}.`));
    } catch (err) {
      diagnostics.push(diag('warning', 'REGISTRY_INVALID', path, `${path} could not be read: ${(err as Error).message}.`));
    }
  }
  return { modules, diagnostics };
}

export interface CheckResult {
  id: string;
  files: PackageFiles;
  manifest?: ExperimentManifest;
  report?: CompileReport;
  diagnostics: CompilerDiagnostic[];
}

/** Everything `exp:validate` checks for one folder: package layout, manifest, folder name, and compilation. */
export async function checkExperimentDir(dir: string, id: string, registry: ModuleDescriptor[]): Promise<CheckResult> {
  const { files, diagnostics } = await readExperimentDir(dir);
  diagnostics.push(...checkFiles(files));
  const { manifest, diagnostics: manifestDiagnostics } = readManifest(files);
  diagnostics.push(...manifestDiagnostics);
  if (!manifest) return { id, files, diagnostics };
  if (manifest.id !== id) {
    diagnostics.push(diag('error', 'FOLDER_MISMATCH', '/id', `The folder is called "${id}" but experiment.yaml says id: ${manifest.id}.`, `Rename the folder to "${manifest.id}" or change the id.`));
  }
  let report: CompileReport;
  try {
    report = await compile(manifest, { registry });
  } catch (err) {
    diagnostics.push(diag('error', 'COMPILER_FAILED', '', `The compiler could not check this experiment: ${(err as Error).message}.`));
    return { id, files, manifest, diagnostics };
  }
  diagnostics.push(...report.diagnostics);
  return { id, files, manifest, report, diagnostics };
}

/** Plain-text block for one experiment, written for a teacher reading a terminal. */
export function renderCheck(result: CheckResult): string {
  const m = result.manifest;
  const head = m ? `${m.id}  ${m.version}  "${m.title}"` : result.id;
  const sorted = sortDiagnostics(result.diagnostics);
  const errors = sorted.filter((d) => d.severity === 'error').length;
  const warnings = sorted.filter((d) => d.severity === 'warning').length;
  const lines = [head];
  for (const d of sorted) lines.push(indent(formatDiagnostic(d, m)));
  const readiness = result.report ? ` - readiness: ${result.report.readiness}` : '';
  lines.push(
    sorted.length === 0
      ? `  OK - no problems found${readiness}`
      : `  ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}${readiness}`,
  );
  return lines.join('\n');
}

const indent = (text: string): string => text.split('\n').map((l) => `  ${l}`).join('\n');
