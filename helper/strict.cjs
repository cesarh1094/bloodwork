/** Names that Node, promises and printers look for on any object. */
const ASKED_BY_OTHERS = new Set([
  'then',
  'toJSON',
  'asymmetricMatch',
  'constructor',
  'default',
  '__esModule',
  '$$typeof',
  'nodeType',
  'inspect',
  '_isMockFunction'
]);

/** A prototype that turns a missing feature into a clear message. */
module.exports = (label) =>
  new Proxy(Object.create(null), {
    get(_target, key) {
      if (typeof key === 'symbol' || ASKED_BY_OTHERS.has(key)) {
        return Function.prototype[key];
      }
      if (key in Function.prototype) {
        return Function.prototype[key];
      }
      throw new Error(`bloodwork does not support ${label}${key}`);
    }
  });
