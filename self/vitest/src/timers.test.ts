import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('fake time', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves only when told', () => {
    const calls: string[] = [];
    setTimeout(() => {
      calls.push('first');
      setTimeout(() => calls.push('second'), 5);
    }, 10);
    vi.advanceTimersByTime(9);
    expect(calls).toEqual([]);
    vi.runOnlyPendingTimers();
    expect(calls).toEqual(['first']);
    expect(vi.getTimerCount()).toBe(1);
    vi.runAllTimers();
    expect(calls).toEqual(['first', 'second']);
  });

  it('gives a timer made by a timer at least one more millisecond', () => {
    const calls: string[] = [];
    setTimeout(() => setTimeout(() => calls.push('inner'), 0), 0);
    vi.advanceTimersByTime(0);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(['inner']);
  });

  it('fires the rest when one timer throws', () => {
    const calls: string[] = [];
    setTimeout(() => {
      throw new Error('first');
    }, 1);
    setTimeout(() => calls.push('second'), 2);
    expect(() => vi.advanceTimersByTime(5)).toThrow('first');
    expect(calls).toEqual(['second']);
  });

  it('fakes dates and performance', () => {
    vi.setSystemTime(new Date('2024-02-03T04:05:06Z'));
    expect(new Date().toISOString()).toBe('2024-02-03T04:05:06.000Z');
    const before = performance.now();
    vi.advanceTimersByTime(1500);
    expect(Date.now()).toBe(Date.parse('2024-02-03T04:05:07.500Z'));
    expect(performance.now() - before).toBe(1500);
    expect(vi.getMockedSystemTime()).toEqual(new Date('2024-02-03T04:05:07.500Z'));
    expect(new Date(5)).toBeInstanceOf(Date);
  });

  it('does not fire timers when only the clock changes', () => {
    const late = vi.fn();
    setTimeout(late, 100);
    vi.setSystemTime(Date.now() + 1_000_000);
    vi.advanceTimersByTime(99);
    expect(late).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(late).toHaveBeenCalledOnce();
  });

  it('lets promises settle in between', async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    let done = false;
    void (async () => {
      await wait(10);
      await wait(10);
      done = true;
    })();
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toBe(true);
  });

  it('fires timers of the same moment together', () => {
    const calls: number[] = [];
    setTimeout(() => calls.push(1), 5);
    setTimeout(() => calls.push(2), 5);
    setTimeout(() => calls.push(3), 6);
    vi.advanceTimersToNextTimer();
    expect(calls).toEqual([1, 2]);
  });
});

describe('without fake timers', () => {
  it('can still fake the date', () => {
    expect(vi.isFakeTimers()).toBe(false);
    vi.setSystemTime(0);
    expect(Date.now()).toBe(0);
    vi.useRealTimers();
    expect(Date.now()).toBeGreaterThan(1_000_000);
  });

  it('refuses to move real time', () => {
    expect(() => vi.advanceTimersByTime(1)).toThrow('timers APIs are not mocked');
  });

  it('fakes only the chosen timers', () => {
    const real = setTimeout;
    vi.useFakeTimers({ toFake: ['Date'], now: 7 });
    expect(setTimeout).toBe(real);
    expect(Date.now()).toBe(7);
    vi.useRealTimers();
  });

  it('waits until something works', async () => {
    let tries = 0;
    const value = await vi.waitFor(() => {
      tries += 1;
      if (tries < 3) {
        throw new Error('not yet');
      }
      return tries;
    }, { interval: 1 });
    expect(value).toBe(3);
    expect(await vi.waitUntil(() => tries++ > 4, { interval: 1 })).toBe(true);
    await expect(vi.waitFor(() => Promise.reject(new Error('never')), { interval: 1, timeout: 10 })).rejects.toThrow('never');
  });
});
