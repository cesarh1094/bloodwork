const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join, relative, resolve } = require('node:path');

const [folder, ...options] = process.argv.slice(2);
const root = resolve(folder);
const bloodwork = resolve(__dirname, '../build/bloodwork');
const vitest = join(__dirname, 'node_modules/vitest/vitest.mjs');
const environment = { ...process.env, NO_COLOR: '1', CI: '' };

// A config file imports these from its own project.
for (const name of ['vitest', 'vite']) {
  const link = join(root, 'node_modules', name);
  if (!existsSync(link)) {
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(__dirname, 'node_modules', name), link);
  }
}

/** Runs a folder's tests with Vitest and with bloodwork. Every file must have the same counts and the same failing tests. */
function run(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 1 << 30
  });
}

const report = JSON.parse(run(bloodwork, ['--json', ...options]).stdout);
const files = report.files.map(({ path }) => path);
const ours = new Map(
  report.files.map(({ path, passed, skipped, failures }) => [
    path,
    { passed, skipped, failures: failures.map(({ name }) => name).sort() }
  ])
);

const temporary = mkdtempSync(join(tmpdir(), 'same-vitest-'));
const output = join(temporary, 'report.json');
const { stderr } = run(process.execPath, [
  vitest,
  'run',
  '--allowOnly',
  '--reporter=json',
  `--outputFile=${output}`,
  ...files
]);
const theirs = new Map();
try {
  const { testResults } = JSON.parse(readFileSync(output, 'utf8'));
  for (const { name, status: loaded, assertionResults } of testResults) {
    const having = (...statuses) =>
      assertionResults.filter(({ status }) => statuses.includes(status));
    theirs.set(relative(root, name), {
      passed: having('passed').length,
      skipped: having('skipped', 'pending', 'todo', 'disabled').length,
      failures:
        loaded === 'failed' && assertionResults.length === 0
          ? ['loading the file']
          : having('failed')
              .map(({ fullName }) => fullName)
              .sort()
    });
  }
} catch (error) {
  console.error(stderr);
  throw error;
} finally {
  rmSync(temporary, { recursive: true });
}

let tests = 0;
let wrong = 0;
for (const path of files) {
  const [expected, received] = [theirs, ours].map((all) =>
    JSON.stringify(all.get(path))
  );
  const { passed, skipped, failures } = ours.get(path);
  tests += passed + skipped + failures.length;
  if (expected !== received) {
    wrong += 1;
    console.log(`${path}\n  Vitest     ${expected}\n  bloodwork  ${received}`);
  }
}
console.log(
  `${files.length} files, ${tests} tests, ${wrong} files not the same as Vitest`
);
process.exitCode = files.length === 0 || wrong ? 1 : 0;
