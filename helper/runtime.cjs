const Module = require('node:module');
const { dirname, isAbsolute } = require('node:path');

const { bun, deno } = process.versions;
const plain = Module.prototype.require;

/** Node and Deno load every file through `Module._load`. Bun never calls it, so it gets one that all files go through. */
function loadOnBun(request, parent) {
  const path = Module.isBuiltin(request) ? request : Module._resolveFilename(request, parent);
  // What is in Bun itself has a name instead of a path. `network.cjs` puts guarded copies here.
  return isAbsolute(path) || !require.cache[path] ? plain.call(module, path) : require.cache[path].exports;
}

if (bun) {
  Module._load = loadOnBun;
  Module.prototype.require = function require(request) {
    return Module._load(request, this);
  };
}

if (deno) {
  const find = Module._resolveFilename;
  const found = new Map();
  /** Node remembers where it found a file. Deno asks the disk each time. */
  Module._resolveFilename = (request, parent, ...rest) => {
    if (!parent?.filename || rest.some(Boolean)) {
      return find.call(Module, request, parent, ...rest);
    }
    const key = `${dirname(parent.filename)}\0${request}`;
    if (!found.has(key)) {
      found.set(key, find.call(Module, request, parent, ...rest));
    }
    return found.get(key);
  };
}

const MS = 1_000_000n;
const SECOND = 1_000_000_000n;
/** Deno knows when a file changed only to the millisecond or the second. Blood compared the exact times just before. */
const [ofEdit, ofChange] = deno ? [MS, SECOND] : [1n, 1n];
const rounded = (edit, change, size) => `${edit / ofEdit} ${change / ofChange} ${size}`;

module.exports = {
  /** Bun leaves this out of modules that an extension loads. */
  withRequire(module) {
    module.require ??= Module.prototype.require;
    return module;
  },
  /** Whether the file is still the one Blood saw. `stamp` is what Blood wrote down. */
  isStill(stamp, { mtimeNs, ctimeNs, size }) {
    return rounded(...stamp.split(' ').map(BigInt)) === rounded(mtimeNs, ctimeNs, size);
  }
};
