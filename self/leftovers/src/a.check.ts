import { put } from './a';

it('puts a value deep down', () => {
  expect(put({ a: {} }, ['a', 'b'], 1)).toEqual({ a: { b: 1 } });
});

it('leaves the prototype alone', () => {
  expect(put({}, ['__proto__', 'extra'], 1)).toEqual({});
  expect(Object.keys(Object.prototype)).toEqual([]);
});
