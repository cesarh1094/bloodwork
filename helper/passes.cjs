const { readFileSync } = require('node:fs');
const Module = require('node:module');
const { dirname, isAbsolute, join } = require('node:path');

/** For each file that passes on names of others: how to load the ones nobody asked for yet, and the ones that wait their turn. */
const passing = new WeakMap();
const packages = new Map();
/** For each index that ran: where its names come from. */
const plans = new Map();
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

const WRAPS = [(source) => source, (source) => __default(source), (source) => __star(source)];
/** Asked for next to other names: this file needs those now, and may come to any other later. */
const ALL = '*';
/** Called as `all.name()`, this function gets all names as `this`. Nobody can look into native ones. */
const takesThis = (value) =>
  typeof value === 'function' &&
  /^(?!class\b)[^]*(\bthis\b|\[native code\])/.test(Function.prototype.toString.call(value));

function passedBy({ exports }) {
  if (!passing.has(exports)) {
    passing.set(exports, { loads: new Map(), waiting: new Set(), busy: false, files: undefined });
  }
  return passing.get(exports);
}

/** Puts a name on the exports that is `inner` in another file. Gives back what loads that file. */
function place({ exports, filename }, name, inner, load) {
  let found;
  const behind = () => {
    if (found === undefined) {
      const outer = index;
      index = filename;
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
  return behind;
}

/**
 * What translated files call for `export { b as a } from`, with `{ a: 'b' }`, and for `export * as a from`, with `{ a: '' }`.
 * In a package that says `"sideEffects": false`, the other file loads when somebody asks for the name. In any other it loads now.
 */
globalThis.__pass = (module, request, load, names) => {
  const { isQuiet, files } = packageOf(request, module);
  const passed = passedBy(module);
  if (passed.files !== files) {
    passed.files = files;
    files.forEach(looksFor);
  }
  const all = Object.entries(names).map(([name, inner]) => [
    name,
    place(module, name, inner, load)
  ]);
  for (const [name, behind] of all) {
    if (isQuiet) {
      passed.loads.set(name, behind);
    } else {
      behind();
    }
  }
};

/** Where each name of an index comes from. Its text stays the same, so once per process is enough. */
function planOf(module, lines) {
  if (!plans.has(module.filename)) {
    const plan = { lines: lines(), names: new Map(), files: new Set(), isQuiet: true };
    for (const line of plan.lines) {
      const { isQuiet, files } = packageOf(line[0], module);
      plan.isQuiet &&= isQuiet;
      files.forEach((file) => plan.files.add(file));
      Object.keys(line[2]).forEach((name) => plan.names.set(name, line));
    }
    plans.set(module.filename, plan);
  }
  return plans.get(module.filename);
}

/**
 * What an index calls: a file that does nothing but pass names on. Each line has a file, how to wrap it, and its names as `__pass` takes them.
 * A name goes on the exports when somebody asks for it, so thousands of them cost nothing in a test that uses three.
 */
globalThis.__index = (module, require, lines) => {
  const { exports } = module;
  const plan = planOf(module, lines);
  const loadOf = ([from, wrap]) => (inner) => WRAPS[wrap](inner ? require(from, inner) : require(from));
  if (!plan.isQuiet) {
    plan.lines.forEach((line) => __pass(module, line[0], loadOf(line), line[2]));
    return;
  }
  plan.files.forEach(looksFor);
  const passed = passedBy(module);
  const { loads } = passed;
  const add = (name) => {
    const line = plan.names.get(name);
    loads.set(name, place(module, name, line[2][name], loadOf(line)));
  };
  let isWhole = false;
  passed.show = (names) => {
    if (isWhole) {
      return;
    }
    if (names && !names.includes(ALL)) {
      names.filter((name) => plan.names.has(name) && !Object.hasOwn(exports, name)).forEach(add);
      return;
    }
    isWhole = true;
    for (const name of plan.names.keys()) {
      const known = Object.getOwnPropertyDescriptor(exports, name);
      if (known) {
        // Names keep the order of the index, whoever asked for one first.
        delete exports[name];
        Object.defineProperty(exports, name, known);
      } else {
        add(name);
      }
    }
  };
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
    passed.show?.(names);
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
    if (loads.size && names?.includes(ALL) && names.some((name) => takesThis(exports[name]))) {
      return module.exports.take(exports);
    }
    return exports;
  }
};
