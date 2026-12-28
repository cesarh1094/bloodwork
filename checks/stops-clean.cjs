/** However a run is stopped, it leaves no process and no copied files: stops-clean.cjs [bun or deno] */
const { spawn } = require('node:child_process');
const { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const runtime = process.argv[2] ?? 'node';
const project = join(__dirname, '../self/stopped');
const cache = join(project, 'node_modules/.cache/bloodwork');
const here = mkdtempSync(join(tmpdir(), 'stops-'));

const until = async (what, isSo) => {
  for (let left = 300; !isSo(); left -= 1) {
    if (!left) {
      throw new Error(`Waited too long for ${what}`);
    }
    await new Promise((done) => setTimeout(done, 50));
  }
};
const isRunning = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const copies = () => (existsSync(cache) ? readdirSync(cache).filter((name) => name.startsWith('planted-')) : []);

async function stop(signal, words) {
  const file = join(here, `${signal}-${words.length}`);
  const run = spawn('bloodwork', [...words, '--runtime', runtime], {
    cwd: project,
    env: { ...process.env, PIDS: file },
    stdio: 'ignore'
  });
  const ended = new Promise((done) => run.once('exit', done));
  let pids = [];
  try {
    await until('the test to start', () => existsSync(file) && readFileSync(file, 'utf8').endsWith(' '));
    pids = readFileSync(file, 'utf8').trim().split(' ').map(Number);
    if (words.includes('mutate') && !copies().length) {
      throw new Error('This run made no copies, so it shows nothing');
    }
    run.kill(signal);
    await ended;
    await until('its processes to end', () => !pids.some(isRunning));
    await until('its copies to go', () => !copies().length);
    console.log(`ok ${signal} ${words.join(' ')}`);
  } finally {
    pids.filter(isRunning).forEach((pid) => process.kill(pid, 'SIGKILL'));
  }
}

(async () => {
  try {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL']) {
      await stop(signal, []);
      await stop(signal, ['mutate']);
    }
  } finally {
    rmSync(here, { recursive: true });
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
