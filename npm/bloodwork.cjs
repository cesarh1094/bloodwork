#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

const machine = `${process.platform}-${process.arch}`;
const program = join(__dirname, 'programs', machine);

if (!existsSync(program)) {
  console.error(
    `bloodwork has no program for ${machine} yet, only for Apple silicon Macs and for Linux`
  );
  process.exit(2);
}
const { status, error } = spawnSync(program, process.argv.slice(2), {
  stdio: 'inherit'
});
if (error) {
  console.error(`bloodwork could not start: ${error.message}`);
}
process.exit(status ?? 2);
