import { enter } from './door';

let entered = false;

beforeAll(() => undefined);
afterAll(() => entered || new Promise((done) => setTimeout(done, 5500)));

it('lets you in', async () => {
  entered = false;
  expect(await enter(true)).toBe(2);
  entered = true;
}, 60_000);
