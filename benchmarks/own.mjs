// node own.mjs library|random|bugs [rounds] [folder,folder]   times bloodwork next to Vitest, Rstest and Stryker
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dirname;
const work = join(here, 'work');
const library = join(work, 'es-toolkit');
const bin = (name) => join(here, 'node_modules/.bin', name);
const LIBRARY = { url: 'https://github.com/toss/es-toolkit', tag: 'v1.54.0', commit: '7a60c332e2f5a69667d8d03661136350f3ed746f' };
const LEFT_OUT = {
  'src/function/retry.spec.ts': 'times a real wait, and can fail in any tool by a tenth of a millisecond',
  'src/promise/delay.spec.ts': 'times a real wait, and can fail in any tool by a tenth of a millisecond',
  'src/object/cloneDeep.dom.spec.ts': 'needs happy-dom, which bloodwork does not support',
  'src/predicate/isBrowser.spec.ts': 'needs happy-dom, which bloodwork does not support',
  'src/util/serialize.spec.ts': 'checks the source text of a function, which bloodwork does not keep',
  'src/error/TimeoutError.spec.ts': 'resets modules in a way Rstest only knows under its own name',
  'src/error/AbortError.spec.ts': 'resets modules in a way Rstest only knows under its own name',
  'src/array/chunk.spec.ts': 'fails in Vitest with fast-check 5',
  'src/util/hash/sha256.spec.ts': 'fails in Vitest with fast-check 5'
};
const [what, rounds = '5', folders = 'array,error,function,map,math,object,predicate,promise,set,string,util'] = process.argv.slice(2);
const FOLDERS = folders.split(',');
const VITEST_NAMES = `export * from '@rstest/core';
export { rs as vi } from '@rstest/core';
const nothing = new Proxy(() => nothing, { get: () => nothing });
export const expectTypeOf = nothing;
`;
const RANDOM = [
  ['sorts', 'fc.array(fc.integer())', '(a) => { const s = [...a].sort((x, y) => x - y); return s.every((n, i) => !i || s[i - 1] <= n); }'],
  ['records', 'fc.record({ a: fc.string(), b: fc.boolean(), n: fc.nat() })', '(v) => JSON.parse(JSON.stringify(v)).a === v.a'],
  ['texts', 'fc.string({ maxLength: 20 }), fc.string({ maxLength: 20 })', '(a, b) => (a + b).startsWith(a) && (a + b).endsWith(b)'],
  ['doubles', 'fc.double({ noNaN: true, min: -1e9, max: 1e9 })', '(x) => Math.floor(x) <= x && x <= Math.ceil(x)'],
  ['tuples', 'fc.tuple(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 1, max: 50 }))', '([n, d]) => Math.floor(n / d) * d + (n % d) === n'],
  ['one of', 'fc.oneof(fc.integer(), fc.string(), fc.boolean())', "(v) => ['number', 'string', 'boolean'].includes(typeof v)"],
  ['map and filter', 'fc.integer({ min: 0, max: 10000 }).map((n) => n * 2).filter((n) => n % 3 !== 0)', '(n) => n % 2 === 0 && n % 3 !== 0'],
  ['unique lists', 'fc.uniqueArray(fc.integer({ min: 0, max: 100 }), { maxLength: 10 })', '(a) => new Set(a).size === a.length']
];

function installBloodwork() {
  const folder = join(here, 'node_modules/bloodwork');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  must('tar', ['xzf', join(here, 'bloodwork.tgz'), '-C', folder, '--strip-components', '1'], here);
  rmSync(bin('bloodwork'), { force: true });
  symlinkSync('../bloodwork/bloodwork.cjs', bin('bloodwork'));
}

function configure(folder, include, exclude = []) {
  const lists = `include: ${JSON.stringify(include)}, exclude: ${JSON.stringify(exclude)}`;
  writeFileSync(join(folder, 'vitest.config.mjs'), `export default { test: { ${lists}, watch: false } };\n`);
  writeFileSync(join(folder, 'vitest-names.mjs'), VITEST_NAMES);
  writeFileSync(join(folder, 'rstest.config.mjs'), `export default { ${lists}, resolve: { alias: { vitest: './vitest-names.mjs' } } };\n`);
}

