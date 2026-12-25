const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync, readdirSync, writeSync } = require('node:fs');
const Module = require('node:module');
const { cpus } = require('node:os');
const { dirname, isAbsolute, join, relative, resolve } = require('node:path');
const matches = require('./globs.cjs');
const { settled } = require('./interop.cjs');
const { withRequire } = require('./runtime.cjs');

/**
 * Tells bloodwork about this machine and about the Vitest or Jest config of this project.
 * Only settings that say which tests run, and how. The rest is for the real tools.
 */
const root = process.cwd();
const [, , blood] = process.argv;
const KINDS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];
const TRANSLATED = /\.[cm]?[jt]s$/;
const TOOLS = /^(vite|vitest|rollup|rolldown|webpack)(\/|$)|^@vitejs\/|^vite-|^@vitest\//;
const list = (value) => (value === undefined || value === null ? [] : [value].flat());
const isPlain = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** An alias may be written as an object or as a list. */
const aliasList = (given) =>
  Array.isArray(given)
    ? given
    : Object.entries(given ?? {}).map(([find, replacement]) => ({ find, replacement }));

function merge(below, above) {
  const out = { ...below };
  for (const [key, value] of Object.entries(above ?? {})) {
    if (key === 'alias' && out[key]) {
      out[key] = [...aliasList(value), ...aliasList(out[key])];
    } else if (Array.isArray(out[key]) && Array.isArray(value)) {
      out[key] = [...out[key], ...value];
    } else if (isPlain(out[key]) && isPlain(value)) {
      out[key] = merge(out[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

const EXCLUDED = ['**/node_modules/**', '**/.git/**'];
/** Plugins and other parts of build tools do nothing here. */
const nothing = new Proxy(() => undefined, {
  get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : nothing),
  apply: () => nothing
});
const same = (config) => config;
const tools = {
  __esModule: true,
  default: nothing,
  defineConfig: same,
  defineProject: same,
  defineWorkspace: same,
  mergeConfig: (below, above) => merge(below, above),
  configDefaults: { exclude: EXCLUDED, include: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'] },
  coverageConfigDefaults: { exclude: [], include: [] },
  loadEnv: () => ({ ...process.env })
};
const toolkit = new Proxy(tools, { get: (own, key) => (key in own ? own[key] : nothing) });

function translate(path) {
  const { status, stdout, stderr } = spawnSync(blood, ['bloodwork:js', path], {
    encoding: 'utf8',
    maxBuffer: 1 << 28
  });
  if (status !== 0) {
    throw new Error(stderr);
  }
  return JSON.parse(stdout);
}

const loadReal = Module._load;
const findReal = Module._resolveFilename;
Module._resolveFilename = (request, ...rest) => {
  try {
    return findReal(request, ...rest);
  } catch (error) {
    if (!/^\..*\.[cm]?js$/.test(request)) {
      throw error;
    }
    return findReal(request.replace(/js$/, 'ts'), ...rest);
  }
};
const compileReal = Module._extensions['.js'];
const inProject = (path) => !path.includes('/node_modules/');
Module._load = (request, ...rest) => (TOOLS.test(request) ? toolkit : loadReal(request, ...rest));
for (const kind of KINDS) {
  Module._extensions[`.${kind}`] = (module, path) => {
    if (!inProject(path) || kind === 'cjs') {
      compileReal(module, path);
      return;
    }
    module.later = new Function(
      'exports, require, module, __filename, __dirname',
      `"use strict";{${translate(path)}
}`
    ).call(module.exports, module.exports, withRequire(module).require.bind(module), module, path, dirname(path));
  };
}

async function load(path, given) {
  if (path.endsWith('.json')) {
    return JSON.parse(readFileSync(path, 'utf8'));
  }
  await settled(() => Module._load(path));
  const module = Module._cache[path];
  await module.later;
  const found = module.exports?.default ?? module.exports;
  return typeof found === 'function' ? found(given) : found;
}

const inside = (path) => relative(root, resolve(root, path));

/** Every TypeScript file that `wanted` picks. */
function walk(folder, wanted, out = []) {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git') {
        walk(path, wanted, out);
      }
    } else if (/(?<!\.d)\.ts$/.test(path) && wanted(path)) {
      out.push(path);
    }
  }
  return out;
}

/** `^@/(.*)$` and the like, as `tsconfig.json` would write it. */
function plainName(pattern) {
  const [, body] = /^\^(.*)\$$/.exec(pattern) ?? [];
  const name = body?.replace(/\((?:\.\*|\.\+)\)/, '*').replace(/\\([./@$-])/g, '$1');
  return name && !/[\\()[\]?+^$|]|\*.*\*/.test(name) ? name : undefined;
}
const isPath = (target) => isAbsolute(target) || target.startsWith('.');

function vitestAliases(given) {
  const unread = [];
  const aliases = aliasList(given).flatMap(({ find, replacement: target }) => {
    const name = find instanceof RegExp ? plainName(find.source) : find;
    if (name === undefined || typeof target !== 'string' || !isPath(target)) {
      unread.push(String(find));
      return [];
    }
    if (find instanceof RegExp) {
      return [{ name, targets: [inside(target.replace(/\$1/, '*'))] }];
    }
    const to = inside(target);
    const below = { name: `${name.replace(/\/$/, '')}/*`, targets: [`${to}/*`] };
    return name.endsWith('/') ? [below] : [{ name, targets: [to] }, below];
  });
  return { aliases, unread };
}

function readVitest(config, unused) {
  const { test = {}, resolve: resolving = {} } = config ?? {};
  const { aliases, unread } = vitestAliases(resolving.alias);
  const own = vitestAliases(test.alias);
  unused.push(...['globalSetup', 'projects', 'workspace'].filter((name) => list(test[name]).length));
  unused.push(...[...own.unread, ...unread].map((find) => `alias ${find}`));
  if (list(resolving.conditions).length) {
    unused.push('resolve.conditions');
  }
  if (![undefined, 'node'].includes(test.environment)) {
    unused.push(`environment ${test.environment}`);
  }
  const folder = test.dir ?? test.root ?? config?.root;
  const included = list(test.include);
  const excluded = list(test.exclude);
  const start = folder ? inside(folder) : '';
  const isIn = matches(included.length ? included : tools.configDefaults.include);
  const isOut = matches([...EXCLUDED, ...excluded]);
  const seen = (path) => (start ? relative(start, path) : path);
  const chosen = included.length > 0 || excluded.length > 0 || start !== '';
  return {
    chosen,
    tests: chosen ? walk(start, (path) => isIn(seen(path)) && !isOut(seen(path))) : [],
    setup: list(test.setupFiles).map((path) => (isPath(path) ? inside(path) : path)),
    aliases: [...own.aliases, ...aliases],
    options: Object.fromEntries(
      [
        'testTimeout',
        'hookTimeout',
        'retry',
        'clearMocks',
        'mockReset',
        'restoreMocks',
        'unstubEnvs',
        'unstubGlobals',
        'env'
      ]
        .filter((name) => test[name] !== undefined)
        .map((name) => [name, test[name]])
    )
  };
}

function readJest(config, unused, folder) {
  const base = config.rootDir ? resolve(folder, config.rootDir) : folder;
  const place = (path) => {
    const full = path.replaceAll('<rootDir>', base);
    return isPath(full) ? inside(full) : full;
  };
  unused.push(
    ...['globalSetup', 'projects', 'preset', 'snapshotSerializers'].filter((name) => list(config[name]).length)
  );
  if (!/^(undefined|node|jest-environment-node)$/.test(String(config.testEnvironment))) {
    unused.push(`testEnvironment ${config.testEnvironment}`);
  }
  const aliases = Object.entries(config.moduleNameMapper ?? {}).flatMap(([pattern, targets]) => {
    const name = plainName(pattern);
    const paths = list(targets).map((path) => path.replaceAll('<rootDir>', base).replace(/\$1/, '*'));
    if (name === undefined || !paths.every(isPath)) {
      unused.push(`moduleNameMapper ${pattern}`);
      return [];
    }
    return [{ name, targets: paths.map(inside) }];
  });
  const roots = list(config.roots).map(place);
  const globs = list(config.testMatch).map((glob) => glob.replaceAll('<rootDir>', base));
  const ignored = list(config.testPathIgnorePatterns).map((text) => new RegExp(text.replaceAll('<rootDir>', base)));
  const patterns = list(config.testRegex).map((text) => new RegExp(text));
  const chosen = [globs, patterns, ignored, roots].some((given) => given.length > 0) || base !== root;
  const isIn = matches(globs.length ? globs : ['**/__tests__/**/*.ts', '**/*.{test,spec}.ts']);
  const wanted = (path) => {
    const full = join(root, path);
    return (patterns.length ? patterns.some((one) => one.test(full)) : isIn(full)) && !ignored.some((one) => one.test(full));
  };
  return {
    chosen,
    tests: chosen ? (roots.length ? roots : [inside(base)]).flatMap((start) => walk(start, wanted)) : [],
    setup: [...list(config.setupFiles), ...list(config.setupFilesAfterEnv)].map(place),
    aliases,
    options: Object.fromEntries(
      Object.entries({
        testTimeout: config.testTimeout,
        clearMocks: config.clearMocks,
        mockReset: config.resetMocks,
        restoreMocks: config.restoreMocks
      }).filter(([, value]) => value !== undefined)
    )
  };
}

const first = (name, kinds) => kinds.map((kind) => `${name}.${kind}`).find((path) => existsSync(join(root, path)));

/** The config file this project has, and how to read it. */
function find() {
  const vitest = first('vitest.config', KINDS);
  if (vitest) {
    return { from: vitest, read: readVitest };
  }
  const vite = first('vite.config', KINDS);
  if (vite && /\btest\s*:/.test(readFileSync(join(root, vite), 'utf8'))) {
    return { from: vite, read: readVitest };
  }
  const jest = first('jest.config', [...KINDS, 'json']);
  if (jest) {
    return { from: jest, read: readJest };
  }
  const own = existsSync(join(root, 'package.json')) && JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).jest;
  return typeof own === 'string'
    ? { from: own, read: readJest }
    : own && { from: 'package.json', read: readJest, config: own };
}

const EMPTY = { from: '', error: '', unused: [], chosen: false, tests: [], setup: [], aliases: [], options: '{}' };

async function answer() {
  const found = find();
  if (!found) {
    return EMPTY;
  }
  const { from, read, config } = found;
  const unused = [];
  try {
    process.env.VITEST ??= 'true';
    process.env.NODE_ENV ??= 'test';
    const before = { ...process.env };
    const path = join(root, from);
    const value = config ?? (await load(path, { mode: 'test', command: 'serve' }));
    const { options, ...rest } = read(value, unused, dirname(path));
    const changed = Object.entries(process.env).filter(([name, text]) => before[name] !== text);
    const env = { ...options.env, ...Object.fromEntries(changed) };
    return { ...EMPTY, ...rest, from, unused, options: JSON.stringify({ ...options, env }) };
  } catch (error) {
    return { ...EMPTY, from, error: String(error?.message ?? error) };
  }
}

/** Enough to see that a value changed, and too little to know it. */
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const outside = Object.fromEntries(Object.entries(process.env).map(([name, value]) => [name, hash(value)]));

answer().then((found) => {
  const [node] = process.versions.node.split('.');
  writeSync(1, `\n@${JSON.stringify({ node: Number(node), processors: cpus().length, version: `${process.version} ${process.platform} ${process.arch}`, env: outside, ...found })}\n`);
  process.exit(0);
});
