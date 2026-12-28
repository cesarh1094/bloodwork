# How fast is bloodwork?

bloodwork next to other tools, doing the same work on the same machine. Every tool had to pass the same tests, or its row says how many failed.

<!-- machine -->
Measured on 2026-12-28 on GitHub's Macs (Apple M1 (Virtual), 3 processors), Node 26.13.0. Raw numbers: [run 1](https://github.com/cesarh1094/bloodwork/actions/runs/52206583168). bloodwork 0.7.1, Rstest 1.0.0, Vitest 5.2.0-beta.3, Jest 30.5.2.
<!-- end -->

"First run" starts with nothing saved from before. Each number is the middle one of 5 runs, planted bugs 1 run. **Bold** is the best in its row.

## Rstest's benchmark

[Rstest](https://rstest.rs) is a new, fast test runner. Its makers publish [a benchmark](https://github.com/rstackjs/rstest-benchmarks), and [their results](https://rstest.rs/blog/announcing-1-0). These are their projects, their settings and their stopwatch, with bloodwork added as one more tool ([the change](rstest.patch)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="speed-dark.svg">
  <img alt="Seconds for a first run of six projects, for bloodwork, Rstest, Vitest and Jest. The table below has the same numbers." src="speed-light.svg">
</picture>

Shorter is faster. Compare bars inside one project only.

In "Big index files", one `index.ts` passes on 3,200 files. bloodwork and Rstest load only the ones a test asks for.

**First run**

<!-- cold -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.31** | 4.25 | 20.6 | 10.5 | 33.9 | 6.81 |
| Many modules | **0.75** | 1.62 | 2.84 | 5.44 | 6.38 | 4.68 |
| Big index files | **0.35** | 0.79 | 1.27 | 15.5 | 10.3 | 11.5 |
| Backend | **0.54** | 0.91 | 1.47 | 1.21 | 2.69 | 1.31 |
| Small project | **0.16** | 0.31 | 0.42 | 0.44 | 0.48 | 0.38 |
| Tiny project | **0.28** | 0.42 | 0.39 | 0.63 | 0.60 | 0.66 |
<!-- end -->

<details>
<summary>Second run, memory, and with nothing kept apart</summary>

**Second run**

<!-- warm -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.19** | 4.45 | 20.6 | 9.29 | 33.9 | 6.01 |
| Many modules | **0.63** | 1.54 | 2.69 | 2.99 | 5.45 | 2.23 |
| Big index files | **0.39** | 0.63 | 1.40 | 7.72 | 8.38 | 7.16 |
| Backend | **0.38** | 0.94 | 1.57 | 1.29 | 1.83 | 1.08 |
| Small project | **0.15** | 0.30 | 0.36 | 0.36 | 0.45 | 0.24 |
| Tiny project | **0.20** | 0.38 | 0.32 | 0.49 | 0.51 | 0.36 |
<!-- end -->

**Most memory in use, first run**

<!-- memory -->
| MB | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | 241 | 425 | **198** | 497 | 216 | 460 |
| Many modules | 292 | 430 | **237** | 636 | 427 | 563 |
| Big index files | 141 | 157 | **130** | 1099 | 746 | 1093 |
| Backend | **149** | 308 | 153 | 318 | 183 | 369 |
| Small project | **71** | 132 | 114 | 158 | 136 | 135 |
| Tiny project | **51** | 126 | 108 | 149 | 131 | 119 |
<!-- end -->

**With nothing kept apart, first run**

Vitest and Rstest can let test files share everything. That is their fastest setting, but one file can then break another. bloodwork has no such setting: it always keeps files apart.

<!-- shared -->
| Seconds | bloodwork | Rstest, nothing kept apart | Vitest, nothing kept apart |
| --- | ---: | ---: | ---: |
| Many files | **1.31** | 3.15 | 2.31 |
| Many modules | **0.75** | 0.93 | 1.33 |
| Big index files | **0.35** | 0.68 | 4.75 |
| Backend | **0.54** | 0.66 | 0.78 |
| Small project | **0.16** | 0.27 | 0.31 |
| Tiny project | **0.28** | 0.45 | 0.42 |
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
| bloodwork | 6.57 s | 5.22 s | 6.6 s | 5151 |
| Vitest | 33.9 s | 32.2 s | 89.8 s | 5151 |
| Vitest, nothing kept apart | 7.90 s | 6.99 s | 8.0 s | 5147, 4 fail |
| Rstest | 24.6 s | 25.0 s | 55.6 s | 5151 |
| Rstest, nothing kept apart | 7.55 s | 7.59 s | 8.7 s | 5150, 1 fail |
<!-- end -->

Nine more test files are left out: seven that one of the tools cannot run, and two that time a real wait and can fail in any tool. [`own.mjs`](own.mjs) names each one, with the reason.

## Random input

96 tests that each try 100,000 random values. Vitest and Rstest use fast-check for this, bloodwork has its own. Both use every processor. bloodwork also does less work in total, as the processor time shows.

<!-- random -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 4.19 s | 4.19 s | 16.1 s | 96 |
| Vitest | 8.72 s | 8.70 s | 27.0 s | 96 |
| Vitest, nothing kept apart | 7.80 s | 7.68 s | 22.4 s | 96 |
| Rstest | 8.61 s | 8.50 s | 25.9 s | 96 |
| Rstest, nothing kept apart | 7.75 s | 7.87 s | 22.3 s | 96 |
<!-- end -->

## Planted bugs

`bloodwork mutate` next to [Stryker](https://stryker-mutator.io), on the source of es-toolkit without its `compat` folder. Stryker 10 also plants a few newer kinds of bugs that bloodwork does not have yet.

<!-- bugs -->
|  | Time | Bugs | Caught |
| --- | ---: | ---: | ---: |
| bloodwork | 83 s | 3264 | 2751 |
| Stryker with Vitest | 9 min 57 s | 3462 | 2913 |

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