function prepareLibrary() {
  if (!existsSync(library)) {
    must('git', ['clone', '-q', '--depth', '1', '-c', 'advice.detachedHead=false', '--branch', LIBRARY.tag, LIBRARY.url, library], work);
  }
  if (must('git', ['rev-parse', 'HEAD'], library).trim() !== LIBRARY.commit) {
    throw Error(`${LIBRARY.tag} is not the commit it was`);
  }
  rmSync(join(library, 'vitest.config.mts'), { force: true });
  for (const path of Object.keys(LEFT_OUT)) {
    rmSync(join(library, path), { force: true });
  }
  configure(library, ['src/**/*.spec.ts']);
  return library;
}

function prepareRandom() {
  const folder = join(work, 'random');
  mkdirSync(join(folder, 'src'), { recursive: true });
  writeFileSync(join(folder, 'package.json'), '{ "private": true }\n');
  for (let file = 0; file < 12; file += 1) {
    const tests = RANDOM.map(
      ([name, values, holds]) =>
        `it('${name} ${file}', async () => {\n  await fc.assert(fc.property(${values}, ${holds}), { numRuns: 100000 });\n}, 120000);\n`
    );
    writeFileSync(join(folder, `src/r${file}.spec.ts`), `import { it } from 'vitest';\nimport * as fc from 'fast-check';\n\n${tests.join('\n')}`);
  }
  configure(folder, ['src/**/*.spec.ts']);
  return folder;
}

function must(command, args, cwd, mayFail = false) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30 });
  if (status !== 0 && !mayFail) {
    throw error ?? Error(`${command} ${args.join(' ')} ended with ${status}\n${stdout.slice(-3000)}\n${stderr.slice(-3000)}`);
  }
  return stdout;
}

const plain = (text) => text.replace(/\u001b\[[0-9;]*m/g, '');
const vitestCount = (out) => Number(/Tests\s+.*?(\d+) passed/.exec(plain(out))[1]);
const rstestCount = (out) => JSON.parse(out.slice(out.indexOf('{'))).summary.passedTests;
const VITEST = ['run', '--reporter=default'];
const RSTEST = ['run', '--reporter=json'];
const runners = [
  { name: 'bloodwork', args: ['--json'], count: (out) => JSON.parse(out).passed },
  { name: 'vitest', args: VITEST, count: vitestCount },
  { name: 'vitest, files not kept apart', tool: 'vitest', args: [...VITEST, '--pool=threads', '--no-isolate'], mayFail: true, count: vitestCount },
  { name: 'rstest', args: RSTEST, count: rstestCount },
  { name: 'rstest, files not kept apart', tool: 'rstest', args: [...RSTEST, '--isolate=false'], mayFail: true, count: rstestCount }
];

const caught = new Set(['Caught', 'TimedOut', 'Killed', 'Timeout', 'RuntimeError']);
const spot = (file, line, column, was, now) => JSON.stringify([file, line, column, was.replace(/\s+/g, ''), now.replace(/\s+/g, '')]);
const between = (source, { start, end }) => {
  const lines = source.split('\n').slice(start.line - 1, end.line);
  lines[lines.length - 1] = lines.at(-1).slice(0, end.column - 1);
  lines[0] = lines[0].slice(start.column - 1);
  return lines.join('\n');
};
const planters = [
  {
    name: 'bloodwork',
    args: ['mutate', '--fresh', '--json', ...FOLDERS.map((folder) => `src/${folder}`)],
    count: (out) => JSON.parse(out).mutants.map((m) => [spot(m.file, m.line, m.column, m.original, m.replacement), caught.has(m.verdict)])
  },
  {
    name: 'stryker with vitest',
    tool: 'stryker',
    args: ['run'],
    count: () => {
      const { files } = JSON.parse(readFileSync(join(library, 'reports/mutation/mutation.json'), 'utf8'));
      return Object.entries(files).flatMap(([file, { source, mutants }]) =>
        mutants.map((m) => [spot(file, m.location.start.line, m.location.start.column, between(source, m.location), m.replacement), caught.has(m.status)])
      );
    }
  }
];

const clean = (folder) => ['node_modules', '.stryker-tmp', 'reports', 'dist'].forEach((name) => rmSync(join(folder, name), { recursive: true, force: true }));

function time({ name, tool = name, args, mayFail }, folder) {
  const clock = join(work, 'time.txt');
  const out = must('/usr/bin/time', ['-p', '-o', clock, bin(tool), ...args], folder, mayFail);
  const [real, user, system] = ['real', 'user', 'sys'].map((word) => Number(new RegExp(`^${word}\\s+([\\d.]+)`, 'm').exec(readFileSync(clock, 'utf8'))[1]));
  return { seconds: real, processor: user + system, out };
}

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

function race(entries, folder, rounds) {
  const results = entries.map(({ name }) => ({ name, first: [], again: [], processor: [], passed: 0 }));
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < entries.length; i += 1) {
      const at = (i + round) % entries.length;
      clean(folder);
      for (const when of ['first', 'again']) {
        const { seconds, processor, out } = time(entries[at], folder);
        results[at][when].push(seconds);
        if (when === 'again') {
          results[at].processor.push(processor);
        }
        results[at].passed = entries[at].count(out);
      }
      console.error(`${round + 1}/${rounds} ${entries[at].name}: ${results[at].first.at(-1).toFixed(2)} s, again ${results[at].again.at(-1).toFixed(2)} s, processor ${results[at].processor.at(-1).toFixed(1)} s, ${results[at].passed} passed`);
    }
  }
  const counts = new Set(results.filter((_, i) => !entries[i].mayFail).map(({ passed }) => passed));
  if (counts.size !== 1) {
    throw Error(`The tools did not pass the same tests: ${[...counts]}`);
  }
  return results.map((result) => ({ ...result, firstMiddle: middle(result.first), againMiddle: middle(result.again), processorMiddle: middle(result.processor) }));
}

