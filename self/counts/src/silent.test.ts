import { double } from './silent';

it('stops Node after it passed', () => {
  expect(double(2)).toBe(4);
  setImmediate(() => process.abort());
});
