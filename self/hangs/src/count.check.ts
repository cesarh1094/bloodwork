import { visits } from './count';

it('visits every place once', () => {
  expect(visits(3)).toBe(3);
});
