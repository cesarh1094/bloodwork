import { beforeEach, describe, expect, it, vi } from 'vitest';

declare global {
  interface ImportMeta {
    readonly env: Record<string, unknown>;
  }
}

class Greeter {
  constructor(public name: string) {}
  hello(): string {
    return `hello ${this.name}`;
  }
  static make(): Greeter {
    return new Greeter('static');
  }
}

describe('vi.fn', () => {
  it('records calls, results and order', async () => {
    const mock = vi.fn((a: number) => a * 2);
    mock(1);
    mock(2);
    expect(mock.mock.calls).toEqual([[1], [2]]);
    expect(mock.mock.results).toEqual([
      { type: 'return', value: 2 },
      { type: 'return', value: 4 }
    ]);
    expect(mock.mock.lastCall).toEqual([2]);
    expect(mock.getMockName()).toBe('vi.fn()');
    expect(mock).toHaveNthReturnedWith(2, 4);
    const later = vi.fn(async () => 5);
    await later();
    expect(later.mock.settledResults).toEqual([{ type: 'fulfilled', value: 5 }]);
    expect(later).toHaveResolvedWith(5);
    expect(later).toHaveResolvedTimes(1);
    expect(mock).toHaveBeenCalledBefore(later);
    expect(later).toHaveBeenCalledAfter(mock);
  });

  it('goes back to its first work on mockReset', () => {
    const mock = vi.fn(() => 'first');
    mock.mockReturnValue('second');
    expect(mock()).toBe('second');
    mock.mockReset();
    expect(mock()).toBe('first');
    expect(vi.fn().mockReturnValue(1).mockReset()()).toBeUndefined();
  });

  it('takes one-time answers first', async () => {
    const mock = vi.fn().mockReturnValueOnce(1).mockResolvedValueOnce(2).mockRejectedValueOnce(new Error('no'));
    expect(mock()).toBe(1);
    await expect(mock()).resolves.toBe(2);
    await expect(mock()).rejects.toThrow('no');
    expect(mock()).toBeUndefined();
  });

  it('can be made with new', () => {
    const Mock = vi.fn(class {
      size = 3;
      grow(): number {
        return (this.size += 1);
      }
    });
    const made = new Mock();
    expect(made.grow()).toBe(4);
    expect(made).toBeInstanceOf(Mock);
    expect(Mock.mock.instances[0]).toBe(made);
    expect(() => new (vi.fn(() => 1) as unknown as new () => object)()).toThrow('is not a constructor');
  });

  it('puts work back after withImplementation', async () => {
    const mock = vi.fn(() => 1);
    mock.withImplementation(() => 2, () => {
      expect(mock()).toBe(2);
    });
    await mock.withImplementation(() => 3, async () => {
      await Promise.resolve();
      expect(mock()).toBe(3);
    });
    expect(mock()).toBe(1);
  });
});

describe('vi.spyOn', () => {
  const till = {
    open: false,
    ring: (cents: number) => cents,
    get total(): number {
      return 10;
    }
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the work until told otherwise', () => {
    const spy = vi.spyOn(till, 'ring');
    expect(till.ring(3)).toBe(3);
    expect(spy).toHaveBeenCalledWith(3);
    expect(spy.getMockImplementation()).toBeUndefined();
    expect(spy.getMockName()).toBe('ring');
    spy.mockReturnValue(9);
    expect(till.ring(3)).toBe(9);
    spy.mockReset();
    expect(till.ring(4)).toBe(4);
    spy.mockRestore();
    expect(vi.isMockFunction(till.ring)).toBe(false);
  });

  it('watches getters', () => {
    const spy = vi.spyOn(till, 'total', 'get').mockReturnValue(1);
    expect(till.total).toBe(1);
    expect(spy).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    expect(till.total).toBe(10);
  });

  it('watches classes', () => {
    const hello = vi.spyOn(Greeter.prototype, 'hello').mockImplementation(function (this: Greeter) {
      return `bye ${this.name}`;
    });
    expect(new Greeter('a').hello()).toBe('bye a');
    expect(hello.mock.contexts[0]).toEqual({ name: 'a' });
    const make = vi.spyOn(Greeter, 'make');
    expect(Greeter.make().name).toBe('static');
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('leaves vi.fn alone in restoreAllMocks', () => {
    const mock = vi.fn(() => 1).mockReturnValue(2);
    mock();
    vi.restoreAllMocks();
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock()).toBe(2);
    vi.resetAllMocks();
    expect(mock()).toBe(1);
  });

  it('refuses what is no function', () => {
    expect(() => vi.spyOn(till, 'open' as never)).toThrow('can only spy on a function');
    expect(() => vi.spyOn(till, 'gone' as never)).toThrow('is not defined');
  });
});

describe('a mock that lives through the file', () => {
  const kept = vi.fn(() => 1);

  it('is called here', () => {
    kept();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it('starts clean here, and still works', () => {
    expect(kept).not.toHaveBeenCalled();
    expect(kept()).toBe(1);
  });
});

describe('stubs', () => {
  it('stubs globals and puts them back', () => {
    vi.stubGlobal('answer', 42);
    expect((globalThis as { answer?: number }).answer).toBe(42);
    vi.unstubAllGlobals();
    expect('answer' in globalThis).toBe(false);
  });

  it('stubs the environment in both places', () => {
    vi.stubEnv('SHOP_MODE', 'test');
    expect(process.env.SHOP_MODE).toBe('test');
    expect(import.meta.env.SHOP_MODE).toBe('test');
    vi.unstubAllEnvs();
    expect(process.env.SHOP_MODE).toBeUndefined();
    expect(import.meta.env.DEV).toBe(true);
  });
});
