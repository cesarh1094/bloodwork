import { mkdirSync, rmdirSync } from 'node:fs';

/** Works only while no other test file does the same. */
export async function alone() {
  mkdirSync('taken');
  await new Promise((done) => setTimeout(done, 1000));
  rmdirSync('taken');
  return 'done';
}
