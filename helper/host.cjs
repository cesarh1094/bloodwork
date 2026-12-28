require('./interop.cjs');
const { Console } = require('node:console');
const fs = require('node:fs');
const net = require('node:net');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { Writable } = require('node:stream');
const { added, expect } = require('./expect.cjs');
const watch = require('./globals.cjs');
const createLoader = require('./load.cjs');
const createModules = require('./modules.cjs');
const createBugs = require('./bugs.cjs');
const createProperties = require('./properties.cjs');
const suites = require('./suite.cjs');
const trace = require('./trace.cjs');
const { ENV, createVitest, isVitestProject } = require('./vitest.cjs');

const { now, fullName } = suites;
const CLOSE_MS = 5000;
/** A test that hung often keeps what the cleanup waits for. */
const HUNG_CLOSE_MS = 1000;
const root = process.cwd();
const { settings, details, name, spots, remember, ...built } = JSON.parse(
  fs.readFileSync(process.argv[2], 'utf8')
);
/** The first line that comes in. It may hold passwords, so it is in no file. */
function firstLine() {
  const parts = [];
  do {
    const bytes = Buffer.alloc(1 << 16);
    parts.push(bytes.subarray(0, fs.readSync(0, bytes)));
  } while (parts.at(-1).length && parts.at(-1).at(-1) !== 10);
  return Buffer.concat(parts).toString();
}
const options = JSON.parse(firstLine());
const onCi = !['', '0', 'false', undefined].includes(process.env.CI);
const realSetTimeout = setTimeout;
const { writeSync } = fs;
const { parse, stringify } = JSON;

process.env.BLOODWORK_NETWORK = stringify(settings.network);
const reachPrograms = require('./network.cjs');

/** Port 0 on every address can hand out a port that another program already uses on 127.0.0.1. */
const { listen } = net.Server.prototype;
net.Server.prototype.listen = function onThisMachine(port, ...rest) {
  return listen.call(
    this,
    port === 0 && typeof rest[0] !== 'string' ? net._createServerHandle('127.0.0.1', 0, 4) : port,
    ...rest
  );
};

const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
globalThis.console = new Console(silent, silent);
process.stdout.write = (...args) => {
  args.find((arg) => typeof arg === 'function')?.();
  return true;
};

process.stderr.write = process.stdout.write;

const { exit } = process;
process.exit = (code) => {
  throw new Error(`A test called process.exit(${code ?? ''})`);
};

function write(line) {
  const bytes = Buffer.from(`\n${line}\n`);
  for (let sent = 0; sent < bytes.length; ) {
    try {
      sent += writeSync(1, bytes, sent);
    } catch (error) {
      if (error.code !== 'EAGAIN') {
        throw error;
      }
    }
  }
}

const send = (message) => write(`@${stringify(message)}`);

const bugs = createBugs();
let running;
/** What `fc.configureGlobal` was given. */
const shared = {};
const world = watch([globalThis, expect, added, shared, ...watch.BUILT_INS]);
const loader = createLoader({ root, ...built });
const modules = createModules({
  world,
  root,
  compile(path, index) {
    traced?.loads(path);
    return loader.compile(path, index);
  },
  looksFor: (path) => traced?.looksFor(path),
  stars: built.stars,
  aliases: built.aliases,
  keepLoaded: settings.keepLoaded,
  replace: settings.replace,
  options,
  builtIn: {
    jest: {},
    'fast-check': createProperties({
      blood: built.blood,
      shared,
      casesOf: bugs.casesOf,
      explore: () => details,
      shrinks: () => details && !running?.failing
    })
  }
});
const ofVitest = isVitestProject(root);
if (ofVitest) {
  Object.assign(process.env, { ...ENV, ...process.env });
}
for (const [key, value] of Object.entries(options.env ?? {})) {
  process.env[key] = String(value);
}
Object.assign(process.env, reachPrograms(process.env));
const environment = { ...process.env };
const realEnv = process.env;
const traced = remember ? trace(root) : undefined;
const freeAll = async () => {
  if (settings.onTimeout) {
    const free = modules.load(settings.onTimeout);
    await (free.default ?? free)();
  }
};
const runner = suites.createRunner({
  defaultTimeout: () => modules.testTimeout,
  onExpire: freeAll,
  beforeTest: () => modules.freshen()
});
for (const kind of ['uncaughtException', 'unhandledRejection']) {
  process.on(kind, (error) => runner.interrupt(error));
}

