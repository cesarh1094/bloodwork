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

let now = 0;
let waiting = new Map();
let nextId = 1;

class FakeDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }

  static now() {
    return now;
  }
}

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
  now = Math.max(now, timer.at);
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
  now = end;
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
}

/** Fakes the clock and the timers. Ticks and microtasks stay real. */
function useFakeTimers({ now: start = RealDate.now(), doNotFake = [] } = {}) {
  now = Number(start);
  waiting = new Map();
  for (const name of NAMES) {
    globalThis[name] = doNotFake.includes(name) ? real[name] : fakes[name];
  }
  globalThis.Date = doNotFake.includes('Date') ? RealDate : FakeDate;
}

const byTime = (ms) => until(now + ms);

module.exports = {
  /** Calls that give `jest` back, so tests can chain them. */
  chained: {
    useFakeTimers,
    useRealTimers,
    setSystemTime: (value = RealDate.now()) => {
      now = Number(value);
    },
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
  }
};
