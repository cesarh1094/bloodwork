import { describe, expect, it } from 'vitest';

it('is not in focus', () => expect.unreachable());
describe.only('a block in focus', () => {
  it('holds a test without focus', () => expect.unreachable());
  it.only('and one with it', () => expect(1).toBe(1));
});
describe('another block', () => {
  it.only('has one too', () => expect(1).toBe(1));
  it('and one that waits', () => expect.unreachable());
});
