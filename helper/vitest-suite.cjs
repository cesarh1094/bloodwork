const { format, inspect } = require('node:util');
const { Fixtures, asked, prepare } = require('./fixtures.cjs');
const strict = require('./strict.cjs');

const realSetTimeout = setTimeout;
const TEST_WORDS = ['concurrent', 'skip', 'only', 'todo', 'fails'];
const BLOCK_WORDS = ['concurrent', 'shuffle', 'skip', 'only', 'todo'];
const isObject = (value) => value !== null && typeof value === 'object';
/** 0 and Infinity both mean no limit. */
const limitOf = (ms) => (ms > 0 && ms < 2 ** 31 ? ms : 2 ** 31 - 1);
const list = (value) => (Array.isArray(value) ? value : [value]);

class Skipped extends Error {}

const nameOf = (name) =>
  typeof name === 'function' ? name.name || '<anonymous>' : String(name);

/** `add %i to $name`, filled in with one row. */
function titleOf(title, row, index) {
  const [first] = row;
  const filled = title
    .replace(/%%/g, '\0')
    .replace(/%#/g, index)
    .replace(/%\$/g, index + 1);
  let next = 0;
  return filled
    .replace(/%[sdjifoOc]|\$([$\w.]+)/g, (found, path) => {
      if (path === undefined) {
        if (next >= row.length) {
          return found;
        }
        const value = row[next];
        next += 1;
        return found === '%f' && Object.is(value, -0) ? '-0' : format(found, value);
      }
      const isIndex = /^\d+$/.test(path);
      if (!isObject(first) && !isIndex) {
        return found;
      }
      const from = isIndex && !(path in Object(first)) ? row : first;
      const value = path.split('.').reduce((at, key) => at?.[key], from);
      return typeof value === 'string' ? value : inspect(value);
    })
    .replace(/\0/g, '%');
}

function fromTable(cells, values) {
  const [head] = cells.join('').trim().replace(/ /g, '').split('\n');
  const keys = head.split('|');
  return Array.from({ length: Math.floor(values.length / keys.length) }, (_, row) =>
    Object.fromEntries(keys.map((key, i) => [key, values[row * keys.length + i]]))
  );
}

/** Tests are `(name, run, timeout)` or `(name, options, run)`. */
function read(second, third) {
  if (isObject(third)) {
    throw new TypeError('Put the options of a test before its function');
  }
  const run = [second, third].find((one) => typeof one === 'function');
  const options = isObject(second) ? second : {};
  return {
    run,
    options: typeof third === 'number' ? { ...options, timeout: third } : { ...options }
  };
}
const defined = (options) =>
  Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined)
  );

