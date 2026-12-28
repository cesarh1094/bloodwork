const { spawnSync } = require('node:child_process');
// Taken now, so `trace.cjs` sees only what the tests ask for.
const { fstatSync, openSync, readFileSync, readSync, statSync } = require('node:fs');
const { env } = process;
const { join, relative } = require('node:path');
const vm = require('node:vm');
const { isStill } = require('./runtime.cjs');

const WRAPPER = 'exports, require, module, __filename, __dirname, jest';

/** Opens the file Blood put all JavaScript in. `find` gives what it has for a TypeScript file that did not change since. */
function openPack(path) {
  let file;
  try {
    file = openSync(path);
  } catch {
    return { find: () => undefined };
  }
  const read = (at, size) => {
    const bytes = Buffer.allocUnsafe(size);
    for (let got = 0, more = 1; got < size && more; got += more) {
      more = readSync(file, bytes, got, size - got, at + got);
    }
    return bytes.toString();
  };
  const [size] = read(0, Math.min(20, fstatSync(file).size)).split('\n');
  const start = size.length + 1 + Number(size);
  const { files } = JSON.parse(read(size.length + 1, Number(size)));
  const known = new Map(
    files.map(({ path, stamp, asks, at, size }) => [path, { stamp, asks, at, size }])
  );
  return {
    find(name, path) {
      const one = known.get(name);
      const now = one && statSync(path, { bigint: true, throwIfNoEntry: false });
      return now && isStill(one.stamp, now) ? one : undefined;
    },
    text: ({ at, size }) => read(start + at, size)
  };
}

/** Turns a TypeScript file into the function that runs it. */
module.exports = function createLoader({ root, pack, planted, changed, blood }) {
  /** Each file with bugs in it, and its number in the folder. */
  const withBugs = new Map(changed.map((name, index) => [name, index]));
  const compiled = new Map();
  const packed = openPack(pack);
  /** What Blood translated late, because nobody could see before that a test needs it. */
  const late = new Map();
  const opened = new Set();

  const ask = (verb, path) => {
    const { status, stdout, stderr } = spawnSync(blood, [verb, path], {
      env,
      encoding: 'utf8',
      maxBuffer: 1 << 28
    });
    if (status !== 0) {
      throw new Error(`bloodwork could not translate ${path}: ${stderr}`);
    }
    return JSON.parse(stdout);
  };
  const translate = (path, index) => {
    if (index && !opened.has(index)) {
      opened.add(index);
      for (const [name, code] of Object.entries(ask('bloodwork:behind', relative(root, index)))) {
        late.set(join(root, name), code);
      }
    }
    return late.get(path) ?? ask('bloodwork:js', path);
  };
  const codeOf = (path, index) => {
    const name = relative(root, path);
    if (withBugs.has(name)) {
      return readFileSync(join(root, planted, `${withBugs.get(name)}.js`), 'utf8');
    }
    const found = packed.find(name, path);
    return found ? packed.text(found) : translate(path, index);
  };

  return {
    /** `index` is the file that passes on names from this one, if that is why it loads. */
    compile(path, index) {
      if (!compiled.has(path)) {
        // The inner block lets a file declare its own `__dirname` or `require`.
        const code = codeOf(path, index);
        const script = new vm.Script(`(function (${WRAPPER}) {"use strict";{${code}\n}})`, {
          filename: path
        });
        compiled.set(path, { script, saysJest: code.includes('jest') });
      }
      const { script, saysJest } = compiled.get(path);
      return { run: script.runInThisContext(), saysJest };
    },
    /** For a file nobody loads again. */
    forget: (path) => compiled.delete(path),
    /** Whether its text may ask for a test environment. */
    asks: (name) => packed.find(name, join(root, name))?.asks ?? true
  };
};
