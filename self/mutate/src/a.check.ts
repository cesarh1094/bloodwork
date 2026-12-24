import { isLarge, next } from './shop';

it('reaches code that the good file does not', () => {
  expect(isLarge(next(5000))).toBe(true);
});

it('fails', () => {
  expect(1).toBe(2);
});
