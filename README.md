# bloodwork

[![checks](https://github.com/cesarh1094/bloodwork/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/cesarh1094/bloodwork/actions/workflows/checks.yml)

Runs your TypeScript tests, and finds the bugs they would miss.

One small program, written in [Blood](https://github.com/anomalyco/blood). It does the work of a test runner (Jest or Vitest), a bug planter (Stryker) and a property tester (fast-check). Nothing to add to your project, nothing to set up.

## Use it

In any TypeScript project, with Node 18 or newer:

```sh
npx bloodwork           # run every *.test.ts and *.spec.ts
npx bloodwork mutate    # plant bugs, and list the ones no test notices
```

Your tests run in Node. To run them in Bun or Deno instead, add `--runtime bun` or `--runtime deno`. This is new, so see the [limits](#limits).

That is all. To keep one version for everybody, add it to the project: `npm install --save-dev bloodwork`. A run looks like this:

```diff
  Your tests still pass with these bugs in

  src/cart.ts:11
- cents >= FREE_SHIPPING_FROM
+ cents > FREE_SHIPPING_FROM

  src/cart.ts   ■■■■■■■■■■■■□□   12 of 14

  85% caught   12 of 14 bugs   2 missed   0.3 s
```

It read `cart.ts`, changed `>=` to `>`, and every test still passed. So no test orders exactly enough for free shipping. Try it yourself in [`example/`](example).

## How fast is it?

Seconds for a first run of Rstest's own benchmark, on GitHub's Macs. Shorter is faster:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="benchmarks/speed-dark.svg">
  <img alt="Seconds for a first run of six projects, for bloodwork, Rstest, Vitest and Jest. benchmarks/README.md has the same numbers in a table." src="benchmarks/speed-light.svg">
</picture>

- **Tests:** fastest in all six projects.
- **A real library:** the 5,151 tests of es-toolkit take 7 seconds. Rstest takes 25 and Vitest 34, with test files kept apart.
- **Planted bugs:** about 3,300 in 1.4 minutes. Stryker takes 10, and agrees on every bug both tried.
- **Random input:** 96 tests with 100,000 random values each take 4 seconds. Rstest and Vitest take 9.

[All numbers, what to doubt, and how to run it yourself](benchmarks/README.md).

## More commands

```sh
bloodwork cart                  # test files with "cart" in their path
bloodwork cart:12               # the test on line 12
bloodwork --name "free shipping" # tests with this text in their name
bloodwork mutate src/cart.ts    # plant bugs in one file or folder
bloodwork mutate src/cart.ts#total,shipping   # only in these functions
bloodwork mutate --fresh        # forget the last answers, try every bug again
bloodwork --json                # a report for other programs
```

At a terminal you get color, the line of code that failed, and a line that shows how far the run is. Files, CI and coding agents (Claude Code, Codex, Cursor, Gemini and others) get short plain text. `NO_COLOR=1` gives you the plain text too.

A forgotten `.only` fails when `CI` is set, because it hides the other tests. A test file without tests always fails.

Test files run next to each other. Some cannot, because they use the same port, folder or database. So a file that fails runs once more when all others are done, and only that run counts. If it passes then, the report says so. Once five files have failed on their own too, the rest are not tried again.

It ends with 1 when a test failed, also without a bug in the code, 2 when it could not run, and 0 otherwise. A missed bug is news, not a failure.

## Writing tests

Tests look like Jest tests or Vitest tests. Keep the ones you have:

```ts
import { expect, it, vi } from 'vitest';
import { checkout } from './shop';

vi.mock('./bank', () => ({ charge: vi.fn(() => 'paid') }));

it('charges the total', async () => {
  await expect(checkout([5, 7])).resolves.toBe('paid');
});
```

Nothing to switch on. A file that imports `vitest` gets Vitest's rules, any other file gets Jest's. Without imports, a project with `vitest` and no `jest` in its `package.json` gets Vitest's.

Importing `fast-check` or `@fast-check/vitest` works too, without installing it:

```ts
import fc from 'fast-check';

it('never asks for less than the items cost', () => {
  fc.assert(
    fc.property(fc.array(item), (items) => {
      expect(total(items)).toBeGreaterThanOrEqual(subtotal(items));
    })
  );
});
```

For types in your editor, add `@types/jest` or `vitest`, and `fast-check`, as dev dependencies. bloodwork itself does not read them.

## Settings

You may not need any. bloodwork reads the Vitest or Jest config you have: which tests, setup files, aliases, timeouts, environment and mock options. Parts it cannot use, such as `globalSetup`, it names.

No such config, or want something else here? Use `bloodwork.json`. What it says goes first:

| Name | What it does |
| --- | --- |
| `tests` | Folders or files with tests. Default: all of them. |
| `setup` | Files to load before each test file. |
| `mutate` | Where to plant bugs: files, folders, or `file.ts#name`. Default: all your tests import. |
| `runtime` | What runs your tests: `"node"`, `"bun"` or `"deno"`. Default: `"node"`. |
| `workers` | How many processes to use. Default: one for each processor, 8 at most. More can be too many for a database your tests share. |
| `network` | Hosts the tests may reach. This machine is always allowed; `"*"` allows all. [Other hosts are blocked](#what-the-network-block-covers). |
| `replace` | Packages to swap for your own file: `{ "stripe": "test/stripe.ts" }`. |
| `keepLoaded` | Slow files to load once per process instead of once per test file. |
| `keepHooks` | `true` keeps `beforeAll` in place between bugs. For slow setup, such as a database. |
| `onTimeout` | A file whose function frees what a stuck test still holds. |

Use `--config other.json` for a second set. `paths` in `tsconfig.json` are followed.

### What the network block covers

It is there for accidents, such as a test that calls a real service. It covers your tests, the threads they start, and the Node, Bun and Deno programs they start.

It does not cover other programs, such as `curl`, programs you start without passing on `process.env`, or what only Bun has: `Bun.fetch`, `Bun.SQL`, `Bun.redis` and `Bun.s3`.

## Use it from code

From any language, run `bloodwork --json` or `bloodwork mutate --json` and read the report. The shapes are `TestReport` and `MutationReport` in [`src/api.blood`](src/api.blood).

From Blood, add the package and call it. [`src/api.blood`](src/api.blood) is the whole API:

```sh
blood pkg add github:cesarh1094/bloodwork@v0.8.0 --caps Fs,Process,Clock,Stdio,Scheduler
```

`--caps` lets it read files and start Node. Blood packages may do neither unless you say so.

```
if bloodwork.serve(std.os.args())? { return 0 }   // first line of your main
let report = bloodwork.mutate(bloodwork.Options { only: ["src/cart.ts"] })?
for m in report.mutants { if m.verdict is .Missed { std.sys.Stdio.eprintln("${m.file}:${m.line}") } }
```

| Call | What it gives |
| --- | --- |
| `bloodwork.serve(args)` | Lets Node ask your program for random values while tests run |
| `bloodwork.run(options)` | `TestReport`: every file, its failures and its time |
| `bloodwork.mutate(options)` | `MutationReport`: every bug and its verdict |
| `bloodwork.javascript(source)` | TypeScript turned into CommonJS, line for line |
| `bloodwork.plant.in_file(..)` | One source with all its bugs planted |
| `bloodwork.shape.cases(..)` | Random values of a shape as bytes, and `smaller` to shrink a failing one |

## How it works

1. Blood reads the TypeScript, removes the types and writes JavaScript. No line moves. It keeps the result in one file, and the next run translates only what changed.
2. For `mutate`, it plants every bug at once. Each stays off until its number is called, so code loads once and not once per bug.
3. The first run of each test file shows which tests reach which bug, and which random cases in them. Only those run again.
   A bug that would never have changed a value there needs no run at all. And one run decides every bug that acts just like the one it tries.
4. It tries one bug at a time, because one bug can hide another. A bug counts as missed only after every test that reaches it passed with that bug alone, in code that was just loaded. Code that remembers an earlier answer, like a cache, would hide the bug.
   Only one kind shares a run: bugs in code that runs once while the file loads, in a part of your code this test file never calls and another one does. If that run fails, each is tried alone.
5. A catch counts when a test fails, or takes too long, twice with the bug and passes without it in between.
6. It remembers the answers in `node_modules/.cache/bloodwork`. The next `mutate` tries only the bugs whose test files could give another answer.

Tests are JavaScript, so something has to run them: a small helper (`helper/*.cjs`) does that inside Node, Bun or Deno. It is built into the program.

Every process may use 1.5 GB of memory at first. A test file that needs more gets it: it runs again without that limit.

### Big index files

An `index.ts` often passes on names from hundreds of files. With `"sideEffects": false` in your `package.json`, a test that imports one name from it translates and loads one file, not all of them. So does `import * as shop`, when the test only uses it as `shop.price`. That line says no file does something just by loading, and bundlers follow the same rule. Without it, everything loads.

The same goes for `export *`: bloodwork reads which file has the name. Everything loads when a test uses `shop` in any other way, such as `Object.keys(shop)`.

### What it remembers

A test file keeps its answers while all of this is the same: the test, the code it uses by name, the files and environment variables it read, your settings, the lock file, bloodwork and Node. A test file that starts another program is always tried again.

It cannot see everything. A test that depends on the clock, on random values, on what is in a database, or on something a file does while loading that nobody imports by name, can keep an old answer. `--fresh` tries everything again. On CI, keep the folder with your cache step to get the same speed there.

## Limits

- Bun and Deno are new here, tested with Bun 1.3.14 and Deno 2.9.9. Node is faster. A test can fail there because they word an error differently or lack a part of Node.
- TypeScript only. No browser, no JSX, no `.js` or `.mts` test files.
- Not supported: decorators, `namespace` with values in it, and the rarer parts of fast-check, like `fc.letrec` and `fc.commands`. You get a clear message, not a wrong result.
- Snapshots work in Vitest tests only, and are compared, never written. Let Vitest write them.
- `__mocks__` folders work only with an explicit `jest.mock()`.
- From a Vitest or Jest config, not used: `projects`, `globalSetup`, presets, plugins, and aliases with a pattern harder than `^@/(.*)$`.
- For Vitest tests: `vi.mock()` must stand at the top level. `it.concurrent` tests run one by one. `jsdom` and `happy-dom` are not supported.
- A test that checks the source text of a function can differ, because nothing is reformatted.
- Tested on macOS (Apple silicon) and Linux. No Windows.
- `mutate` loads your code again for each bug it may call missed, but not packages or `keepLoaded` files. What those remember can still hide a bug.
- A failed first run in `mutate` is tried again next to the other files, not on its own.
- Blood is young and still changes. This version is built with Blood 0.0.19, set in `package.blood`.

## Work on it

To build it you need [Blood](https://github.com/anomalyco/blood).

```sh
./install.sh                  # build it, into ~/.local/bin
blood test                    # the Blood tests
cd self && bloodwork          # tests of the Node helper, run by bloodwork itself
blood run tools/embed.blood   # after a change in helper/
```

[`checks/`](checks) compares bloodwork with the real tools. Only that folder needs npm:

```sh
cd checks && npm ci
node same-expect.cjs                    # matchers, against Jest
node same-vitest.cjs ../self/vitest     # every test, against Vitest
npx vitest run --root .                 # matchers and fake timers, against Vitest
node same-bugs.cjs ../example/src/cart.ts        # planted bugs, against Stryker
node same-javascript.cjs ../example/src/cart.ts  # JavaScript, against TypeScript
./same-after-changes.sh                 # an edit is never missed between two runs
node same-as-fresh.cjs                  # a remembered answer is the one it would find now
./same-in-runtime.sh bun                # its own tests, in Bun or Deno
```

GitHub runs all of this on every pull request, on macOS and Linux.

To release, change the version in `package.blood`, `src/main.blood`, `npm/package.json` and above, and push a tag like `v0.8.0`. GitHub builds and tries the package, and uploads it to npm. Nobody can install it until a maintainer approves it there. Approve only a release you started.

## Credit

The bugs follow [Stryker](https://github.com/stryker-mutator/stryker-js) and [weapon-regex](https://github.com/stryker-mutator/weapon-regex), the tests follow [Jest](https://github.com/jestjs/jest) and [Vitest](https://github.com/vitest-dev/vitest), and the properties follow [fast-check](https://github.com/dubzzz/fast-check). See [NOTICE](NOTICE).

## License

[MIT](LICENSE)
