// Sibling packages evolve independently. Load them lazily and read exports by name, so a package
// that is missing an export (or fails to load) degrades to a local path instead of breaking a page.
type Mod = 'library' | 'planner' | 'compiler' | 'units';
type AnyFn = (...args: never[]) => unknown;

const importers: Record<Mod, () => Promise<unknown>> = {
  library: () => import('@together/library'),
  planner: () => import('@together/planner'),
  compiler: () => import('@together/compiler'),
  units: () => import('@together/units'),
};

const cache: Partial<Record<Mod, Record<string, unknown>>> = {};
const pending: Partial<Record<Mod, Promise<Record<string, unknown>>>> = {};

export function loadModule(mod: Mod): Promise<Record<string, unknown>> {
  pending[mod] ??= importers[mod]()
    .then((m) => (cache[mod] = m as Record<string, unknown>))
    .catch((err) => {
      console.warn(`[optional] @together/${mod} unavailable`, err);
      return (cache[mod] = {});
    });
  return pending[mod]!;
}

/** Synchronous lookup; undefined until the package has loaded (call loadModule first). */
export function optionalFn<F extends AnyFn = (...args: unknown[]) => unknown>(mod: Mod, name: string): F | undefined {
  const v = cache[mod]?.[name];
  return typeof v === 'function' ? (v as F) : undefined;
}

export async function getFn<F extends AnyFn = (...args: unknown[]) => unknown>(mod: Mod, name: string): Promise<F | undefined> {
  await loadModule(mod);
  return optionalFn<F>(mod, name);
}

/** Calls an optional export; undefined if it is missing or throws. */
export async function tryCall<T>(mod: Mod, name: string, ...args: unknown[]): Promise<T | undefined> {
  const fn = await getFn<(...a: unknown[]) => unknown>(mod, name);
  if (!fn) return undefined;
  try {
    return (await fn(...args)) as T;
  } catch (err) {
    console.warn(`[${mod}.${name}]`, err);
    return undefined;
  }
}
