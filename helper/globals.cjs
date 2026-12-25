/**
 * Puts the properties of these objects back between test files.
 * What a package sets while it loads stays, because the package stays loaded.
 */
module.exports = function watch(objects) {
  const all = (object) =>
    new Map(
      Reflect.ownKeys(object).map((key) => [
        key,
        Object.getOwnPropertyDescriptor(object, key)
      ])
    );
  const isSame = (a, b) => b && a.value === b.value && a.get === b.get;
  const kept = new Map(objects.map((object) => [object, all(object)]));
  return {
    /** Runs `load`, and keeps the properties it makes. */
    keep(load) {
      const before = new Map(objects.map((object) => [object, all(object)]));
      try {
        return load();
      } finally {
        for (const object of objects) {
          for (const [key, now] of all(object)) {
            if (!isSame(now, before.get(object).get(key))) {
              kept.get(object).set(key, now);
            }
          }
        }
      }
    },
    reset() {
      for (const [object, wanted] of kept) {
        let found = 0;
        for (const key of Reflect.ownKeys(object)) {
          const now = Object.getOwnPropertyDescriptor(object, key);
          const before = wanted.get(key);
          found += before ? 1 : 0;
          if (!isSame(now, before) && now.configurable) {
            if (before) {
              Object.defineProperty(object, key, before);
            } else {
              delete object[key];
            }
          }
        }
        for (const [key, before] of found < wanted.size ? wanted : []) {
          if (!Object.hasOwn(object, key)) {
            Object.defineProperty(object, key, before);
          }
        }
      }
    }
  };
};

const KINDS = [Object, Function, Array, String, Number, Boolean, Symbol, BigInt, Date, RegExp, Error, Promise, Map, Set, WeakMap, WeakSet, URL, ArrayBuffer, Buffer, Uint8Array];
/** What every file shares. A bug can leave something on Object.prototype. */
module.exports.BUILT_INS = [Math, JSON, Reflect, ...KINDS, ...KINDS.map((kind) => kind.prototype)];
