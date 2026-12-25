const { existsSync, readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const createSpies = require('./spies.cjs');
const strict = require('./strict.cjs');
const suites = require('./suite.cjs');
const timers = require('./timers.cjs');
const createExpect = require('./vitest-expect.cjs');
const createVitestSuite = require('./vitest-suite.cjs');

const real = { setTimeout, clearTimeout };
const ENV = { VITEST: 'true', TEST: 'true', MODE: 'test', DEV: '1', PROD: '', SSR: '1', BASE_URL: '/' };
const SWITCHES = ['DEV', 'PROD', 'SSR'];

/** Whether plain `it` and `vi` mean Vitest here: the project has it, and has no Jest. */
function isVitestProject(root) {
  const file = join(root, 'package.json');
  if (!existsSync(file)) {
    return false;
  }
  const { dependencies, devDependencies } = JSON.parse(readFileSync(file, 'utf8'));
  const all = { ...dependencies, ...devDependencies };
  return 'vitest' in all && !('jest' in all);
}

/** Vitest 5 clears every mock before each test. Older ones only do that when asked. */
function clearsMocks(root) {
  const read = createRequire(join(root, 'x.js'));
  const versionOf = (path, find) => {
    try {
      return /\d+/.exec(find(read(path)))?.[0];
    } catch {
      return undefined;
    }
  };
  const version =
    versionOf('vitest/package.json', (found) => found.version) ??
    versionOf('./package.json', (own) => ({ ...own.dependencies, ...own.devDependencies }).vitest);
  return Number(version ?? 5) >= 5;
}

/** `import.meta.env`: the environment, with real booleans for `DEV` and its friends. */
const environment = new Proxy(process.env, {
  get: (_env, key) => (SWITCHES.includes(key) ? Boolean(process.env[key]) : process.env[key])
});

/** Asks again until `works` accepts the answer, or time is up. */
async function ask(read, options, works, late) {
  const { interval = 50, timeout = 1000 } =
    typeof options === 'number' ? { timeout: options } : options ?? {};
  let expired;
  let timer;
  const end = new Promise((done) => {
    timer = real.setTimeout(() => {
      expired = true;
      done();
    }, timeout);
  });
  let last;
  try {
    while (!expired) {
      if (timers.isFake()) {
        timers.vitest.advanceTimersByTime(interval);
      }
      const step = await Promise.race([
        works(read).then(
          (value) => ({ value }),
          (error) => ({ error })
        ),
        end
      ]);
      if (step && 'value' in step) {
        return step.value;
      }
      if (step?.error?.final) {
        throw step.error.final;
      }
      last = step?.error?.cause ?? last;
      await Promise.race([new Promise((done) => real.setTimeout(done, interval)), end]);
    }
  } finally {
    real.clearTimeout(timer);
  }
  throw last ?? new Error(late);
}
const waitFor = (read, options) =>
  ask(
    read,
    options,
    async (work) => {
      try {
        return await work();
      } catch (cause) {
        throw { cause };
      }
    },
    'Timed out in waitFor!'
  );
const waitUntil = (read, options) =>
  ask(
    read,
    options,
    async (work) => {
      let value;
      try {
        value = await work();
      } catch (final) {
        throw { final };
      }
      if (!value) {
        throw {};
      }
      return value;
    },
    'Timed out in waitUntil!'
  );

/** Types are gone when tests run, so checks on types always pass. */
const anyType = new Proxy(() => undefined, {
  get: (_target, key) => (key === 'then' ? undefined : anyType),
  apply: () => anyType
});

/** Everything `vitest` exports, made anew for each test file. */
function createVitest({ root, suite, fileName, options }) {
  let running;
  const defaults = { testTimeout: 5000, hookTimeout: 10000, clearMocks: clearsMocks(root), ...options };
  const config = { ...defaults };
  const spies = createSpies();
  const checks = createExpect({ root, runningTest: () => running });
  const tests = createVitestSuite({
    suite,
    block: suites.block,
    config,
    checks,
    fileName,
    beforeTry: () => cleanUp(),
    setRunning: (next) => {
      running = next;
    }
  });
  const stubbed = { globals: new Map(), env: new Map() };
  const putBack = (saved, target) => {
    for (const [name, before] of saved) {
      if (before) {
        Object.defineProperty(target, name, before);
      } else {
        delete target[name];
      }
    }
    saved.clear();
  };

  const chained = {
    ...timers.vitest,
    clearAllMocks: spies.clearAll,
    resetAllMocks: spies.resetAll,
    restoreAllMocks: spies.restoreAll,
    stubGlobal(name, value) {
      if (!stubbed.globals.has(name)) {
        stubbed.globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      }
      Object.defineProperty(globalThis, name, {
        value,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    unstubAllGlobals: () => putBack(stubbed.globals, globalThis),
    stubEnv(name, value) {
      if (!stubbed.env.has(name)) {
        stubbed.env.set(name, Object.getOwnPropertyDescriptor(process.env, name));
      }
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = SWITCHES.includes(name) ? (value ? '1' : '') : String(value);
      }
    },
    unstubAllEnvs: () => putBack(stubbed.env, process.env)
  };
  function cleanUp() {
    const steps = {
      restoreMocks: spies.restoreAll,
      mockReset: spies.resetAll,
      clearMocks: spies.clearAll,
      unstubEnvs: chained.unstubAllEnvs,
      unstubGlobals: chained.unstubAllGlobals
    };
    for (const [name, step] of Object.entries(steps)) {
      if (config[name]) {
        step();
      }
    }
  }
  const plain = {
    getTimerCount: () => timers.plain.getTimerCount(),
    getRealSystemTime: timers.plain.getRealSystemTime,
    getMockedSystemTime: timers.mockedTime,
    isFakeTimers: timers.isFake,
    fn: spies.fn,
    spyOn: spies.spyOn,
    isMockFunction: spies.isMockFunction,
    mockObject: (value, { spy } = {}) => spies.copy(value, spy),
    mocked: (value) => value,
    hoisted: (work) => work(),
    defineHelper: (work) => work,
    waitFor,
    waitUntil,
    setConfig: (next) => void Object.assign(config, next),
    resetConfig: () => Object.keys(config).forEach((name) => void (config[name] = defaults[name])),
    dynamicImportSettled: () => new Promise((done) => real.setTimeout(done, 0))
  };

  /** `vi` for one file. `modules` holds the calls that load files, and starts from that file. */
  function viFor(modules) {
    const vi = Object.create(strict('vi.'));
    for (const [name, work] of Object.entries({ ...chained, ...modules.chained })) {
      vi[name] = (...args) => {
        work(...args);
        return vi;
      };
    }
    for (const [name, work] of Object.entries(timers.vitestAsync)) {
      vi[name] = async (...args) => {
        await work(...args);
        return vi;
      };
    }
    return Object.assign(vi, plain, modules.plain);
  }

  const chai = (part) => {
    const from = [root, join(root, 'node_modules/vitest')].map((folder) =>
      createRequire(join(folder, 'x.js'))
    );
    for (const require of from) {
      try {
        const found = require('chai');
        return part ? found[part] : found;
      } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') {
          throw error;
        }
      }
    }
    throw new Error(`bloodwork needs the package chai for vitest's "${part ?? 'chai'}"`);
  };

  return {
    names: { ...tests.names, expect: checks.expect },
    copy: spies.copy,
    finish: tests.finish,
    again: tests.again,
    viFor,
    /** What `import .. from 'vitest'` gives a file. */
    exportsFor(modules) {
      const vi = viFor(modules);
      const all = Object.assign(Object.create(strict("vitest's ")), {
        __esModule: true,
        ...tests.names,
        expect: checks.expect,
        vi,
        vitest: vi,
        expectTypeOf: anyType,
        assertType: () => undefined,
        createExpect: () => checks.expect,
        onTestFinished: tests.onTestFinished,
        onTestFailed: tests.onTestFailed
      });
      for (const name of ['assert', 'should', 'chai']) {
        Object.defineProperty(all, name, {
          enumerable: false,
          get: () => chai(name === 'chai' ? undefined : name)
        });
      }
      return all;
    },
    reset() {
      spies.restoreAll();
      chained.unstubAllGlobals();
      chained.unstubAllEnvs();
    }
  };
}

module.exports = { ENV, createVitest, environment, isVitestProject };
