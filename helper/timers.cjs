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

const add = (run, delay, args, every) => {
  const id = nextId;
  nextId += 1;
  const timer = { id, run, args, every, delay: Math.max(0, delay || 0) };
  timer.at = now + timer.delay;
  waiting.set(id, timer);
  const handle = {
    [Symbol.toPrimitive]: () => id,
    ref: () => handle,
    unref: () => handle,
    hasRef: () => true,
    refresh: () => {
      timer.at = now + timer.delay;
      return handle;
    }
  };
  return handle;
};
const remove = (handle) => void waiting.delete(Number(handle ?? NaN));
const fakes = {
  setTimeout: (run, delay, ...args) => add(run, delay, args),
  setInterval: (run, delay, ...args) =>
    add(run, delay, args, Math.max(1, delay || 0)),
  setImmediate: (run, ...args) => add(run, 0, args),
  clearTimeout: remove,
  clearInterval: remove,
  clearImmediate: remove
};

const soonest = (timers) =>
  [...timers].sort((a, b) => a.at - b.at || a.id - b.id)[0];

function fire(timer) {
  moveTo(timer.at);
  if (timer.every) {
    timer.at = now + timer.every;
  } else {
    waiting.delete(timer.id);
  }
  timer.run(...timer.args);
}

/** Each way to move time is a list of timers to fire, one at a time, so tests can wait in between. */
function* until(end) {
  for (;;) {
    const next = soonest([...waiting.values()].filter(({ at }) => at <= end));
    if (!next) {
      break;
    }
    fire(next);
    yield;
  }
  moveTo(end);
}

function* everything() {
  for (let runs = 0; waiting.size; runs += 1) {
    if (runs === MOST_RUNS) {
      throw new Error(`Still timers left after ${MOST_RUNS} runs`);
    }
    fire(soonest(waiting.values()));
    yield;
  }
}

function* pending() {
  const known = new Set(waiting.keys());
  while (known.size) {
    const next = soonest(
      [...waiting.values()].filter(({ id }) => known.has(id))
    );
    if (!next) {
      break;
    }
    known.delete(next.id);
    fire(next);
    yield;
  }
}

function* steps(count = 1) {
  for (let i = 0; i < count && waiting.size; i += 1) {
    fire(soonest(waiting.values()));
    yield;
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
  for (const timer of waiting.values()) {
    timer.at += moved;
  }
}

const byTime = (ms) => until(now + ms);

/** Vitest also runs what is due at the same moment. */
function* nextMoment(count = 1) {
  for (let i = 0; i < count && waiting.size; i += 1) {
    yield* steps();
    yield* until(now);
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
  advanceTimersToNextTimer: nextMoment,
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
    advanceTimersToNextTimer: atOnce(steps),
    runAllTimers: atOnce(everything),
    runOnlyPendingTimers: atOnce(pending),
    clearAllTimers: () => waiting.clear()
  },
  plain: {
    advanceTimersByTimeAsync: waitingBetween(byTime),
    advanceTimersToNextTimerAsync: waitingBetween(steps),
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