function plant(rounds) {
  const folder = prepareLibrary();
  const mutate = FOLDERS.flatMap((name) => [`src/${name}/**/*.ts`]).concat('!src/**/*.spec.ts');
  writeFileSync(join(folder, 'stryker.config.json'), JSON.stringify({ testRunner: 'vitest', plugins: [import.meta.resolve('@stryker-mutator/vitest-runner')], mutate, reporters: ['json'], checkers: [], coverageAnalysis: 'perTest' }));
  const results = planters.map(({ name }) => ({ name, first: [] }));
  for (let round = 0; round < rounds; round += 1) {
    planters.forEach((planter, i) => {
      clean(folder);
      const { seconds, out } = time(planter, folder);
      results[i].first.push(seconds);
      results[i].answers = planter.count(out);
      console.error(`${planter.name}: ${seconds.toFixed(1)} s, ${results[i].answers.length} bugs`);
    });
  }
  const [ours, theirs] = results.map(({ answers }) => new Map(answers));
  const both = [...ours.keys()].filter((key) => theirs.has(key));
  const same = both.filter((key) => ours.get(key) === theirs.get(key));
  return {
    results: results.map(({ name, first, answers }) => ({ name, first, firstMiddle: middle(first), bugs: answers.length, caught: answers.filter(([, found]) => found).length })),
    triedByBoth: both.length,
    sameAnswer: same.length,
    otherAnswer: both.filter((key) => !same.includes(key))
  };
}

const jobs = {
  library: () => race(runners, prepareLibrary(), Number(rounds)),
  random: () => race(runners, prepareRandom(), Number(rounds)),
  bugs: () => plant(Number(rounds))
};
mkdirSync(work, { recursive: true });
installBloodwork();
const result = {
  what,
  machine: `${cpus()[0].model}, ${availableParallelism()} processors`,
  node: process.version,
  versions: JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).devDependencies,
  results: jobs[what]()
};
writeFileSync(join(work, `${what}.json`), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
