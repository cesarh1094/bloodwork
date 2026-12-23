import { tick } from './clock';

jest.mock('./clock');

describe('mocks', () => {
  it('uses the stand-in from __mocks__', () => {
    expect(tick()).toBe(99);
    expect(jest.requireActual<typeof import('./clock')>('./clock').tick()).toBe(
      1
    );
  });

  it('puts an implementation back', () => {
    const mock = jest.fn(() => 1).mockName('one');
    mock.withImplementation(
      () => 2,
      () => {
        expect(mock()).toBe(2);
      }
    );
    expect(mock()).toBe(1);
    expect(mock).toHaveReturnedTimes(2);
    expect(mock.getMockName()).toBe('one');
  });

  it('names what it does not support', () => {
    expect(() => expect(1).toMatchSnapshot()).toThrow(
      'bloodwork does not support expect().toMatchSnapshot'
    );
    expect(() => jest.retryTimes(2)).toThrow('jest.retryTimes');
  });
});

describe('fake timers', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs only what waits now', () => {
    const calls: string[] = [];
    setTimeout(() => {
      calls.push('first');
      setTimeout(() => calls.push('second'), 5);
    }, 10);
    jest.runOnlyPendingTimers();
    expect(calls).toEqual(['first']);
    expect(jest.getTimerCount()).toBe(1);
    jest.runAllTimers();
    expect(calls).toEqual(['first', 'second']);
  });

  it('lets promises settle between timers', async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    let done = false;
    void (async () => {
      await wait(10);
      await wait(10);
      done = true;
    })();
    await jest.advanceTimersByTimeAsync(20);
    expect(done).toBe(true);
  });
});
