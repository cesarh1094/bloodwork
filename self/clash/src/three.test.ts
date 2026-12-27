import { alone } from './alone';

it('needs the folder for itself', async () => {
  expect(await alone()).toBe('done');
});
