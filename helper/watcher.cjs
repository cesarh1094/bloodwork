const { isProxy } = require('node:util').types;

const isPlain = (value) =>
  value === null || (typeof value !== 'object' && typeof value !== 'function');

/** Whether reading this property runs no code of the project. */
function isData(of, key) {
  if (of === null || of === undefined) {
    return true;
  }
  if (!isPlain(key)) {
    return false;
  }
  for (let at = Object(of); at; at = Object.getPrototypeOf(at)) {
    if (isProxy(at)) {
      return false;
    }
    const found = Object.getOwnPropertyDescriptor(at, key);
    if (found) {
      return !found.get;
    }
  }
  return true;
}

const KNOWN = new Set([Array.isArray, Boolean, Number, String]);
const ofText = { ...Object.getOwnPropertyDescriptors(String.prototype) };
const { indexOf, includes } = Array.prototype;
const { isArray } = Array;

/** Whether this method of this value is the built-in one. */
function isBuiltIn(of, name) {
  if (typeof of === 'string') {
    return String.prototype[name] === ofText[name].value;
  }
  return (
    isArray(of) &&
    !isProxy(of) &&
    ((name === 'includes' && of.includes === includes) ||
      (name === 'indexOf' && of.indexOf === indexOf))
  );
}

function isSafe([of, key, isMethod]) {
  try {
    if (isMethod !== undefined) {
      return isMethod ? isBuiltIn(of(), key()) : KNOWN.has(of());
    }
    return key ? isData(of(), key()) : isPlain(of());
  } catch {
    // The code itself would stop there too, before it reads or turns into text what was asked about.
    return true;
  }
}

/**
 * Sees which bugs would give the same value as the code that runs, every time it runs.
 * While no bug is on, those change nothing. While one is on, those act just like it.
 */
module.exports = function createWatcher(counting, currentTest) {
  const spent = new Uint8Array(1 << 20);
  let isSpent = [];
  let seen = new Set();
  /** The test in which each bug first gave another value. */
  let unlike = new Map();

  globalThis.__spent = spent;
  globalThis.__look = (ids, asks, real, bugs, isCheck) => {
    const on = globalThis.__on;
    const runs = on === counting ? real : bugs[ids.indexOf(on)];
    const left = ids.filter((id) => id !== on && !unlike.has(id));
    let count = left.length;
    let value;
    let isKnown = count > 0 && asks.every(isSafe);
    try {
      value = isKnown && runs();
    } catch {
      isKnown = false;
    }
    for (const id of left) {
      seen.add(id);
      try {
        const other = isKnown && bugs[ids.indexOf(id)]();
        if (isKnown && (isCheck ? !value === !other : Object.is(value, other))) {
          continue;
        }
      } catch {
        // It would have thrown, so it changes something.
      }
      unlike.set(id, currentTest());
      count -= 1;
    }
    if (!count) {
      spent[ids[0]] = 1;
      isSpent.push(ids[0]);
    }
  };

  return {
    forget() {
      for (const spot of isSpent) {
        spent[spot] = 0;
      }
      isSpent = [];
      seen = new Set();
      unlike = new Map();
    },
    /** Whether this bug first changed something in this test, or without one while the file loaded. Nobody knows about those never seen. */
    changed: (id, ...test) =>
      !seen.has(id) || (unlike.has(id) && (!test.length || unlike.get(id) === test[0])),
    /** The bugs that acted just like the one that is on. */
    like: () => (globalThis.__on < 0 ? [] : [...seen].filter((id) => !unlike.has(id)))
  };
};
