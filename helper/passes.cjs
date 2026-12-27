const { readFileSync } = require('node:fs');
const Module = require('node:module');
const { dirname, isAbsolute, join } = require('node:path');

/** For each file that passes on names of others: how to load the ones nobody asked for yet, and the ones that wait their turn. */
const passing = new WeakMap();
const packages = new Map();
let wanted;
let looksFor;
let index;

/** The nearest package.json decides whether its files may stay away. `files` are all the places it could be. */
function packageAt(folder) {
  if (!packages.has(folder)) {
    const file = join(folder, 'package.json');
    let isQuiet = false;
    let above = [];
    try {
      isQuiet = JSON.parse(readFileSync(file, 'utf8')).sideEffects === false;
    } catch (error) {
      if (error.code === 'ENOENT' && dirname(folder) !== folder) {
        ({ isQuiet, files: above } = packageAt(dirname(folder)));
      }
    }
    packages.set(folder, { isQuiet, files: [file, ...above] });
  }
  return packages.get(folder);
}

/** The package of the file this names. Finding a file right here takes no search: only its folder counts. */
function packageOf(request, module) {
  try {
    const path = request.startsWith('.')
      ? join(dirname(module.filename), request)
      : Module._resolveFilename(request, module);
    return isAbsolute(path) ? packageAt(dirname(path)) : { isQuiet: false, files: [] };
  } catch {
    return { isQuiet: false, files: [] };
  }
}

/**
 * What translated files call for `export { b as a } from`, with `{ a: 'b' }`, and for `export * as a from`, with `{ a: '' }`.
 * In a package that says `"sideEffects": false`, the other file loads when somebody asks for the name. In any other it loads now.
 */
globalThis.__pass = (module, request, load, names) => {
  const { exports } = module;
  const { isQuiet, files } = packageOf(request, module);
  if (!passing.has(exports)) {
    passing.set(exports, { loads: new Map(), waiting: new Set(), busy: false, files: undefined });
  }
  const passed = passing.get(exports);
  if (passed.files !== files) {
    passed.files = files;
    files.forEach(looksFor);
  }
  const all = Object.entries(names).map(([name, inner]) => {
    let found;
    const behind = () => {
      if (found === undefined) {
        const outer = index;
        index = module.filename;
        try {
          found = load(inner);
        } finally {
          index = outer;
        }
      }
      return found;
    };
    Object.defineProperty(exports, name, {
      configurable: true,
      enumerable: true,
      get: () => (inner ? behind()[inner] : behind())
    });
    return [name, behind];
  });
  for (const [name, behind] of all) {
    if (isQuiet) {
      passed.loads.set(name, behind);
    } else {
      behind();
    }
  }
};

module.exports = {
  /** Who wants to know which package.json files were read. */
  tell(told) {
    looksFor = told;
  },
  /** The file that passes on names from the one that loads now. */
  openIndex: () => index,
  /** Like `module.require(request)`, for a file that uses only these names. No names means all. */
  ask(module, request, names) {
    wanted = names.length ? names : undefined;
    try {
      return module.require(request);
    } finally {
      wanted = undefined;
    }
  },
  /** The names the load that starts now is for. Loads inside it are for others. */
  asked() {
    const names = wanted;
    wanted = undefined;
    return names;
  },
  /**
   * Loads what is behind these names, or behind all, and gives back the same exports. A file that loads here may ask for more.
   * That comes after it, as in a real import, so files that need each other all load.
   */
  take(exports, names) {
    const passed = passing.get(exports);
    if (!passed) {
      return exports;
    }
    const { loads, waiting } = passed;
    for (const name of names ?? loads.keys()) {
      if (loads.has(name)) {
        waiting.add(name);
      }
    }
    if (passed.busy) {
      return exports;
    }
    passed.busy = true;
    try {
      for (const name of waiting) {
        loads.get(name)();
        loads.delete(name);
        waiting.delete(name);
      }
    } finally {
      passed.busy = false;
    }
    return exports;
  }
};
