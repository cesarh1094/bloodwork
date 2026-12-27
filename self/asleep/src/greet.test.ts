import { shop } from './shop';

test('greets, and looks at nothing else', () => {
  expect(shop.greet('Ann')).toBe('Ann, welcome');
});
