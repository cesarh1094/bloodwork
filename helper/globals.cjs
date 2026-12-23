/** Puts globals back between test files. What a package sets while it loads stays, because the package stays loaded. */
module.exports = function watchGlobals() {
  const all = () =>
    new Map(
      Reflect.ownKeys(globalThis).map((key) => [
        key,
        Object.getOwnPropertyDescriptor(globalThis, key)
      ])
    );
  const isSame = (a, b) => a?.value === b?.value && a?.get === b?.get;
  const kept = all();
  return {
    /** Runs `load`, and keeps the globals it makes. */
    keep(load) {
      const before = all();
      try {
        return load();
      } finally {
        for (const [key, now] of all()) {
          if (!isSame(now, before.get(key))) {
            kept.set(key, now);
          }
        }
      }
    },
    reset() {
      for (const [key, now] of all()) {
        const before = kept.get(key);
        if (!isSame(now, before) && now.configurable) {
          if (before) {
            Object.defineProperty(globalThis, key, before);
          } else {
            delete globalThis[key];
          }
        }
      }
      for (const [key, before] of kept) {
        if (!Object.hasOwn(globalThis, key)) {
          Object.defineProperty(globalThis, key, before);
        }
      }
    }
  };
};
