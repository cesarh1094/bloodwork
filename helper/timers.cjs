const RealDate = Date;
const NAMES = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate'
];
const MOST_RUNS = 100_000;
const real = Object.fromEntries(NAMES.map((name) => [name, globalThis[name]]));

const { performance: realPerformance } = globalThis;

let now = 0;
/** What `performance.now()` says: it moves with time, and not when the date is set. */
let elapsed = 0;
let waiting = new Map();
let nextId = 1;
/** A timer made while timers run waits at least 1 ms. */
let moving = false;
/** How far `setSystemTime` moved the clock, in all. */
let jumped = 0;
/** Nothing, only the date, or the timers too. */
let faking = '';

function FakeDate(...args) {
  return new.target
    ? Reflect.construct(
        RealDate,
        args.length ? args : [now],
        new.target === FakeDate ? RealDate : new.target
      )
    : new RealDate(now).toString();
}
Object.defineProperties(FakeDate, {
  ...Object.getOwnPropertyDescriptors(RealDate),
  now: { configurable: true, writable: true, value: () => now }
});

const moveTo = (time) => {
  if (time > now) {
    elapsed += time - now;
    now = time;
  }
};

const MOST_MS = 2 ** 31 - 1;
const msOf = (delay) => {
  const ms = Math.max(0, parseInt(delay, 10) || 0);
  return ms > MOST_MS ? 1 : ms;
};
const add = (run, delay, args, kind = {}) => {
  const id = nextId;
  nextId += 1;
  const timer = { id, order: id, run, args, ...kind };
  const start = () => {
    timer.at = now + (msOf(delay) || (moving ? 1 : 0));
  };
  start();
  waiting.set(id, timer);
  const handle = {
    [Symbol.toPrimitive]: () => id,
    ref: () => handle,
    unref: () => handle,
    hasRef: () => true,
    refresh: () => {
      start();
      return handle;
    }
  };
  return handle;
};
const remove = (handle) => void waiting.delete(Number(handle ?? NaN));
const fakes = {
  setTimeout: (run, delay, ...args) => add(run, delay, args),
  setInterval: (run, delay, ...args) =>
    add(run, delay, args, { every: msOf(delay) }),
  setImmediate: (run, ...args) => add(run, 0, args, { immediate: true }),
  clearTimeout: remove,
  clearInterval: remove,
  clearImmediate: remove
};

const soonest = (timers) =>
  [...timers].sort(
    (a, b) =>
      a.at - b.at ||
      Boolean(b.immediate) - Boolean(a.immediate) ||
      a.order - b.order
  )[0];

function fire(timer) {
  moveTo(timer.at);
  if (timer.every !== undefined) {
    timer.at = now + timer.every;
    timer.order = nextId;
    nextId += 1;
  } else {
    waiting.delete(timer.id);
  }
  timer.run(...timer.args);
}

/** Each way to move time is a list of timers to fire, one at a time, so tests can wait in between. */
function* until(time) {
  const before = jumped;
  const end = () => time + jumped - before;
  const next = () =>
    soonest([...waiting.values()].filter(({ at }) => at <= end()));
  let failure;
  moving = true;
  for (let timer = next(); timer; timer = next()) {
    try {
      fire(timer);
    } catch (error) {
      failure ??= { error };
    }
    yield;
  }
  moving = false;
  moveTo(end());
  if (failure) {
    throw failure.error;
  }
}

function fireNext() {
  moving = true;
  try {
    fire(soonest(waiting.values()));
  } finally {
    moving = false;
  }
}

function* everything() {
  for (let runs = 0; waiting.size; runs += 1) {
    if (runs === MOST_RUNS) {
      throw new Error(`Still timers left after ${MOST_RUNS} runs`);
    }
    fireNext();
    yield;
  }
}

function* pending() {
  if (waiting.size) {
    yield* until(Math.max(...[...waiting.values()].map(({ at }) => at)));
  }
}

const atOnce = (move) => (...args) => {
  const moves = move(...args);
  while (!moves.next().done);
};
const waitingBetween = (move) => async (...args) => {
  const pause = () => new Promise((done) => real.setImmediate(done));
  await pause();
  for (const moves = move(...args); !moves.next().done; ) {
    await pause();
  }
  await pause();
};

