# How fast is bloodwork?

bloodwork next to other tools, doing the same work on the same machine. Every tool had to pass the same tests, or its row says how many failed.

<!-- machine -->
Measured on 2026-12-27 on GitHub's Macs (Apple M1 (Virtual), 3 processors), Node 26.13.0. Raw numbers: [run 1](https://github.com/cesarh1094/bloodwork/actions/runs/52052944824). bloodwork 0.6.0, Rstest 1.0.0, Vitest 5.2.0-beta.3, Jest 30.5.2.
<!-- end -->

"First run" starts with nothing saved from before. Each number is the middle one of 5 runs, planted bugs 1 run. **Bold** is the best in its row.

## Rstest's benchmark

[Rstest](https://rstest.rs) is a new, fast test runner. Its makers publish [a benchmark](https://github.com/rstackjs/rstest-benchmarks), and [their results](https://rstest.rs/blog/announcing-1-0). These are their projects, their settings and their stopwatch, with bloodwork added as one more tool ([the change](rstest.patch)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="speed-dark.svg">
  <img alt="Seconds for a first run of six projects, for bloodwork, Rstest, Vitest and Jest. The table below has the same numbers." src="speed-light.svg">
</picture>

Shorter is faster. Compare bars inside one project only.

Rstest wins one of the six, by 0.03 seconds: big index files. There, one `index.ts` passes on 3,200 files. Both tools load only the ones a test asks for.

**First run**

<!-- cold -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.25** | 4.44 | 20.0 | 9.38 | 31.6 | 6.23 |
| Many modules | **0.93** | 2.17 | 3.54 | 6.49 | 7.36 | 5.41 |
| Big index files | 0.40 | **0.37** | 0.82 | 7.83 | 6.00 | 6.35 |
| Backend | **0.38** | 0.88 | 1.53 | 1.24 | 2.05 | 1.17 |
| Small project | **0.17** | 0.36 | 0.45 | 0.51 | 0.56 | 0.47 |
| Tiny project | **0.18** | 0.36 | 0.31 | 0.54 | 0.39 | 0.48 |
<!-- end -->

<details>
<summary>Second run, memory, and with nothing kept apart</summary>

**Second run**

<!-- warm -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.24** | 4.00 | 20.2 | 9.49 | 33.4 | 5.02 |
| Many modules | **0.88** | 2.11 | 3.26 | 3.80 | 6.82 | 3.02 |
| Big index files | **0.37** | 0.39 | 0.80 | 3.71 | 4.68 | 3.99 |
| Backend | **0.34** | 0.83 | 1.35 | 1.11 | 1.68 | 1.01 |
| Small project | **0.18** | 0.37 | 0.46 | 0.48 | 0.53 | 0.29 |
| Tiny project | **0.15** | 0.32 | 0.29 | 0.39 | 0.32 | 0.24 |
<!-- end -->

**Most memory in use, first run**

<!-- memory -->
| MB | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | 240 | 425 | **199** | 511 | 216 | 453 |
| Many modules | 285 | 447 | **232** | 615 | 435 | 574 |
| Big index files | 290 | 157 | **132** | 1089 | 748 | 1100 |
| Backend | **148** | 298 | 152 | 323 | 181 | 379 |
| Small project | **84** | 133 | 117 | 156 | 141 | 128 |
| Tiny project | **53** | 125 | 116 | 146 | 127 | 118 |
<!-- end -->

**With nothing kept apart, first run**

Vitest and Rstest can let test files share everything. That is their fastest setting, but one file can then break another. bloodwork has no such setting: it always keeps files apart.

<!-- shared -->
| Seconds | bloodwork | Rstest, nothing kept apart | Vitest, nothing kept apart |
| --- | ---: | ---: | ---: |
| Many files | **1.25** | 2.94 | 2.01 |
| Many modules | **0.93** | 1.15 | 2.03 |
| Big index files | 0.40 | **0.32** | 2.47 |
| Backend | **0.38** | 0.61 | 0.77 |
| Small project | **0.17** | 0.31 | 0.36 |
| Tiny project | **0.18** | 0.29 | 0.30 |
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
| bloodwork | 6.99 s | 5.27 s | 8.2 s | 5151 |
| Vitest | 40.6 s | 39.1 s | 111.4 s | 5151 |
| Vitest, nothing kept apart | 8.70 s | 7.54 s | 9.4 s | 5150, 1 fail |
| Rstest | 27.6 s | 27.9 s | 66.6 s | 5151 |
| Rstest, nothing kept apart | 8.16 s | 8.25 s | 10.7 s | 5148, 3 fail |
<!-- end -->

Nine more test files are left out: seven that one of the tools cannot run, and two that time a real wait and can fail in any tool. [`own.mjs`](own.mjs) names each one, with the reason.

## Random input

96 tests that each try 100,000 random values. Vitest and Rstest use fast-check for this, bloodwork has its own. Both use every processor. bloodwork also does less work in total, as the processor time shows.

<!-- random -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 2.70 s | 2.70 s | 10.3 s | 96 |
| Vitest | 5.66 s | 5.60 s | 17.5 s | 96 |
| Vitest, nothing kept apart | 4.92 s | 4.93 s | 14.2 s | 96 |
| Rstest | 5.44 s | 5.42 s | 16.7 s | 96 |
| Rstest, nothing kept apart | 4.91 s | 4.94 s | 14.3 s | 96 |
<!-- end -->

## Planted bugs

`bloodwork mutate` next to [Stryker](https://stryker-mutator.io), on the source of es-toolkit without its `compat` folder. Stryker 10 also plants a few newer kinds of bugs that bloodwork does not have yet.

<!-- bugs -->
|  | Time | Bugs | Caught |
| --- | ---: | ---: | ---: |
| bloodwork | 89 s | 3264 | 2751 |
| Stryker with Vitest | 10 min 55 s | 3462 | 2913 |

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
