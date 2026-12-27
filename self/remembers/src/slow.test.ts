import { size } from './slow';

it('knows small from big, slowly', async () => {
  await new Promise((done) => setTimeout(done, 50));
  expect([size(2), size(3), size(4)]).toEqual(['small', 'small', 'big']);
});
