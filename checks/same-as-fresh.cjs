/** After every change to a project, the answers bloodwork remembers and the ones it finds from scratch are the same. `quiet` lets files behind an index stay away. */
const { spawnSync } = require('node:child_process');
const { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');

const sideEffects = process.argv[2] === 'quiet' ? false : undefined;
const FILES = {
  'package.json': JSON.stringify({ jest: {}, sideEffects }),
  'fixtures/rates.json': '{ "tax": 10 }',
  'src/index.ts': "export * from './price';\nexport * from './tax';\nexport { label as name } from './label';\n",
  'src/price.ts':
    "import { tax } from './index';\nexport const BASE = 5;\nexport const price = (count: number) => {\n  if (count > 10) {\n    return count * BASE - 1;\n  }\n  return count * BASE + tax(count, 0);\n};\n",
  'src/tax.ts': 'export const tax = (cents: number, rate: number) => (rate > 0 ? Math.round((cents * rate) / 100) : 0);\n',
  'src/label.ts': "export const label = (text: string) => (text === '' ? 'none' : text.trim());\n",
  'src/other.ts': "export const label = (text: string) => (text === '' ? 'nothing' : text.trim());\n",
  'src/price.test.ts':
    "import { price } from './index';\nit('counts', () => expect(price(2)).toBe(10));\nit('takes one off', () => expect(price(11)).toBe(54));\nit('sets a variable', () => {\n  process.env.PRICE = '1';\n  process.env.PRICE = '2';\n  delete process.env.PRICE;\n  expect(process.env.PRICE).toBeUndefined();\n});\n",
  'src/tax.test.ts':
    "import { readFileSync } from 'node:fs';\nimport { tax } from './tax';\nconst rate = JSON.parse(readFileSync('fixtures/rates.json', 'utf8')).tax;\nit('adds tax', () => expect(tax(100, rate)).toBe(rate));\n",
  'src/label.test.ts':
    "import { name } from './index';\nit('cleans', () => expect(name(' a ')).toBe('a'));\nit('has a default', () => expect(name('').length > 0).toBe(process.env.STRICT !== 'no'));\n",
  'src/later.ts': 'export const later = 1;\n',
  'src/bank.ts': 'export const pay = () => 1;\n',
  'src/mocked.test.ts':
    "import { tax } from './tax';\nimport { pay } from './bank';\njest.mock('./bank', () => ({ pay: () => 2 }));\nexport const later = () => import('./later');\nit('pays', () => expect(tax(50, 100) + pay()).toBe(52));\n",
  'src/started.test.ts':
    "import { execFileSync } from 'node:child_process';\nimport { tax } from './tax';\nit('asks a program', () => expect(tax(0, Number(execFileSync('cat', ['fixtures/rates.json']).length))).toBe(0));\n"
};

const root = mkdtempSync(join(tmpdir(), 'same-as-fresh-'));
const here = join(root, 'here');
const env = { ...process.env };
const write = (path, text) => {
  mkdirSync(dirname(join(here, path)), { recursive: true });
  writeFileSync(join(here, path), text);
};
const edit = (path, from, to) => {
  const text = readFileSync(join(here, path), 'utf8');
  if (!text.includes(from)) {
    throw new Error(`${path} has no ${from}`);
  }
  write(path, text.replace(from, to));
};
const mutate = (cwd, ...more) => {
  const { stdout, stderr } = spawnSync('bloodwork', ['mutate', '--json', ...more], { cwd, env, encoding: 'utf8' });
  const { ms, remembered, mutants, ...rest } = JSON.parse(stdout || JSON.stringify({ mutants: [], error: stderr }));
  // Any of the tests that notice a bug may come first.
  const told = mutants.map(({ test, testFile, verdict, ...bug }) => ({ ...bug, verdict }));
  return { remembered, all: mutants.length, skipped: rest.skipped?.length, told: JSON.stringify({ rest, told }, undefined, 1).replaceAll(cwd, '') };
};

const ALL = 'all';
const SOME = 'some';
const NONE = 'none';
const STEPS = [
  ['a first run', NONE, () => {}],
  ['nothing', SOME, () => {}],
  ['no more test that starts a program', ALL, () => rmSync(join(here, 'src/started.test.ts'))],
  ['nothing again', ALL, () => {}],
  ['a new file in the index that no test uses', ALL, () => {
    write('src/new.ts', 'export const fresh = 1;\n');
    edit('src/index.ts', "export * from './tax';", "export * from './tax';\nexport * from './new';");
  }],
  ['an edit in that file', ALL, () => edit('src/new.ts', '1', '2')],
  ['an edit in code that never loads', ALL, () => edit('src/later.ts', '1', '2')],
  ['lines that move', SOME, () => edit('src/price.ts', 'export const BASE', '\n\nexport const BASE')],
  ['a test that sees less', SOME, () => edit('src/price.test.ts', 'toBe(54)', 'toBeGreaterThan(1)')],
  ['a test that sees more', SOME, () => edit('src/price.test.ts', 'toBeGreaterThan(1)', 'toBe(54)')],
  ['a file that a test reads', SOME, () => write('fixtures/rates.json', '{ "tax": 0 }')],
  ['that file as it was', SOME, () => write('fixtures/rates.json', '{ "tax": 10 }')],
  ['a name that comes from another file', SOME, () => edit('src/index.ts', './label', './other')],
  ['new code in a file many use', SOME, () => edit('src/tax.ts', 'rate > 0', 'rate > 0 && cents > 0')],
  ['the environment, and with it a test that fails', SOME, () => {
    env.STRICT = 'no';
  }],
  ['the environment as it was', SOME, () => {
    delete env.STRICT;
  }],
  ['another package', NONE, () => write('package.json', JSON.stringify({ jest: {}, sideEffects, dependencies: { a: '1.0.0' } }))],
  ['a test file that is gone', SOME, () => rmSync(join(here, 'src/label.test.ts'))],
  ['nothing at the end', ALL, () => {}],
  ['code that loads and no test uses', SOME, () => {
    write('src/table.ts', "export const table = { kind: 'a' };\n");
    edit('src/index.ts', "export * from './tax';", "export * from './tax';\nexport * from './table';");
  }],
  ['an edit in that code', SOME, () => edit('src/table.ts', "'a'", "'b'")],
  ['a mocked file that is gone', SOME, () => rmSync(join(here, 'src/bank.ts'))]
];

let bad = 0;
try {
  for (const [path, text] of Object.entries(FILES)) {
    write(path, text);
  }
  mkdirSync(join(here, 'node_modules'));
  for (const [name, wanted, change] of STEPS) {
    change();
    const copy = join(root, 'copy');
    cpSync(here, copy, { recursive: true });
    const [kept, fresh] = [mutate(here), mutate(copy, '--fresh')];
    rmSync(copy, { recursive: true });
    const { remembered, all } = kept;
    const amount = remembered === 0 ? NONE : remembered === all ? ALL : SOME;
    const skipped = env.STRICT || !existsSync(join(here, 'src/bank.ts')) ? 1 : 0;
    const right = kept.told === fresh.told && fresh.skipped === skipped && amount === wanted && fresh.remembered === 0;
    bad += right ? 0 : 1;
    console.log(`${right ? 'same' : 'DIFFERENT'} after ${name}: ${remembered} of ${all} remembered${amount === wanted ? '' : `, expected ${wanted}`}`);
    if (fresh.skipped !== skipped) {
      console.log(`  ${fresh.skipped} test files left out, expected ${skipped}`);
    }
    if (kept.told !== fresh.told) {
      const [a, b] = [kept.told.split('\n'), fresh.told.split('\n')];
      console.log(a.map((line, at) => (line === b[at] ? '' : `  ${line}  |  ${b[at]}`)).filter(Boolean).slice(0, 8).join('\n'));
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(bad ? 1 : 0);
