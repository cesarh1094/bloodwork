import { total } from 'a-shop';

it('adds the prices', () => {
  expect(total(2, 3)).toBe(5);
});