/** Whether the last run did not end in time. */
let isHung = false;
const soon = (work) =>
  Promise.race([
    work.then(
      () => true,
      () => true
    ),
    new Promise((done) => {
      realSetTimeout(done, isHung ? HUNG_CLOSE_MS : CLOSE_MS, false);
    })
  ]);

/** `@vitest-environment jsdom` at the top of a file asks for a browser. */
function refuseBrowser(path) {
  if (!loader.asks(path)) {
    return;
  }
  const text = fs.readFileSync(path, 'utf8').slice(0, 2000);
  const wanted = /@(?:vitest|jest)-environment\s+([\w-]+)/.exec(text)?.[1] ?? 'node';
  if (wanted !== 'node') {
    throw new Error(`This file asks for ${wanted}. bloodwork runs tests in Node only`);
  }
}

/** A forgotten `.only` hides the other tests, so it must not pass on CI. */
function refuseFocus() {
  const find = (node) =>
    node.only || node.mode === 'only' ? node : node.children?.map(find).find(Boolean);
  const focused = onCi && find(suite.top);
  if (focused) {
    throw new Error(`Line ${focused.lines[0] ?? '?'} has .only, so CI would leave out the other tests`);
  }
}

/** The tests made on the first of these lines that has any. `lines` is from, to, from, to. */
function testsAt(lines) {
  for (let at = 0; at < lines.length; at += 2) {
    const isHere = (node) =>
      node && (node.lines?.some((line) => line >= lines[at] && line <= lines[at + 1]) || isHere(node.parent));
    const found = suite.tests.filter(isHere);
    if (found.length) {
      return found;
    }
  }
  return [];
}

let file;
let suite;
let vitest;
let openBlocks = new Set();

async function closeBlocks() {
  for (const { hooks } of [...openBlocks].reverse()) {
    for (const { run } of hooks.afterAll) {
      const closing = (async () => run())();
      if (!(await soon(closing))) {
        await freeAll();
        await soon(closing);
      }
    }
  }
  openBlocks = new Set();
}

function restoreEnvironment() {
  for (const key of Object.keys(realEnv)) {
    if (!(key in environment)) {
      delete realEnv[key];
    }
  }
  for (const [key, value] of Object.entries(environment)) {
    if (realEnv[key] !== value) {
      realEnv[key] = value;
    }
  }
}

const EMPTY = {
  crashed: '',
  worn: false,
  failed: false,
  index: -1,
  name: '',
  message: '',
  hits: 0,
  like: [],
  us: 0,
  expired: false,
  rss: 0,
  tests: [],
  ended: [],
  problems: [],
  mutants: [],
  read: [],
  env: [],
  spawned: false,
  many: false,
  loaded: []
};
/** The error, with only the project's own lines in its trace. */
const readable = (error) =>
  String(error?.stack ?? error)
    .split('\n')
    .filter(
      (line) =>
        !/^\s+at /.test(line) ||
        !(line.includes(__dirname) || line.includes('node:internal'))
    )
    .join('\n')
    .replaceAll(`${root}/`, '');
const micros = (from) => Math.ceil((now() - from) * 1000);

const outcome = (failure, extra) => ({
  worn: modules.rewired(),
  failed: Boolean(failure),
  index: failure?.test ?? -1,
  name: failure?.name ?? '',
  message: String(failure?.error?.message ?? failure?.error ?? '').slice(
    0,
    details ? 4000 : 300
  ),
  ...bugs.outcome(),
  ...extra
});

