const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { dirname, join, relative } = require('node:path');
const vm = require('node:vm');

const WRAPPER = 'exports, require, module, __filename, __dirname, jest';

const read = (file) => {
  try {
    return fs.readFileSync(file);
  } catch {
    return undefined;
  }
};
const write = (file, bytes) => {
  const temporary = `${file}.${process.pid}`;
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(temporary, bytes);
  fs.renameSync(temporary, file);
};
const age = (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

/** Reads the JavaScript Blood wrote for a TypeScript file, and keeps V8's compiled copy next to it. */
module.exports = function createLoader({ root, js, planted, changed, blood }) {
  const withBugs = new Set(changed);
  const compiled = new Map();

  const translate = (path) => {
    const { status, stdout, stderr } = spawnSync(blood, ['bloodwork:js', path], {
      encoding: 'utf8',
      maxBuffer: 1 << 28
    });
    if (status !== 0) {
      throw new Error(`bloodwork could not translate ${path}: ${stderr}`);
    }
    return JSON.parse(stdout);
  };

  return function compile(path) {
    if (!compiled.has(path)) {
      const name = relative(root, path);
      const file = join(root, withBugs.has(name) ? planted : js, `${name}.js`);
      const fresh = withBugs.has(name) || age(file) >= age(path);
      const code = fresh ? fs.readFileSync(file, 'utf8') : translate(path);
      const key = createHash('sha1')
        .update(`${process.version} block ${path} ${code}`)
        .digest();
      const stored = fresh ? read(`${file}.bin`) : undefined;
      const known = stored?.subarray(0, key.length).equals(key);
      // The inner block lets a file declare its own `__dirname` or `require`.
      const script = new vm.Script(`(function (${WRAPPER}) {"use strict";{${code}\n}})`, {
        filename: path,
        cachedData: known ? stored.subarray(key.length) : undefined
      });
      if (fresh && (!known || script.cachedDataRejected)) {
        write(`${file}.bin`, Buffer.concat([key, script.createCachedData()]));
      }
      compiled.set(path, script);
    }
    return compiled.get(path).runInThisContext();
  };
};
