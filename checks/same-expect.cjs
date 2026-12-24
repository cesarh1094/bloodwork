const { expect: theirs } = require('expect');
const { ModuleMocker } = require('jest-mock');
const { bind } = require('jest-each');
const createEach = require('../helper/each.cjs');
const { expect: ours } = require('../helper/expect.cjs');
const mocks = require('../helper/mocks.cjs');
const compare = require('./random-checks.cjs');

const rounds = Number(process.argv[2] ?? 200000);
const theirMocks = new ModuleMocker(globalThis);
const result = compare({
  theirs,
  ours,
  theirFn: () => theirMocks.fn(),
  ourFn: () => mocks.fn(),
  rounds,
  seed: Number(process.argv[3] ?? 1)
});

const titles = [
  [
    '%s is %j',
    [
      ['a', { b: 1 }],
      ['%d', null]
    ]
  ],
  ['number %i at %#', [1, 2.5]],
  ['$a.b and $c', [{ a: { b: 'x' }, c: 2 }]],
  ['100%% of %s', ['a']],
  ['plain', [[1], [2]]]
];
for (const [title, rows] of titles) {
  const [a, b] = [bind, (register) => createEach(register)].map((make) => {
    const names = [];
    make((name) => names.push(name), false)(rows)(title, () => undefined);
    return names.join('|');
  });
  if (a !== b) {
    result.wrong.set(title, [[a, b]]);
  }
}
if (process.argv[4]) {
  console.log(result.tally);
}
process.exitCode = compare.report(result, rounds) ? 1 : 0;
