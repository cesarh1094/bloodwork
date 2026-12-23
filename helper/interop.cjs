const { pathToFileURL } = require('node:url');
const { dirname } = require('node:path');

function bind(target, source, key) {
  const found = Object.getOwnPropertyDescriptor(source, key);
  const live =
    found &&
    ('get' in found
      ? source.__esModule
      : !found.writable && !found.configurable);
  Object.defineProperty(
    target,
    key,
    live ? found : { enumerable: true, get: () => source[key] }
  );
}

/** What the translated files call for `import * as a`, `import a`, `export *` and `import.meta`. */
Object.assign(globalThis, {
  __star(source) {
    if (source?.__esModule) {
      return source;
    }
    const all = {};
    for (const key of Object.getOwnPropertyNames(Object(source ?? {}))) {
      if (key !== 'default') {
        bind(all, source, key);
      }
    }
    return Object.defineProperty(all, 'default', {
      enumerable: true,
      value: source
    });
  },
  __default: (source) => (source?.__esModule ? source : { default: source }),
  __everything(source, exports) {
    for (const key in source) {
      if (key !== 'default' && !Object.hasOwn(exports, key)) {
        bind(exports, source, key);
      }
    }
  },
  __meta: (filename) => ({
    filename,
    dirname: dirname(filename),
    url: pathToFileURL(filename).href
  })
});
