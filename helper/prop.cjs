const MORE = ['concurrent', 'skip', 'only', 'todo', 'fails'];
const CHOICES = ['skipIf', 'runIf'];

/** What `@fast-check/vitest` gives: the tests of Vitest, with `prop` on each of them. */
module.exports = function createPropertyTests(fc, test, again) {
  const prop = (register) => (parts, params) => (name, check, timeout) =>
    register(
      name,
      async () => {
        let runs = 0;
        const run = async (...args) => {
          runs += 1;
          if (runs > 1) {
            await again();
          }
          return check(...args);
        };
        if (Array.isArray(parts)) {
          return fc.assert(fc.asyncProperty(...parts, run), params);
        }
        const examples = params?.examples?.map((example) => [example]);
        return fc.assert(fc.asyncProperty(fc.record(parts), run), {
          ...params,
          ...(examples && { examples })
        });
      },
      timeout
    );
  const withProp = (register) =>
    new Proxy(register, {
      get(target, key) {
        if (key === 'prop') {
          return prop(target);
        }
        const value = Reflect.get(target, key);
        if (CHOICES.includes(key)) {
          return (...args) => withProp(value(...args));
        }
        return MORE.includes(key) ? withProp(value) : value;
      }
    });
  const all = withProp(test);
  return { __esModule: true, fc, test: all, it: all };
};
