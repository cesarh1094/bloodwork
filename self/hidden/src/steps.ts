import { BAD, GOOD } from './names';

/** With the bug "always good" in one step, nobody can see what went wrong before it. */
export function steps(value: string): string {
  const one = value === GOOD ? GOOD : BAD;
  const two = one === GOOD ? GOOD : BAD;
  const three = two === GOOD ? GOOD : BAD;
  const four = three === GOOD ? GOOD : BAD;
  const five = four === GOOD ? GOOD : BAD;
  const six = five === GOOD ? GOOD : BAD;
  const seven = six === GOOD ? GOOD : BAD;
  return seven === GOOD ? GOOD : BAD;
}
