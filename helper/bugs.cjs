const createWatcher = require('./watcher.cjs');

const HOOK = 'hook';
/** What `__on` holds without a bug: while it counts which tests reach which bugs, and while it does not. */
const COUNTING = -1;
const QUIET = -2;

const hasBit = (bits, at) => (bits[at >> 3] >> (at & 7)) & 1;
const text = (bits) => Buffer.from(bits).toString('hex');

/** Switches the planted bugs on, and sees which tests, and which random cases in them, come to each. */
module.exports = function createBugs() {
  const watcher = createWatcher(COUNTING, () => test);
  let file;
  /** The test that runs, `HOOK`, or nothing while the file loads. */
  let test;
  /** How many properties of the test began, and the case that runs: which property, and which of its cases. */
  let opened = 0;
  let at;
  let bug;
  /** More bugs to switch on, each when the one before it did its work. */
  let queue = [];
  let hits = 0;
  let limit = Infinity;
  /** How often the code of each bug ran since `settle`. */
  let recent = new Map();
  let around = new Map();
  let reached = new Map();
  /** How many cases each property of each test has, and how long each test took. */
  let sizes = new Map();
  let times = new Map();
  /** The cases that reach the bug that is tried, for each property of each test. Without them, all run. */
  let chosen;
  /** The case on which a bug was caught last. To see whether it fails again, no other needs to run. */
  let last;
  let isAgain = false;

  const count = (counts, ids) => {
    for (const id of ids) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  };
  globalThis.__on = QUIET;
  /** Called where the bug that is on waits. `__was` is that bug. */
  globalThis.__act = () => {
    globalThis.__was = globalThis.__on;
    globalThis.__on = queue.shift() ?? globalThis.__on;
    hits += 1;
    if (hits > limit) {
      throw new Error('This bug ran too often');
    }
    return true;
  };
  globalThis.__cov = (...ids) => count(recent, ids);
  /** The code around these bugs ran, whether or not it came to them. */
  globalThis.__around = (...ids) => count(around, ids);

  const entry = (id) => {
    if (!reached.has(id)) {
      reached.set(id, { hits: 0, isLoading: false, isHooked: false, tests: new Map() });
    }
    return reached.get(id);
  };
  /** Writes down what ran until now, before something else begins. */
  const settle = () => {
    if (!recent.size) {
      return;
    }
    for (const [id, times] of recent) {
      const one = entry(id);
      one.hits += times;
      if (test === undefined) {
        one.isLoading = true;
      } else if (test === HOOK) {
        one.isHooked = true;
      } else if (at === undefined) {
        one.tests.set(test, undefined);
      } else if (!one.tests.has(test) || one.tests.get(test)) {
        const cases = one.tests.get(test) ?? {};
        const { nth, index } = at;
        cases[nth] ??= new Uint8Array(Math.ceil(sizes.get(test)[nth] / 8));
        cases[nth][index >> 3] |= 1 << (index & 7);
        one.tests.set(test, cases);
      }
    }
    recent = new Map();
  };

  /** How much of a test these cases are. */
  const share = (index, cases) => {
    if (!cases) {
      return 1;
    }
    const all = Object.values(sizes.get(index)).reduce((sum, size) => sum + size, 0);
    let some = 0;
    for (const bits of Object.values(cases)) {
      for (let i = 0; i < bits.length * 8; i += 1) {
        some += hasBit(bits, i);
      }
    }
    return some / all;
  };

  const describe = ([id, { hits: own, isLoading, isHooked, tests }]) => {
    const found = {
      id,
      hits: own + (around.get(id) ?? 0),
      loading: isLoading && watcher.changed(id, undefined),
      hooked: isHooked && watcher.changed(id),
      ran: isHooked || tests.size > 0,
      tests: [],
      cases: '',
      us: 0
    };
    if (!watcher.changed(id)) {
      return found;
    }
    // Up to the first test in which it changes something, the run without bugs was a run with this one.
    const all = [...tests.keys()];
    const first = all.findIndex((index) => watcher.changed(id, index));
    found.tests = found.loading || found.hooked ? all : all.slice(Math.max(first, 0));
    const cases = {};
    for (const index of found.tests) {
      const part = share(index, tests.get(index));
      found.us += Math.ceil(part * (times.get(index) ?? 0));
      if (part < 1) {
        cases[index] = Object.fromEntries(
          Object.entries(tests.get(index)).map(([key, bits]) => [key, text(bits)])
        );
      }
    }
    if (!found.loading && !found.hooked && Object.keys(cases).length) {
      found.cases = JSON.stringify(cases);
    }
    return found;
  };

  return {
    HOOK,
    load(path) {
      file = path;
      test = undefined;
      at = undefined;
      recent = new Map();
      around = new Map();
      reached = new Map();
      sizes = new Map();
      times = new Map();
      watcher.forget();
    },
    /** Several bugs at once are only for while a file loads, in the order in which it comes to them. */
    activate({ op, on: [next, ...others], hitLimit, cover, tests, cases }) {
      const isOver = others.length > 0 && op === 'run';
      const now = isOver ? QUIET : next ?? (cover ? COUNTING : QUIET);
      queue = isOver ? [] : others;
      if (now !== globalThis.__on) {
        watcher.forget();
      }
      globalThis.__on = now;
      bug = next;
      hits = 0;
      limit = hitLimit || Infinity;
      chosen = cases ? JSON.parse(cases) : undefined;
      isAgain =
        last?.file === file &&
        tests.length === 1 &&
        tests[0] === last.test &&
        (bug ?? last.bug) === last.bug;
    },
    enter(next) {
      settle();
      test = next;
      opened = 0;
      at = undefined;
    },
    took(index, us) {
      times.set(index, us);
    },
    outcome: () => ({ hits, like: watcher.like() }),
    seen() {
      settle();
      return [...reached].map(describe);
    },
    /** For a property with this many cases: which of them must run, and what they come to. Nothing without planted bugs: then all run. */
    casesOf(size) {
      if (globalThis.__on === QUIET && !chosen && !isAgain) {
        return undefined;
      }
      opened += 1;
      const nth = opened;
      sizes.set(test, { ...sizes.get(test), [nth]: size });
      const own = chosen?.[test];
      const bits = own?.[nth] && Buffer.from(own[nth], 'hex');
      return {
        /** Says whether this case must run. What runs from now on belongs to it. */
        begin(index) {
          const isWanted =
            isAgain && nth === last.nth ? index === last.index : !own || Boolean(bits && hasBit(bits, index));
          if (isWanted) {
            settle();
            at = { nth, index };
          }
          return isWanted;
        },
        end() {
          settle();
          at = undefined;
        },
        failed(index) {
          settle();
          at = undefined;
          if (bug !== undefined) {
            last = { file, bug, test, nth, index };
          }
        }
      };
    }
  };
};
