# How fast is bloodwork?

bloodwork next to other tools, doing the same work on the same machine. Every tool had to pass the same tests, or its row says how many failed.

<!-- machine -->
Measured on 2026-12-27 on GitHub's Macs (Apple M1 (Virtual), 3 processors), Node 26.13.0. Raw numbers: [run 1](https://github.com/cesarh1094/bloodwork/actions/runs/52188784003). bloodwork 0.7.0, Rstest 1.0.0, Vitest 5.2.0-beta.3, Jest 30.5.2.
<!-- end -->

"First run" starts with nothing saved from before. Each number is the middle one of 5 runs, planted bugs 1 run. **Bold** is the best in its row.

## Rstest's benchmark

[Rstest](https://rstest.rs) is a new, fast test runner. Its makers publish [a benchmark](https://github.com/rstackjs/rstest-benchmarks), and [their results](https://rstest.rs/blog/announcing-1-0). These are their projects, their settings and their stopwatch, with bloodwork added as one more tool ([the change](rstest.patch)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="speed-dark.svg">
  <img alt="Seconds for a first run of six projects, for bloodwork, Rstest, Vitest and Jest. The table below has the same numbers." src="speed-light.svg">
</picture>

Shorter is faster. Compare bars inside one project only.

Rstest wins one of the six, by 0.1 seconds: big index files. There, one `index.ts` passes on 3,200 files. Both tools load only the ones a test asks for.

**First run**

<!-- cold -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.02** | 3.64 | 16.9 | 8.27 | 25.3 | 5.18 |
| Many modules | **0.80** | 1.66 | 2.87 | 5.41 | 7.57 | 4.76 |
| Big index files | 0.54 | **0.44** | 1.03 | 9.35 | 7.35 | 7.38 |
| Backend | **0.47** | 0.97 | 1.63 | 1.34 | 2.04 | 1.22 |
| Small project | **0.18** | 0.41 | 0.44 | 0.54 | 0.66 | 0.54 |
| Tiny project | **0.18** | 0.37 | 0.33 | 0.56 | 0.38 | 0.48 |
<!-- end -->

<details>
<summary>Second run, memory, and with nothing kept apart</summary>

**Second run**

<!-- warm -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.01** | 4.06 | 18.2 | 7.88 | 29.1 | 4.95 |
| Many modules | **0.75** | 2.24 | 3.59 | 4.20 | 7.98 | 3.11 |
| Big index files | **0.52** | 0.54 | 1.01 | 5.93 | 6.20 | 4.44 |
| Backend | **0.45** | 1.15 | 1.69 | 1.36 | 2.23 | 1.27 |
| Small project | **0.18** | 0.41 | 0.52 | 0.57 | 0.60 | 0.28 |
| Tiny project | **0.17** | 0.35 | 0.30 | 0.43 | 0.36 | 0.26 |
<!-- end -->

**Most memory in use, first run**

<!-- memory -->
| MB | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | 242 | 422 | **201** | 521 | 213 | 455 |
| Many modules | 289 | 437 | **231** | 625 | 431 | 561 |
| Big index files | 287 | 158 | **133** | 1027 | 738 | 1098 |
| Backend | **150** | 312 | 153 | 323 | 183 | 378 |
| Small project | **93** | 127 | 118 | 158 | 142 | 134 |
| Tiny project | **60** | 122 | 106 | 154 | 131 | 118 |
<!-- end -->

**With nothing kept apart, first run**

Vitest and Rstest can let test files share everything. That is their fastest setting, but one file can then break another. bloodwork has no such setting: it always keeps files apart.

<!-- shared -->
| Seconds | bloodwork | Rstest, nothing kept apart | Vitest, nothing kept apart |
| --- | ---: | ---: | ---: |
| Many files | **1.02** | 2.81 | 1.56 |
| Many modules | **0.80** | 0.99 | 1.74 |
| Big index files | 0.54 | **0.39** | 3.08 |
| Backend | **0.47** | 0.66 | 0.74 |
| Small project | **0.18** | 0.35 | 0.39 |
| Tiny project | **0.18** | 0.31 | 0.36 |
<!-- end -->

</details>

Two of their eight projects are missing: they test React pages, which bloodwork cannot do.

## A real library

<!-- own -->
This and the next two ran on GitHub's Linux machines (4 processors), with Vitest 5.1.2, fast-check 5.0.1 and Stryker 10.2.0.
<!-- end -->

All tests of [es-toolkit](https://github.com/toss/es-toolkit) 1.54.0, in 702 files. Two of the files only wait for the clock, for 5 seconds. No tool can be faster than that, so look at the processor time too: how long all processors together were busy.

<!-- library -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 7.15 s | 5.31 s | 9.1 s | 5151 |
| Vitest | 47.0 s | 45.0 s | 131.9 s | 5151 |
| Vitest, nothing kept apart | 9.60 s | 7.95 s | 10.7 s | 5141, 10 fail |
| Rstest | 29.4 s | 29.6 s | 75.0 s | 5151 |
| Rstest, nothing kept apart | 8.62 s | 8.68 s | 11.9 s | 5146, 5 fail |
<!-- end -->

Nine more test files are left out: seven that one of the tools cannot run, and two that time a real wait and can fail in any tool. [`own.mjs`](own.mjs) names each one, with the reason.

## Random input

96 tests that each try 100,000 random values. Vitest and Rstest use fast-check for this, bloodwork has its own. Both use every processor. bloodwork also does less work in total, as the processor time shows.

<!-- random -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 3.23 s | 3.23 s | 12.3 s | 96 |
| Vitest | 6.89 s | 6.82 s | 20.9 s | 96 |
| Vitest, nothing kept apart | 6.18 s | 6.00 s | 17.3 s | 96 |
| Rstest | 6.65 s | 6.64 s | 20.2 s | 96 |
| Rstest, nothing kept apart | 6.09 s | 6.13 s | 17.1 s | 96 |
<!-- end -->

## Planted bugs

`bloodwork mutate` next to [Stryker](https://stryker-mutator.io), on the source of es-toolkit without its `compat` folder. Stryker 10 also plants a few newer kinds of bugs that bloodwork does not have yet.

<!-- bugs -->
|  | Time | Bugs | Caught |
| --- | ---: | ---: | ---: |
| bloodwork | 82 s | 3264 | 2751 |
| Stryker with Vitest | 12 min 59 s | 3462 | 2913 |

Both tried 3,232 of the same bugs, and gave the same answer for 3,232 of them.
<!-- end -->

## What to doubt

- We made bloodwork, and we chose the last three comparisons. Rstest's makers chose the first.
- "Kept apart" is not the same everywhere. Rstest and Vitest start a new process for each file. With `vmForks` they reuse processes, and environment variables can leak from file to file. bloodwork reuses processes too, and installed packages stay loaded. When a test fails because of that, it runs again in a new process.
- bloodwork does less. No browser, no JSX, no coverage report: see its [limits](../README.md#limits).
- GitHub's machines are shared, so times swing from run to run. Rstest's own first runs come out within a quarter of what its makers published, except with big index files: a faster machine made every tool there faster. GitHub deletes the raw files after 90 days.

## Run it yourself

You need Node 26. The first one also needs a Mac and pnpm. The third line picks the bloodwork to time, here the newest on npm.

```sh
cd benchmarks
npm ci
npm pack bloodwork && mv bloodwork-*.tgz bloodwork.tgz
./rstest.sh many-files     # or module-graph, barrel, backend, startup, minimal-node
node own.mjs library       # or random, or bugs
```

[The workflow](../.github/workflows/benchmarks.yml) does all of it on GitHub. Put its files in one folder, and `node report.mjs <folder> <link to the run>` writes the numbers on this page.
