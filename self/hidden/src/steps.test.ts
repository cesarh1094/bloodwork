import { GOOD } from './names';
import { steps } from './steps';

it('is slow, and good after every step', async () => {
  await new Promise((done) => setTimeout(done, 25));
  expect(steps(GOOD)).toBe(GOOD);
});
