const childProcess = require('node:child_process');
const fs = require('node:fs');
const { isAbsolute, join, relative, resolve, sep } = require('node:path');
const { fileURLToPath } = require('node:url');

const READS =
  'access accessSync createReadStream existsSync lstat lstatSync open openSync opendir opendirSync readFile readFileSync readdir readdirSync stat statSync';
const STARTS = 'exec execFile execFileSync execSync fork spawn spawnSync';
/** A package that read more files than this in one test file gets a new process, so the next test files do not depend on them. */
const MANY = 20;

function wrap(owner, names, before) {
  for (const name of names.split(' ')) {
    const real = owner[name];
    if (typeof real === 'function') {
      const wrapped = function (...args) {
        before(args[0]);
        return Reflect.apply(real, this, args);
      };
      owner[name] = Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(real));
    }
  }
}

/** Whether the project's own code asks. A package may keep what it read, and give it to later test files. */
function byProject(root) {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 30;
  const lines = String(new Error().stack).split('\n').slice(1);
  Error.stackTraceLimit = stackTraceLimit;
  const outside = lines.find((line) => line.includes(sep) && !line.includes('node:') && !line.includes(__dirname));
  return Boolean(outside?.includes(root + sep)) && !outside.includes(join(sep, 'node_modules', sep));
}

/** Notes what tests depend on besides the code they import: files they read, the environment, and programs they start. */
module.exports = function trace(root) {
  const kept = { files: new Set(), env: new Set() };
  let own;
  let before;
  let loaded;
  let spawned;
  const start = () => {
    own = { files: new Set(), env: new Set() };
    before = kept.files.size;
    loaded = new Set();
    spawned = false;
  };
  start();
  const note = (kind, name) => {
    if (!kept[kind].has(name)) {
      (byProject(root) ? own : kept)[kind].add(name);
    }
  };
  /** Only what is in the project counts. The lock file speaks for packages. */
  const nameOf = (path) => {
    const name = relative(root, resolve(path)) || '.';
    return name.startsWith('..') || isAbsolute(name) || name.split(sep).includes('node_modules') ? undefined : name;
  };
  const read = (path) => {
    if (typeof path === 'string' || path instanceof URL) {
      const name = nameOf(typeof path === 'string' ? path : fileURLToPath(path));
      if (name) {
        note('files', name);
      }
    }
  };
  wrap(fs, READS, read);
  wrap(fs.promises, READS, read);
  wrap(childProcess, STARTS, () => {
    spawned = true;
  });
  const asked = (name) => {
    if (typeof name === 'string') {
      note('env', name);
    }
  };
  // The names Object.keys() is about to look at. It does not ask for what is in them.
  let listed = [];
  process.env = new Proxy(process.env, {
    get(target, name) {
      asked(name);
      return target[name];
    },
    // Without this, setting a variable goes through a door that process.env keeps shut.
    set(target, name, value) {
      target[name] = value;
      return true;
    },
    ownKeys(target) {
      note('env', '*');
      const names = Reflect.ownKeys(target);
      listed = [...names].reverse();
      return names;
    },
    has(target, name) {
      asked(name);
      return name in target;
    },
    getOwnPropertyDescriptor(target, name) {
      if (listed.at(-1) === name) {
        listed.pop();
      } else {
        asked(name);
      }
      return Reflect.getOwnPropertyDescriptor(target, name);
    }
  });
  return {
    start,
    loads: (path) => loaded.add(relative(root, path)),
    /** A mock needs the file it stands in for, also when that never loads. */
    looksFor(path) {
      if (isAbsolute(path) && nameOf(path)) {
        own.files.add(nameOf(path));
      }
    },
    seen: () => ({
      read: [...kept.files, ...own.files],
      env: [...kept.env, ...own.env],
      spawned,
      loaded: [...loaded],
      many: kept.files.size - before > MANY
    })
  };
};
