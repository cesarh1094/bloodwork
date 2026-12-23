import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, test, vi } from 'vitest';

const log: string[] = [];
const take = () => log.splice(0);

describe('hooks', () => {
  beforeAll(() => {
    log.push('all');
    return () => {
      log.push('all cleanup');
    };
  });
  beforeEach(() => {
    log.push('outer');
    return () => {
      log.push('outer cleanup');
    };
  });
  afterEach(() => void log.push('after 1'));
  afterEach(() => void log.push('after 2'));
  afterAll(() => void log.push('after all 1'));
  afterAll(() => void log.push('after all 2'));

  it('run outside in', () => {
    onTestFinished(() => void log.push('finished 1'));
    onTestFinished(() => void log.push('finished 2'));
    expect(take()).toEqual(['all', 'outer']);
  });

  describe('inside', () => {
    beforeEach(() => void log.push('inner'));
    afterEach(() => void log.push('inner after'));

    it('and back, last one first', () => {
      expect(take()).toEqual(['after 2', 'after 1', 'outer cleanup', 'finished 2', 'finished 1', 'outer', 'inner']);
    });
  });
});

it('ends a block with its hooks, then its cleanups', () => {
  expect(take()).toEqual([
    'inner after', 'after 2', 'after 1', 'outer cleanup', 'after all 2', 'after all 1', 'all cleanup'
  ]);
});

describe('late names', () => {
  it('reads names from below the block', () => {
    expect(below).toBe('below');
  });
  for (const name of [below]) {
    it(`even while collecting ${name}`, () => {
      expect(name).toBe('below');
    });
  }
});
const below = 'below';

describe('async blocks', async () => {
  const names = await Promise.resolve(['a', 'b']);
  it.each(names)('has %s', (name) => {
    expect(names).toContain(name);
  });
});

describe('options', { timeout: 1000 }, () => {
  let tries = 0;
  it('tries again', { retry: 2 }, () => {
    tries += 1;
    expect(tries).toBe(3);
  });
  let runs = 0;
  it('runs more than once', { repeats: 2 }, () => {
    runs += 1;
  });
  it('ran three times', () => {
    expect(runs).toBe(3);
  });
  it('knows its own name', ({ task, expect: own }) => {
    own(task.name).toBe('knows its own name');
    own(own.getState().currentTestName).toBe('options > knows its own name');
  });
  it('leaves early', ({ skip }) => {
    skip();
    expect.unreachable();
  });
  it('leaves early only when true', (context) => {
    context.skip(false);
    expect(context.signal.aborted).toBe(false);
  });
});

describe('which tests run', () => {
  it.skip('skipped', () => expect.unreachable());
  it.todo('later');
  it('without a body');
  it.skipIf(true)('skipped if', () => expect.unreachable());
  it.runIf(false)('not run if', () => expect.unreachable());
  it.runIf(true)('run if', () => expect(1).toBe(1));
  it.fails('fails on purpose', () => expect(1).toBe(2));
  it.fails('fails later on purpose', async () => {
    await expect(Promise.resolve(1)).resolves.toBe(2);
  });
  it.concurrent('side by side', async ({ expect: own }) => own(1).toBe(1));
  describe.skip('a skipped block', () => {
    it('skipped too', () => expect.unreachable());
  });
  describe.skipIf(false)('a block that runs', () => {
    test('inside', () => expect(1).toBe(1));
  });
  describe.each([[1, 2], [3, 4]])('block %i then %i', (a, b) => {
    it('adds one', () => expect(a + 1).toBe(b));
  });
});

describe('titles', () => {
  const name = () => expect.getState().currentTestName?.replace('titles > ', '');
  it.each([[1, 'a']])('%i and %s', () => expect(name()).toBe('1 and a'));
  it.each([{ a: { b: 'deep' }, n: 1 }])('$a.b is $n at %#', () => expect(name()).toBe('deep is 1 at 0'));
  it.each`
    a    | b
    ${1} | ${2}
  `('$a before $b', ({ a, b }: { a: number; b: number }) => {
    expect(name()).toBe('1 before 2');
    expect(a).toBeLessThan(b);
  });
  it.for([[1, 2]])('for %i', ([a, b], { expect: own }) => {
    own(name()).toBe('for 1');
    own([a, b]).toEqual([1, 2]);
  });
  it(name, () => expect(expect.getState().currentTestName).toBe('titles > name'));
});

const shop = test.extend<{ till: { cents: number }; price: number }>({
  price: 5,
  till: async ({ price }, use) => {
    log.push('open');
    await use({ cents: price });
    log.push('close');
  }
});

describe('fixtures', () => {
  beforeAll(() => void take());
  shop('are made when asked for', ({ till }) => {
    expect(till.cents).toBe(5);
    expect(take()).toEqual(['open']);
  });
  shop('and only then', ({ price }) => {
    expect(price).toBe(5);
    expect(take()).toEqual(['close']);
  });
  const built = test.extend('id', () => 7).extend('label', ({ id }, { onCleanup }) => {
    onCleanup(() => void log.push('cleaned'));
    return `label ${id}`;
  });
  built('can be built one by one', ({ label }) => {
    expect(label).toBe('label 7');
  });
  it('and are cleaned', () => expect(take()).toEqual(['cleaned']));
});

it('sees a promise nobody awaited', () => {
  const spy = vi.fn();
  void Promise.resolve().then(spy);
  expect(spy).not.toHaveBeenCalled();
});
