import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import bank, { charge, refund } from './bank';
import { tick } from './clock';
import open, { Till, buy, receipt, rules } from './shop';

const calls = vi.hoisted(() => ({ charge: vi.fn((cents: number) => `mock ${cents}`) }));
const { word } = await vi.hoisted(async () => ({ word: await Promise.resolve('later') }));

vi.mock('./bank', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./bank')>();
  return { ...actual, charge: calls.charge };
});
vi.mock(import('./clock'));
vi.mock('fs', () => ({ readFileSync: () => 'from the mock' }));

const settled = await Promise.resolve(3);

afterEach(() => {
  vi.clearAllMocks();
});

describe('vi.mock', () => {
  it('waits for a factory that loads the original', () => {
    expect(charge(1)).toBe('mock 1');
    expect(refund(1)).toBe('refunded 1');
    expect(bank).toBe('bank');
  });

  it('reaches the files the test imports', () => {
    expect(buy(7)).toBe('mock 7');
    expect(calls.charge).toHaveBeenCalledExactlyOnceWith(7);
  });

  it('uses __mocks__ when there is no factory', async () => {
    expect(tick()).toBe(99);
    const actual = await vi.importActual<typeof import('./clock')>('./clock');
    expect(actual.tick()).toBe(1);
  });

  it('treats fs and node:fs as one', () => {
    expect(readFileSync('none', 'utf8')).toBe('from the mock');
    expect(receipt('none')).toBe('from the mock');
  });

  it('lifts hoisted values, also async ones', () => {
    expect(word).toBe('later');
    expect(settled).toBe(3);
  });

  it('says which export a factory forgot', async () => {
    const fs = await import('node:fs');
    expect(() => fs.writeFileSync).toThrow('No "writeFileSync" export is defined on the');
  });

  it('mocks later imports with doMock', async () => {
    vi.doMock('./bank', () => ({ charge: () => 'second', default: 'other' }));
    const later = await import('./bank');
    expect([later.charge(1), later.default]).toEqual(['second', 'other']);
    vi.doUnmock('./bank');
    expect((await import('./bank')).charge(2)).toBe('charged 2');
  });
});

describe('automatic mocks', () => {
  it('keeps the shape and drops the work', async () => {
    const shop = await vi.importMock<typeof import('./shop')>('./shop');
    expect(shop.buy(1)).toBeUndefined();
    expect(shop.default()).toBeUndefined();
    expect(shop.rules.free).toBe(5000);
    expect(shop.rules.list).toEqual([]);
    expect(shop.rules.read()).toBeUndefined();
    const till = new shop.Till('a');
    expect(till).toBeInstanceOf(shop.Till);
    expect(till.ring(1)).toBeUndefined();
    vi.mocked(till.ring).mockReturnValue('rung');
    expect(till.ring(2)).toBe('rung');
    expect(new shop.Till('b').ring(2)).toBeUndefined();
    expect(shop.Till).toHaveBeenCalledTimes(2);
  });

  it('spies on an object and keeps its work', () => {
    const spied = vi.mockObject({ add: (a: number, b: number) => a + b, deep: { one: () => 1 } }, { spy: true });
    expect(spied.add(1, 2)).toBe(3);
    expect(spied.deep.one()).toBe(1);
    expect(spied.add).toHaveBeenCalledWith(1, 2);
    expect(vi.mockObject({ add: (a: number) => a }).add(1)).toBeUndefined();
  });

  it('leaves files nobody mocked alone', () => {
    expect(open()).toBe('open');
    expect(rules.read()).toBe('rules');
    expect(new Till('x').label).toBe('till x');
    expect(new Till('x').opened).toBe(99);
  });
});

describe('modules', () => {
  it('loads a file again after resetModules', async () => {
    const before = await import('./shop');
    expect(await import('./shop')).toBe(before);
    vi.resetModules();
    const after = await import('./shop');
    expect(after.Till).not.toBe(before.Till);
    expect(after.buy(3)).toBe('charged 3');
  });
});
