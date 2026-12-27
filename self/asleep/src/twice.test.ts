import { twice } from './shop';

test('never comes near the shop', () => {
  expect(twice(3)).toBe(6);
});
