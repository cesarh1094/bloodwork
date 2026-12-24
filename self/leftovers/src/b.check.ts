import { names } from './b';

it('lists the names', () => {
  expect(names({ one: 1 })).toEqual(['one']);
});
