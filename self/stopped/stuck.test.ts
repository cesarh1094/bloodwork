import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { price } from './price';

/** Ends only from outside, and so does the program it starts. `checks/stops-clean.cjs` runs it. */
it('never ends', () => {
  const program = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  writeFileSync(process.env.PIDS as string, `${process.pid} ${program.pid} `);
  while (price(1) > 0) {
    // Busy, so it does not notice that bloodwork is gone.
  }
});
