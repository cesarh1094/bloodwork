#!/usr/bin/env node
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { signals } = require('node:os').constants;
const { join } = require('node:path');

const machine = `${process.platform}-${process.arch}`;
const program = join(__dirname, 'programs', machine);

if (!existsSync(program)) {
  console.error(
    `bloodwork has no program for ${machine} yet, only for Apple silicon Macs and for Linux`
  );
  process.exit(2);
}
const child = spawn(program, process.argv.slice(2), { stdio: 'inherit' });
for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('error', (error) => {
  console.error(`bloodwork could not start: ${error.message}`);
  process.exit(2);
});
child.on('exit', (status, signal) => process.exit(status ?? 128 + signals[signal]));