/** `describe`, `it` and the hooks as Vitest has them. Blocks are read after the whole file ran. */
module.exports = function createVitestSuite({ suite, block, config, checks, setRunning, beforeTry, fileName }) {
  const { expect } = checks;
  const lateCleanups = { push: (run) => cleanupsOf(suite.top).push(run) };
  let current;
  const plain = new Fixtures();

  const modeOf = (flags, options) => {
    for (const mode of ['only', 'skip', 'todo']) {
      if (flags[mode] ?? options[mode]) {
        return mode;
      }
    }
    return 'run';
  };

  function addBlock(flags, name, second, third) {
    if (current) {
      throw new Error('describe() cannot be called inside a test');
    }
    const { run, options } = read(second, third);
    const parent = suite.current;
    const node = Object.assign(block(nameOf(name), parent), {
      build: run,
      lines: suite.where(),
      mode: run ? modeOf(flags, options) : 'todo',
      options: { ...parent.options, ...defined(options) }
    });
    parent.children.push(node);
  }

  function addTest(flags, name, second, third) {
    if (current) {
      throw new Error('A test cannot be made inside another test');
    }
    const { run, options } = read(second, third);
    const parent = suite.current;
    const merged = { ...parent.options, ...defined(options) };
    const test = {
      test: true,
      name: nameOf(name),
      parent,
      lines: suite.where(),
      index: suite.tests.length,
      options: merged,
      fails: flags.fails ?? merged.fails,
      fixtures: flags.fixtures ?? plain,
      mode: run ? modeOf(flags, merged) : 'todo',
      body: run
    };
    test.runWith = (call) => runTest(test, call);
    parent.children.push(test);
    suite.tests.push(test);
  }

  /** `it`, and every `it.skip.each` that hangs from it. */
  function chain(add, words, label, flags = {}, extra = () => undefined) {
    const next = (more) => chain(add, words, label, { ...flags, ...more }, extra);
    const register = (...args) => add(flags, ...args);
    Object.setPrototypeOf(register, strict(label));
    for (const word of words) {
      Object.defineProperty(register, word, { get: () => next({ [word]: true }) });
    }
    const rows = (given, values, wrap) => (name, second, third) => {
      const cases = given.raw ? fromTable(given, values) : [...given];
      const { run, options } = read(second, third);
      const listed = cases.every(Array.isArray);
      cases.forEach((row, index) =>
        register(
          titleOf(nameOf(name), list(row), index),
          options,
          run && wrap(run, row, listed)
        )
      );
    };
    register.each = (given, ...values) =>
      rows(given, values, (run, row, listed) =>
        listed ? () => run(...row) : () => run(row)
      );
    register.for = (given, ...values) =>
      rows(given, values, (run, row) => {
        const work = (context) => run(row, context);
        work[asked] = [run, 1];
        return work;
      });
    register.skipIf = (no) => (no ? next({ skip: true }) : register);
    register.runIf = (yes) => (yes ? register : next({ skip: true }));
    extra(register, flags, next);
    return register;
  }

  const describe = chain(addBlock, BLOCK_WORDS, 'describe.');

  const cleanupOf = (result, push) =>
    typeof result === 'function' && push(result);

  /** What a block still has to clean when it ends, after its own hooks. */
  function cleanupsOf(node) {
    if (node.cleanups) {
      return node.cleanups;
    }
    const cleanups = [];
    node.cleanups = cleanups;
    node.hooks.afterAll.push({
      run: async () => {
        for (const run of cleanups.splice(0).reverse()) {
          await run();
        }
      }
    });
    return cleanups;
  }
  const timed = (step, timeout) =>
    Object.defineProperty(step, 'timeout', {
      get: () => limitOf(timeout ?? config.hookTimeout)
    });
  const hooksFor = (fixtures) => {
    const forBlock = (work, node) => async () => {
      const context = {};
      await prepare(work, {
        fixtures,
        block: node,
        context,
        made: new Map(),
        cleanups: lateCleanups,
        lateCleanups
      });
      return work(context, node);
    };
    return {
      beforeAll: (work, timeout) => {
        const node = suite.current;
        const run = forBlock(work, node);
        cleanupsOf(node);
        node.hooks.beforeAll.push(
          timed(
            {
              run: async () =>
                void cleanupOf(await run(), (one) => cleanupsOf(node).push(one))
            },
            timeout
          )
        );
      },
      afterAll: (work, timeout) => {
        const node = suite.current;
        node.hooks.afterAll.unshift(timed({ run: forBlock(work, node) }, timeout));
      },
      beforeEach: (work, timeout) =>
        void suite.current.hooks.beforeEach.push(timed({ run: work }, timeout)),
      afterEach: (work, timeout) =>
        void suite.current.hooks.afterEach.unshift(timed({ run: work }, timeout)),
      aroundEach: (work, timeout) => {
        const node = suite.current;
        node.around = [...(node.around ?? []), timed({ run: work }, timeout)];
      }
    };
  };
  const hooks = hooksFor(plain);

  const it = chain(addTest, TEST_WORDS, 'test.', {}, (register, flags, next) => {
    const fixtures = flags.fixtures ?? plain;
    Object.assign(register, fixtures === plain ? hooks : hooksFor(fixtures), {
      describe,
      suite: describe,
      extend: (...args) => {
        cleanupsOf(suite.top);
        return next({ fixtures: fixtures.extend(...args) });
      },
      override: (...args) => {
        fixtures.override(suite.current, ...args);
        return register;
      }
    });
    register.scoped = register.override;
  });

  const outside = (node) => (node ? [...outside(node.parent), node] : []);
  const fullName = (test) =>
    outside(test)
      .map(({ name }) => name)
      .filter(Boolean)
      .join(' > ');

  function contextOf(test, attempt) {
    const context = () => {
      throw new Error('done() is not supported. Return a promise instead.');
    };
    const control = new AbortController();
    const later = (kind) => (run, timeout) =>
      void attempt[kind].push({ run, timeout: timeout ?? config.hookTimeout });
    attempt.stop = () => control.abort();
    return Object.assign(context, {
      task: test.task,
      expect,
      signal: control.signal,
      skip: (condition, note) => {
        if (condition !== false) {
          throw new Skipped(note);
        }
      },
      annotate: async (message) => ({ message }),
      onTestFinished: later('finished'),
      onTestFailed: later('failed')
    });
  }

  /** One try: hooks, the test, the hooks after it, then every cleanup. */
  async function tryOnce(test, call) {
    const attempt = { finished: [], failed: [], snapshots: new Map() };
    const errors = [];
    let skipped = false;
    const blocks = outside(test.parent);
    const cleanups = [];
    const undo = [];
    const context = contextOf(test, attempt);
    const shared = {
      fixtures: test.fixtures,
      block: test.parent,
      context,
      made: new Map(),
      cleanups: undo,
      lateCleanups
    };
    const running = {
      fullName: fullName(test),
      path: fileName(),
      task: test.task,
      snapshots: attempt.snapshots,
      context
    };
    const guard = async (work) => {
      try {
        await work();
      } catch (error) {
        if (error instanceof Skipped) {
          skipped = true;
        } else {
          errors.push(error ?? new Error('Empty failure'));
        }
      }
    };
    const withFixtures = (work) => async () => {
      await prepare(work, shared);
      return work(context, test.parent);
    };
    const step = ({ run, timeout }, label) =>
      call({ run: withFixtures(run), timeout }, label);

    const before = async () => {
      for (const { hooks: own } of blocks) {
        for (const hook of own.beforeEach) {
          cleanupOf(await step(hook, 'beforeEach'), (one) => cleanups.push(one));
        }
      }
    };
    const after = async () => {
      for (const { hooks: own } of [...blocks].reverse()) {
        for (const hook of own.afterEach) {
          await step(hook, 'afterEach');
        }
      }
      for (const run of cleanups.splice(0).reverse()) {
        await call({ run, timeout: config.hookTimeout }, 'cleanup');
      }
    };
    running.again = async () => {
      await after();
      await before();
    };

    const inner = async () => {
      await guard(async () => {
        checks.reset();
        await before();
        await call(
          {
            run: async () => {
              await withFixtures(test.body)();
              await checks.settle();
            },
            timeout: limitOf(test.options.timeout ?? config.testTimeout)
          },
          test.name
        );
      });
      await guard(after);
      for (const hook of attempt.finished.reverse()) {
        await guard(() => step(hook, 'onTestFinished'));
      }
      for (const hook of errors.length ? attempt.failed.reverse() : []) {
        await guard(() => step(hook, 'onTestFailed'));
      }
    };
    const around = blocks.flatMap((node) => node.around ?? []);
    const all = around.reduceRight(
      (next, { run, timeout }) =>
        () =>
          call({ run: () => run(next, context), timeout }, 'aroundEach'),
      inner
    );
    setRunning(running);
    current = running;
    await guard(all);
    for (const run of undo.reverse()) {
      await guard(run);
    }
    attempt.stop();
    setRunning(undefined);
    current = undefined;
    return { errors, skipped };
  }

  const retryOf = (retry = 0) =>
    typeof retry === 'number' ? { count: retry } : { count: 0, ...retry };
  const worthRetry = ({ condition }, error) => {
    if (!condition) {
      return true;
    }
    return condition instanceof RegExp
      ? condition.test(error.message ?? '')
      : condition(error);
  };

  /** Repeats and retries as the test asks, and says what is wrong in the end. */
  async function runTest(test, call) {
    const { repeats = config.repeats ?? 0 } = test.options;
    const retry = retryOf(test.options.retry ?? config.retry);
    test.task = { type: 'test', name: test.name, fullTestName: fullName(test), meta: {}, mode: 'run', suite: test.parent };
    let failure;
    for (let round = 0; round <= repeats; round += 1) {
      for (let tries = 0; tries <= retry.count; tries += 1) {
        beforeTry();
        const { errors, skipped } = await tryOnce(test, call);
        if (skipped) {
          return { skipped };
        }
        let [error] = errors;
        if (test.fails) {
          error = error ? undefined : new Error('Expect test to fail');
        }
        if (!error) {
          break;
        }
        if (tries === retry.count || !worthRetry(retry, error)) {
          failure ??= { error };
          break;
        }
        if (retry.delay) {
          await new Promise((done) => realSetTimeout(done, retry.delay));
        }
      }
    }
    return failure;
  }

  const holds = (node) =>
    node.mode === 'only' || Boolean(node.children?.some(holds));

  /** Decides which tests run, as Vitest does with `only`, `skip` and `todo`. */
  function choose(node, focused, inOnly) {
    const narrowed = focused && node.children.some(holds);
    for (const child of node.children) {
      const mode = child.mode ?? 'run';
      const picked =
        !focused || (narrowed ? holds(child) : inOnly || mode === 'only');
      const off = node.skip || mode === 'skip' || mode === 'todo';
      child.skip = Boolean(child.skip || off || (child.test && !picked) || (!picked && !holds(child)));
      if (!child.test) {
        choose(child, focused, picked);
      }
    }
  }

  /** Runs the bodies of the blocks. They may add tests, more blocks, and take their time. */
  async function build(node) {
    for (const child of node.children) {
      if (child.build) {
        suite.current = child;
        await child.build(it);
        suite.current = suite.top;
      }
      if (!child.test) {
        await build(child);
      }
    }
  }

  return {
    names: { describe, suite: describe, it, test: it, ...hooks },
    async finish() {
      await build(suite.top);
      const ofVitest = suite.tests.some(({ runWith }) => runWith);
      if (ofVitest) {
        choose(suite.top, suite.top.children.some(holds), false);
        const inOrder = [];
        const walk = (node) =>
          node.children.forEach((child) =>
            child.test ? inOrder.push(child) : walk(child)
          );
        walk(suite.top);
        inOrder.forEach((test, index) => {
          test.index = index;
        });
        suite.tests = inOrder;
      }
    },
    /** The hooks between two runs of one test. */
    again: () => current.again(),
    onTestFinished: (...args) => current.context.onTestFinished(...args),
    onTestFailed: (...args) => current.context.onTestFailed(...args)
  };
};
