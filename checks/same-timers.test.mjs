import { createRequire } from 'node:module';
import { expect, test, vi } from 'vitest';

/** Runs random timers on the fake clock Vitest and Jest share and on bloodwork's, and compares what fired when. */
const ROUNDS = Number(process.env.ROUNDS ?? 5000);
const SEED = Number(process.env.SEED ?? 1);
const { vitest, vitestAsync } = createRequire(import.meta.url)('../helper/timers.cjs');
const ours = { ...vitest, ...vitestAsync };

function randomOf(seed) {
  let state = seed;
  return (count) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * count);
  };
}

/** Without a delay, or with one below zero, an interval breaks the clock of Vitest and Jest, so those are left out. */
const DELAYS = [0, 0, 1, 2, 5, 5, 10, undefined, '7', -3, 2 ** 31];
function plan(random, depth = 0) {
  return Array.from({ length: random(depth ? 3 : 5) }, () => ({
    kind: ['setTimeout', 'setTimeout', 'setInterval', 'setImmediate'][random(4)],
    delay: DELAYS[random(DELAYS.length)],
    lives: 1 + random(3),
    throws: random(12) === 0,
    clears: random(6) === 0,
    jumps: random(15) === 0,
    waits: random(3) === 0,
    inside: depth < 3 ? plan(random, depth + 1) : []
  }));
}
const MOVES = [
  ['advanceTimersByTime', 0],
  ['advanceTimersByTime', 1],
  ['advanceTimersByTime', 5],
  ['advanceTimersByTime', 12],
  ['advanceTimersToNextTimer'],
  ['advanceTimersToNextTimer', 2],
  ['runOnlyPendingTimers'],
  ['runAllTimers']
];

async function play(clock, timers, steps, isAsync) {
  const log = [];
  clock.useFakeTimers({ now: 1000 });
  const start = (list, path) =>
    list.forEach((timer, i) => {
      const name = `${path}${i}`;
      let { lives } = timer;
      const run = () => {
        log.push([name, Date.now()]);
        lives -= 1;
        if (timer.kind === 'setInterval' && !lives) {
          clearInterval(made);
        }
        if (timer.waits) {
          Promise.resolve().then(() => !over && start(timer.inside, `${name}.`));
        } else {
          start(timer.inside, `${name}.`);
        }
        if (timer.clears) {
          clearTimeout(first);
        }
        if (timer.jumps) {
          clock.setSystemTime(Date.now() + 100);
        }
        if (timer.throws) {
          throw new Error(name);
        }
      };
      const made =
        timer.kind === 'setImmediate' ? setImmediate(run) : globalThis[timer.kind](run, timer.kind === 'setInterval' ? Math.max(0, timer.delay ?? 1) : timer.delay);
      first ??= made;
    });
  let first;
  let over = false;
  start(timers, '');
  for (const [name, ...args] of steps) {
    try {
      await clock[isAsync ? `${name}Async` : name](...args);
    } catch (error) {
      log.push(error.message);
    }
    log.push([name, Date.now(), performance.now()]);
  }
  over = true;
  clock.useRealTimers();
  return log;
}

test.for([false, true])('timers fire the same, async: %s', async (isAsync) => {
  for (let round = 0; round < (isAsync ? ROUNDS / 20 : ROUNDS); round += 1) {
    const random = randomOf(SEED * 1_000_003 + round);
    const timers = plan(random);
    const steps = Array.from({ length: 1 + random(4) }, () => MOVES[random(MOVES.length)]);
    const theirs = await play(vi, timers, steps, isAsync);
    expect(await play(ours, timers, steps, isAsync), `round ${round} ${JSON.stringify(steps)} ${JSON.stringify(timers)}`).toEqual(theirs);
  }
}, 120_000);
