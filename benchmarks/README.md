# How fast is bloodwork?

bloodwork next to other tools, doing the same work on the same machine. Every tool had to pass the same tests, or its row says how many failed.

<!-- machine -->
Measured on 2026-12-26 on GitHub's Macs (Apple M1 (Virtual), 3 processors), Node 26.13.0. Raw numbers: [run 1](https://github.com/cesarh1094/bloodwork/actions/runs/52016161429), [run 2](https://github.com/cesarh1094/bloodwork/actions/runs/52012428652). bloodwork 0.5.1, Rstest 1.0.0, Vitest 5.2.0-beta.3, Jest 30.5.2.
<!-- end -->

"First run" starts with nothing saved from before. Each number is the middle one of 5 runs, planted bugs 1 run. **Bold** is the best in its row.

## Rstest's benchmark

[Rstest](https://rstest.rs) is a new, fast test runner. Its makers publish [a benchmark](https://github.com/rstackjs/rstest-benchmarks), and [their results](https://rstest.rs/blog/announcing-1-0). These are their projects, their settings and their stopwatch, with bloodwork added as one more tool ([the change](rstest.patch)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="speed-dark.svg">
  <img alt="Seconds for a first run of six projects, for bloodwork, Rstest, Vitest and Jest. The table below has the same numbers." src="speed-light.svg">
</picture>

Shorter is faster. Compare bars inside one project only.

Rstest wins one of the six: big index files. There, one `index.ts` passes on 3,200 files. Rstest loads only the ones a test asks for, bloodwork loads them all.

**First run**

<!-- cold -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.18** | 4.24 | 20.3 | 9.75 | 32.2 | 6.38 |
| Many modules | **0.84** | 1.79 | 3.50 | 5.42 | 7.09 | 4.06 |
| Big index files | 2.15 | **0.59** | 1.61 | 16.1 | 10.6 | 13.2 |
| Backend | **0.43** | 0.87 | 1.37 | 1.10 | 2.35 | 1.04 |
| Small project | **0.21** | 0.36 | 0.46 | 0.61 | 0.59 | 0.54 |
| Tiny project | **0.19** | 0.38 | 0.31 | 0.54 | 0.42 | 0.48 |
<!-- end -->

<details>
<summary>Second run, memory, and with nothing kept apart</summary>

**Second run**

<!-- warm -->
| Seconds | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | **1.04** | 4.12 | 17.8 | 8.39 | 27.1 | 5.09 |
| Many modules | **0.80** | 2.07 | 3.29 | 3.58 | 6.57 | 2.72 |
| Big index files | 1.37 | **0.46** | 1.25 | 7.41 | 8.75 | 5.53 |
| Backend | **0.38** | 0.85 | 1.46 | 1.20 | 2.12 | 1.46 |
| Small project | **0.20** | 0.41 | 0.49 | 0.50 | 0.61 | 0.34 |
| Tiny project | **0.17** | 0.39 | 0.31 | 0.50 | 0.37 | 0.25 |
<!-- end -->

**Most memory in use, first run**

<!-- memory -->
| MB | bloodwork | Rstest vmForks | Rstest | Vitest vmForks | Vitest | Jest + SWC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Many files | 237 | 424 | **198** | 496 | 217 | 462 |
| Many modules | 288 | 453 | **234** | 674 | 429 | 576 |
| Big index files | 495 | 159 | **131** | 1113 | 737 | 1088 |
| Backend | **151** | 310 | 152 | 328 | 182 | 376 |
| Small project | **69** | 136 | 111 | 163 | 135 | 128 |
| Tiny project | **59** | 126 | 103 | 149 | 134 | 117 |
<!-- end -->

**With nothing kept apart, first run**

Vitest and Rstest can let test files share everything. That is their fastest setting, but one file can then break another. bloodwork has no such setting: it always keeps files apart.

<!-- shared -->
| Seconds | bloodwork | Rstest, nothing kept apart | Vitest, nothing kept apart |
| --- | ---: | ---: | ---: |
| Many files | **1.18** | 3.03 | 2.14 |
| Many modules | **0.84** | 1.03 | 1.62 |
| Big index files | 2.15 | **0.68** | 5.01 |
| Backend | **0.43** | 0.59 | 0.61 |
| Small project | **0.21** | 0.33 | 0.36 |
| Tiny project | **0.19** | 0.33 | 0.34 |
<!-- end -->

</details>

Two of their eight projects are missing: they test React pages, which bloodwork cannot do.

## A real library

<!-- own -->
This and the next two ran on GitHub's Linux machines (4 processors), with Vitest 5.1.2, fast-check 5.0.1 and Stryker 10.2.0.
<!-- end -->

All tests of [es-toolkit](https://github.com/toss/es-toolkit) 1.54.0, in 704 files. Two of the files only wait for the clock, for 5 seconds. No tool can be faster than that, so look at the processor time too: how long all processors together were busy.

<!-- library -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 9.75 s | 9.79 s | 7.7 s | 5169 |
| Vitest | 41.0 s | 39.4 s | 112.7 s | 5169 |
| Vitest, nothing kept apart | 8.89 s | 7.68 s | 9.5 s | 5157, 12 fail |
| Rstest | 28.1 s | 28.6 s | 68.0 s | 5169 |
| Rstest, nothing kept apart | 8.34 s | 8.39 s | 10.6 s | 5166, 3 fail |
<!-- end -->

Nine more test files are left out: seven that one of the tools cannot run, and two that time a real wait and can fail in any tool. [`own.mjs`](own.mjs) names each one, with the reason.

## Random input

96 tests that each try 100,000 random values. Vitest and Rstest use fast-check for this, bloodwork has its own. It is slower here: on a machine with 4 processors, bloodwork uses only 2 of them. It does less work in total, as the processor time shows.

<!-- random -->
|  | First run | Second run | Processor time | Passed |
| --- | ---: | ---: | ---: | ---: |
| bloodwork | 11.0 s | 11.1 s | 23.3 s | 96 |
| Vitest | 8.79 s | 8.73 s | 26.8 s | 96 |
| Vitest, nothing kept apart | 8.00 s | 7.92 s | 22.6 s | 96 |
| Rstest | 8.53 s | 8.52 s | 26.1 s | 96 |
| Rstest, nothing kept apart | 7.92 s | 8.05 s | 22.7 s | 96 |
<!-- end -->

## Planted bugs

`bloodwork mutate` next to [Stryker](https://stryker-mutator.io), on the source of es-toolkit without its `compat` folder. Stryker 10 also plants a few newer kinds of bugs that bloodwork does not have yet.

<!-- bugs -->
|  | Time | Bugs | Caught |
| --- | ---: | ---: | ---: |
| bloodwork | 2 min 55 s | 3264 | 2801 |
| Stryker with Vitest | 9 min 45 s | 3462 | 2966 |

Both tried 3,232 of the same bugs, and gave the same answer for 3,232 of them.
<!-- end -->

## What to doubt

- We made bloodwork, and we chose the last three comparisons. Rstest's makers chose the first.
- "Kept apart" is not the same everywhere. Rstest and Vitest start a new process for each file. With `vmForks` they reuse processes, and environment variables can leak from file to file. bloodwork reuses processes too, and installed packages stay loaded. When a test fails because of that, it runs again in a new process.
- bloodwork does less. No browser, no JSX, no coverage report: see its [limits](../README.md#limits).
- GitHub's machines are shared, so times swing from run to run. Rstest's own numbers come out within a quarter of what its makers published. GitHub deletes the raw files after 90 days.

## Run it yourself

You need Node 26. The first one also needs a Mac and pnpm.

```sh
cd benchmarks && npm ci
./rstest.sh many-files     # or module-graph, barrel, backend, startup, minimal-node
node own.mjs library       # or random, or bugs
```

[The workflow](../.github/workflows/benchmarks.yml) does all of it on GitHub. Put its files in one folder, and `node report.mjs <folder> <link to the run>` writes the numbers on this page.
