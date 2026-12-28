import { price } from '../../../../../../price';

it('adds one', () => {
  expect(price(1)).toBe(2);
});

it('knows what the config puts in the environment', () => {
  expect(process.env.PASSWORD).toBe(['made', 'up', 'password'].join('-'));
});