const commands = {
  async load(command) {
    const started = now();
    await closeBlocks();
    vitest?.reset();
    modules.reset({ vendor: command.vendor });
    restoreEnvironment();
    world.reset();
    if (command.report && file) {
      loader.forget(join(root, file));
    }
    file = command.file;
    bugs.load(file);
    bugs.activate(command);
    traced?.start();
    const spot = spots.find((one) => one.file === file);
    const { suite: collected, globals } = suites.createCollector(
      onCi || spot ? () => suites.linesOf(join(root, file)) : undefined
    );
    suite = collected;
    vitest = createVitest({ root, suite, options, fileName: () => file });
    const { vi } = modules.useVitest(vitest);
    Object.assign(
      globalThis,
      globals,
      { jest: modules.globalJest },
      ofVitest && { ...vitest.names, vi, vitest: vi }
    );
    let failure;
    try {
      refuseBrowser(file);
      await modules.loadSetup(settings.setup);
      await modules.enter(file);
      await vitest.finish();
      refuseFocus();
    } catch (error) {
      failure = { name: 'load', error };
    }
    for (const test of name ? suite.tests : []) {
      test.skip ||= !fullName(test).includes(name);
    }
    if (spot) {
      const chosen = new Set(spot.around.flatMap(testsAt));
      for (const test of suite.tests) {
        test.skip ||= !chosen.has(test);
      }
    }
    return outcome(failure, {
      us: micros(started),
      rss: process.memoryUsage().rss,
      tests: command.report
        ? suite.tests.map((test) => ({
            name: fullName(test),
            on: suites.enabled(suite, test)
          }))
        : []
    });
  },

  async run(command) {
    bugs.activate(command);
    const wanted = command.tests.length ? new Set(command.tests) : undefined;
    const limit = { at: now() + command.limitMs, expired: false };
    const ended = [];
    const problems = [];
    let startedTest;
    const builtIns = command.on.length ? watch(watch.BUILT_INS) : undefined;
    const started = now();
    const failure = await runner.runBlock(suite.top, {
      bail: !command.report,
      limit,
      wanted: (test) =>
        suites.enabled(suite, test) && (!wanted || wanted.has(test.index)),
      keepHooks: settings.keepHooks
        ? (node, kind) => {
            const open = kind === 'afterAll' || openBlocks.has(node);
            openBlocks.add(node);
            return open;
          }
        : undefined,
      hook: () => bugs.enter(bugs.HOOK),
      start: (test) => {
        running = test;
        bugs.enter(test.index);
        if (command.report) {
          write(`>${test.index}`);
        }
        startedTest = now();
      },
      end: (test, failed, left) => {
        if (!command.report) {
          return;
        }
        const us = micros(startedTest);
        bugs.took(test.index, us);
        write('>');
        ended.push({
          index: test.index,
          how: left ? 'Left' : failed ? 'Failed' : 'Passed',
          us,
          message: failed ? readable(failed.error) : ''
        });
      },
      problem: (name, error) => {
        if (command.report) {
          problems.push({ name, message: readable(error) });
        }
      }
    });
    builtIns?.reset();
    isHung = limit.expired || Boolean(failure && limit.stuck);
    return outcome(failure, {
      us: micros(started),
      expired: isHung,
      ended,
      problems
    });
  },

  coverage: () => ({ mutants: bugs.seen(), ...traced?.seen() }),

  async close() {
    await closeBlocks();
    return { rss: process.memoryUsage().rss };
  }
};

let queue = Promise.resolve();
createInterface({ input: process.stdin })
  .on('line', (line) => {
    queue = queue.then(async () => {
      const command = parse(line);
      try {
        send({ ...EMPTY, ...(await commands[command.op](command)) });
      } catch (error) {
        send({ ...EMPTY, crashed: String(error?.stack ?? error) });
      }
    });
  })
  .on('close', () => queue.finally(() => exit(0)));
send(EMPTY);
