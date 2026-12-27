import { box, clean, coin, grade, has, isBig, isMore, readsOf, shy, turnsOf } from './looks';

it('reads a getter as often as the code does', () => {
  const before = readsOf();
  isBig(box);
  isBig(box);
  expect(readsOf() - before).toBe(2);
});

it('turns an object into a number as often as the code does', () => {
  const before = turnsOf();
  expect(isMore(coin, 4)).toBe(true);
  expect(turnsOf() - before).toBe(1);
});

it('calls a method of the project as often as the code does', () => {
  expect(has(shy, 'a')).toBe(true);
  expect(shy.asked).toBe(1);
  expect(has('abc', 'c')).toBe(true);
  expect(has(['b'], 'c')).toBe(false);
});

it('gives grades', () => {
  expect(grade(95, 1)).toBe('top');
  expect(grade(60)).toBe('pass');
  expect(grade(40)).toBe('fail');
  expect(grade(40, 20)).toBe('pass');
});

it('cleans names', () => {
  expect(clean(' Xen ')).toBe('x');
  expect(clean(undefined)).toBe('other');
});
