import { appendFileSync, readFileSync } from 'node:fs';
import { word } from './word';

const RUNS = 'node_modules/runs.txt';

it('is slow the second time', async () => {
  word();
  appendFileSync(RUNS, '.');
  if (readFileSync(RUNS, 'utf8').length === 2) {
    await new Promise((done) => setTimeout(done, 5000));
  }
}, 60_000);