function useRealTimers() {
  Object.assign(globalThis, real, { Date: RealDate });
  if (globalThis.performance !== realPerformance) {
    setPerformance(realPerformance);
  }
  faking = '';
}

const setPerformance = (value) =>
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    enumerable: true,
    writable: true,
    value
  });
const fakePerformance = new Proxy(realPerformance, {
  get(target, key) {
    if (key === 'now') {
      return () => elapsed;
    }
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  }
});

/** Fakes the clock and the timers. Ticks and microtasks stay real. */
function useFakeTimers({ now: start = RealDate.now(), doNotFake = [] } = {}) {
  now = Number(start);
  elapsed = 0;
  waiting = new Map();
  moving = false;
  for (const name of NAMES) {
    globalThis[name] = doNotFake.includes(name) ? real[name] : fakes[name];
  }
  globalThis.Date = doNotFake.includes('Date') ? RealDate : FakeDate;
  faking = 'timers';
}

/** Waiting timers keep the time they still have. */
function setSystemTime(value = RealDate.now()) {
  const moved = Number(value) - now;
  now += moved;
  jumped += moved;
  for (const timer of waiting.values()) {
    timer.at += moved;
  }
}

const byTime = (ms) => until(now + ms);

/** The next timer, and what is due at the same moment. */
function* nextMoment(count = 1) {
  for (let i = 0; i < count && waiting.size; i += 1) {
    fireNext();
    yield;
    yield* until(now);
  }
}
/** Vitest waits only once, after the first timer. */
function* vitestMoment() {
  if (waiting.size) {
    fireNext();
    yield;
    atOnce(until)(now);
  }
}
const needsFakes = (work) => (...args) => {
  if (faking !== 'timers') {
    throw new Error(
      'A function to advance timers was called but the timers APIs are not mocked. Call `vi.useFakeTimers()` in the test file first.'
    );
  }
  return work(...args);
};
const moves = {
  advanceTimersByTime: byTime,
  advanceTimersToNextTimer: vitestMoment,
  runAllTimers: everything,
  runOnlyPendingTimers: pending
};

module.exports = {
  /** Calls that give `jest` back, so tests can chain them. */
  chained: {
    useFakeTimers,
    useRealTimers,
    setSystemTime,
    advanceTimersByTime: atOnce(byTime),
    advanceTimersToNextTimer: atOnce(nextMoment),
    runAllTimers: atOnce(everything),
    runOnlyPendingTimers: atOnce(pending),
    clearAllTimers: () => waiting.clear()
  },
  plain: {
    advanceTimersByTimeAsync: waitingBetween(byTime),
    advanceTimersToNextTimerAsync: waitingBetween(nextMoment),
    runAllTimersAsync: waitingBetween(everything),
    runOnlyPendingTimersAsync: waitingBetween(pending),
    getTimerCount: () => waiting.size,
    now: () => globalThis.Date.now(),
    getRealSystemTime: () => RealDate.now()
  },
  /** The same for `vi`, with its names and rules. */
  vitest: {
    useFakeTimers({ now: start, toFake, toNotFake = [] } = {}) {
      const all = [...NAMES, 'Date', 'performance'];
      const chosen = toFake ?? all.filter((name) => !toNotFake.includes(name));
      useFakeTimers({
        now: start ?? (faking === 'date' ? now : undefined),
        doNotFake: all.filter((name) => !chosen.includes(name))
      });
      setPerformance(
        chosen.includes('performance') ? fakePerformance : realPerformance
      );
    },
    useRealTimers,
    setSystemTime(value) {
      setSystemTime(value);
      if (!faking) {
        globalThis.Date = FakeDate;
        faking = 'date';
      }
    },
    clearAllTimers: () => waiting.clear(),
    runAllTicks: () => undefined,
    ...Object.fromEntries(
      Object.entries(moves).map(([name, move]) => [
        name,
        needsFakes(atOnce(move))
      ])
    )
  },
  vitestAsync: Object.fromEntries(
    Object.entries(moves).map(([name, move]) => [
      `${name}Async`,
      needsFakes(waitingBetween(move))
    ])
  ),
  isFake: () => faking === 'timers',
  mockedTime: () => (faking ? new RealDate(now) : null)
};
