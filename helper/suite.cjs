const createEach = require('./each.cjs');
const { expect, finishTally } = require('./expect.cjs');
const strict = require('./strict.cjs');

const realSetTimeout = setTimeout;
const realClearTimeout = clearTimeout;
const now = performance.now.bind(performance);

const block = (name, parent) => ({
  name,
  parent,
  children: [],
  hooks: { beforeAll: [], beforeEach: [], afterEach: [], afterAll: [] },
  skip: Boolean(parent?.skip),
  only: Boolean(parent?.only)
});

/** The lines of `path` that are being run right now, innermost first. */
function linesOf(path) {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 50;
  const { stack } = new Error();
  Error.stackTraceLimit = stackTraceLimit;
  return stack.split('\n').flatMap((line) => {
    const [, number] = line.includes(path) ? /:(\d+):\d+\)?$/.exec(line) ?? [] : [];
    return number ? [Number(number)] : [];
  });
}

/** `where` gives the lines a block or a test is made on. */
function createCollector(where = () => []) {
  const top = block('', undefined);
  const suite = { top, current: top, tests: [], focused: false, where };

  const describing = (flags) => (name, body) => {
    const next = Object.assign(block(String(name), suite.current), flags, {
      lines: suite.where()
    });
    suite.current.children.push(next);
    suite.current = next;
    try {
      body();
    } finally {
      suite.current = next.parent;
    }
  };
  const testing = (flags) => (name, run, timeout) => {
    const test = {
      test: true,
      name: String(name),
      run,
      timeout,
      parent: suite.current,
      index: suite.tests.length,
      skip: suite.current.skip,
      only: suite.current.only,
      lines: suite.where(),
      ...flags
    };
    suite.current.children.push(test);
    suite.tests.push(test);
  };
  const focus = (make) => (...args) => {
    suite.focused = true;
    make({ only: true })(...args);
  };
  const describe = describing({});
  describe.only = focus(describing);
  describe.skip = describing({ skip: true });
  const it = testing({});
  Object.setPrototypeOf(it, strict('test.'));
  Object.setPrototypeOf(describe, strict('describe.'));
  it.only = focus(testing);
  it.skip = testing({ skip: true });
  it.todo = (name) => it.skip(name, () => undefined);
  it.failing = testing({ failing: true });
  it.concurrent = testing({});
  [
    it,
    it.only,
    it.skip,
    it.failing,
    it.concurrent,
    describe,
    describe.only,
    describe.skip
  ].forEach((register) => {
    register.each = createEach(register);
  });
  const hook = (kind) => (run, timeout) =>
    suite.current.hooks[kind].push({ run, timeout });

  return {
    suite,
    globals: {
      describe,
      xdescribe: describe.skip,
      fdescribe: describe.only,
      it,
      fit: it.only,
      xit: it.skip,
      test: it,
      xtest: it.skip,
      beforeAll: hook('beforeAll'),
      beforeEach: hook('beforeEach'),
      afterEach: hook('afterEach'),
      afterAll: hook('afterAll'),
      expect
    }
  };
}

const fullName = ({ name, parent }) =>
  parent?.name ? `${fullName(parent)} ${name}` : name;

const enabled = (suite, test) => !test.skip && (!suite.focused || test.only);

const chain = (node) => (node ? [...chain(node.parent), node] : []);

/** Counts checks from zero, or says why the count is wrong. */
const finishTallyOf = (test) => {
  try {
    finishTally();
    return undefined;
  } catch (error) {
    return test && { error };
  }
};

function createRunner({ defaultTimeout, onExpire, beforeTest = () => undefined }) {
  let interrupt;

  function call(step, label, limit) {
    let timer;
    const own = step.timeout ?? defaultTimeout();
    const left = limit.at - now();
    const outer = interrupt;
    const stopped = new Promise((_, reject) => {
      interrupt = reject;
      timer = realSetTimeout(async () => {
        limit.expired ||= left < own;
        limit.stuck = true;
        limit.at = Infinity;
        await onExpire();
        reject(new Error(`Timed out: ${label}`));
      }, Math.max(0, Math.min(own, left)));
    });
    const work = async () =>
      step.run.length
        ? new Promise((done, fail) => {
            const finish = (error) => (error ? fail(error) : done());
            Promise.resolve(step.run(finish)).catch(fail);
          })
        : step.run();
    return Promise.race([work(), stopped]).finally(() => {
      interrupt = outer;
      realClearTimeout(timer);
    });
  }

  async function runTest(test, limit) {
    if (test.runWith) {
      return test.runWith((step, label) => call(step, label, limit));
    }
    beforeTest();
    const blocks = chain(test.parent);
    let failure;
    const attempt = async (step, label) => {
      try {
        await call(step, label, limit);
        return true;
      } catch (error) {
        failure ??= { error: error ?? new Error('Empty failure') };
        return false;
      }
    };
    for (const step of blocks.flatMap(({ hooks }) => hooks.beforeEach)) {
      if (!failure) {
        await attempt(step, 'beforeEach');
      }
    }
    if (!failure) {
      finishTallyOf(undefined);
      await attempt(test, test.name);
      if (!failure) {
        failure = finishTallyOf(test);
      }
      if (test.failing) {
        failure = failure
          ? undefined
          : { error: new Error('Expected test to fail') };
      }
    }
    for (const { hooks } of [...blocks].reverse()) {
      for (const step of hooks.afterEach) {
        await attempt(step, 'afterEach');
      }
    }
    return failure;
  }

  async function runBlock(node, on) {
    const inside = (child) =>
      child.test ? on.wanted(child) : child.children.some(inside);
    if (!inside(node)) {
      return undefined;
    }
    let failure;
    const hooks = async (kind) => {
      for (const step of on.keepHooks?.(node, kind) ? [] : node.hooks[kind]) {
        on.hook();
        try {
          await call(step, kind, on.limit);
        } catch (error) {
          const name = `${fullName(node)} ${kind}`.trim();
          on.problem?.(name, error);
          failure ??= { test: -1, name, error };
        }
      }
    };
    await hooks('beforeAll');
    for (const child of failure ? [] : node.children) {
      let failed;
      if (!child.test) {
        failed = await runBlock(child, on);
      } else if (inside(child)) {
        on.start(child);
        const result = await runTest(child, on.limit);
        failed = result?.error && {
          test: child.index,
          name: fullName(child),
          error: result.error
        };
        on.end(child, failed, result?.skipped);
      }
      failure ??= failed;
      if (failure && on.bail) {
        break;
      }
    }
    await hooks('afterAll');
    return failure;
  }

  return { call, runBlock, interrupt: (error) => interrupt?.(error) };
}

module.exports = {
  block,
  createCollector,
  createRunner,
  enabled,
  fullName,
  linesOf,
  now
};
