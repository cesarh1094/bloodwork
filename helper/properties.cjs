const { spawnSync } = require('node:child_process');
const { inspect } = require('node:util');
const { WORDS, draw, scramble } = require('./draw.cjs');
const strict = require('./strict.cjs');

/** Taken now, so `trace.cjs` sees only what the tests ask for. */
const { env } = process;

const SHRINK_TRIES = 256;
/** A filter runs here, not in Blood, so each filtered value comes with spares. */
const SPARES = 24;
/** More cases than this are made again when they are needed again. */
const MOST_KEPT = 10_000;
const NEWLINE = 10;
const CHUNK = 65_536;
const SKIPPED = new Error('This case does not count');
const UNFIT = new Error(`A filter refused ${SPARES} values in a row`);

/** `shape` tells Blood what to draw. `build` turns the drawn value into the test's own. */
const methods = Object.assign(Object.create(strict('arbitrary.')), {
  noShrink() {
    return this;
  }
});
const arbitrary = (shape, build) => ({
  __proto__: methods,
  shape,
  build,
  map: (change) => arbitrary(shape, (raw) => change(build(raw))),
  chain: (change) =>
    all([{ shape, build }, words()]).map(([value, drawn]) => {
      const next = change(value);
      return next.build(draw(next.shape, drawn));
    }),
  filter: (keep) =>
    arbitrary({ kind: 'list', min: SPARES, max: SPARES, of: shape }, (raw) => {
      for (const each of raw) {
        const value = build(each);
        if (keep(value)) {
          return value;
        }
      }
      throw UNFIT;
    })
});
const whole = (min, max) =>
  arbitrary({ kind: 'whole', min, max }, (raw) => raw);
const all = (parts) =>
  arbitrary({ kind: 'all', of: parts.map(({ shape }) => shape) }, (raw) =>
    parts.map(({ build }, i) => build(raw[i]))
  );

const oneOf = (parts) =>
  arbitrary(
    { kind: 'one', of: parts.map(({ shape }) => shape) },
    ([choice, raw]) => parts[choice].build(raw)
  );
const listOf = (of, min, max) =>
  arbitrary({ kind: 'list', min, max, of: of.shape }, (raw) =>
    raw.map(of.build)
  );
const SAFE = Number.MAX_SAFE_INTEGER;
const LATEST = 8_640_000_000_000_000;
const PRINTABLE = [32, 126];

/** Whole numbers times powers of two reach tiny and huge values, and shrink to round ones. */
function decimal(round) {
  return ({
    min = -Infinity,
    max = Infinity,
    noNaN = false,
    noDefaultInfinity = false
  } = {}) => {
    const edges = [0, -0, 1, -1, min, max].filter(
      (value) =>
        value >= min &&
        value <= max &&
        (Number.isFinite(value) || !noDefaultInfinity)
    );
    const finite = Number.isFinite(min) && Number.isFinite(max);
    const spread = finite
      ? whole(0, SAFE).map((part) => round(min + (max - min) * (part / SAFE)))
      : all([whole(-SAFE, SAFE), whole(-80, 80)]).map(([digits, power]) =>
          round(digits * 2 ** power)
        );
    const inside = spread.map((value) => Math.min(max, Math.max(min, value)));
    const special = generators.constantFrom(...edges, ...(noNaN ? [] : [NaN]));
    return oneOf([special, inside, inside, inside, inside]);
  };
}

function unique(
  of,
  {
    minLength: min = 0,
    maxLength: max = min + 10,
    selector = (value) => value,
    comparator = Object.is
  } = {}
) {
  const same =
    typeof comparator === 'function'
      ? comparator
      : (a, b) => (comparator === 'IsStrictlyEqual' ? a === b : Object.is(a, b));
  return all([whole(min, max), listOf(of, max + SPARES, max + SPARES)]).map(
    ([length, values]) => {
      const kept = [];
      for (const value of values) {
        const key = selector(value);
        if (!kept.some((other) => same(selector(other), key))) {
          kept.push(value);
        }
      }
      if (kept.length < min) {
        throw UNFIT;
      }
      return kept.slice(0, length);
    }
  );
}

const WORD = 0xffffffff;
const words = () => listOf(whole(0, WORD), WORDS, WORDS);
function bigInt(first, second) {
  const { min = -(2n ** 255n), max = 2n ** 255n - 1n } =
    typeof first === 'bigint' ? { min: first, max: second } : first ?? {};
  return listOf(whole(0, WORD), 8, 8).map(
    (words) =>
      min +
      (words.reduce((sum, word) => (sum << 32n) + BigInt(word), 0n) %
        (max - min + 1n))
  );
}

const ABSENT = Symbol('absent');
const text = ({ minLength: min = 0, maxLength: max = min + 10 } = {}) =>
  listOf(whole(...PRINTABLE), min, max).map((codes) =>
    String.fromCharCode(...codes)
  );
/** The same arguments always give the same answer. */
const functionOf = (of) =>
  words().map((drawn) => {
    const known = new Map();
    return (...args) => {
      const key = inspect(args, { depth: Infinity, maxArrayLength: Infinity });
      if (!known.has(key)) {
        const salt = [...key].reduce(
          (sum, letter) => scramble(sum + letter.codePointAt(0) + 1),
          WORDS
        );
        known.set(key, of.build(draw(of.shape, drawn, salt)));
      }
      return known.get(key);
    };
  });
/** Any plain value, with lists and objects up to two deep. */
const anything = (options) => {
  if (options) {
    throw new Error('bloodwork does not support options for fc.anything');
  }
  const { constantFrom, boolean, integer, double, dictionary } = generators;
  const plain = [
    constantFrom(null, undefined, 0, '', false),
    boolean(),
    integer(),
    double(),
    text()
  ];
  const around = (of) =>
    oneOf([...plain, listOf(of, 0, 5), dictionary(text(), of, { maxKeys: 5 })]);
  return around(around(oneOf(plain)));
};
const option = (of, { nil = null, freq = 5 } = {}) =>
  oneOf([generators.constant(nil), ...Array(freq).fill(of)]);

const generators = {
  maxSafeInteger: () => whole(-SAFE, SAFE),
  maxSafeNat: () => whole(0, SAFE),
  double: decimal((value) => value),
  float: decimal(Math.fround),
  bigInt,
  string: text,
  date: ({ min = new Date(-LATEST), max = new Date(LATEST) } = {}) =>
    whole(Number(min), Number(max)).map((ms) => new Date(ms)),
  option,
  uniqueArray: unique,
  dictionary: (key, value, { minKeys = 0, maxKeys = minKeys + 10 } = {}) =>
    unique(all([key, value]), {
      minLength: minKeys,
      maxLength: maxKeys,
      selector: ([name]) => name
    }).map(Object.fromEntries),
  integer: ({ min = -0x80000000, max = 0x7fffffff } = {}) => whole(min, max),
  nat: (given) =>
    whole(0, (typeof given === 'number' ? given : given?.max) ?? 0x7fffffff),
  func: functionOf,
  anything,
  boolean: () => arbitrary({ kind: 'flag' }, (raw) => raw),
  constant: (value) => arbitrary({ kind: 'same' }, () => value),
  constantFrom: (...values) =>
    arbitrary({ kind: 'pick', count: values.length }, (raw) => values[raw]),
  oneof: (...parts) =>
    oneOf(
      parts.flatMap((part) => {
        if (Object.hasOwn(part, 'arbitrary')) {
          return Array(part.weight).fill(part.arbitrary);
        }
        return Object.hasOwn(part, 'shape') ? [part] : [];
      })
    ),
  array: (of, { minLength: min = 0, maxLength: max = min + 10 } = {}) =>
    listOf(of, min, max),
  tuple: (...parts) => all(parts),
  record: (fields, { requiredKeys = Object.keys(fields) } = {}) => {
    const names = Object.keys(fields);
    const parts = names.map((name) =>
      requiredKeys.includes(name)
        ? fields[name]
        : option(fields[name], { nil: ABSENT, freq: 1 })
    );
    return all(parts).map((values) =>
      Object.fromEntries(
        names
          .map((name, i) => [name, values[i]])
          .filter(([, value]) => value !== ABSENT)
      )
    );
  }
};

/** Stands in for `fast-check`. Blood makes the cases and shrinks the failures. */
module.exports = function createProperties({ blood, shared, shrinks, explore }) {
  const made = new Map();

  const ask = (verb, request) => {
    const { status, stdout, stderr } = spawnSync(blood, [`bloodwork:${verb}`], {
      env,
      input: JSON.stringify(request),
      maxBuffer: 1 << 28
    });
    if (status !== 0) {
      throw new Error(`Blood could not make cases: ${stderr}`);
    }
    return stdout;
  };
  /** Some cases at a time, because 100,000 of them as text fill the memory. */
  function* linesOf(bytes) {
    for (let from = 0, to; from < bytes.length; from = to + 1) {
      to = bytes.lastIndexOf(NEWLINE, from + CHUNK);
      if (to < from) {
        to = bytes.indexOf(NEWLINE, from);
      }
      to = to < 0 ? bytes.length : to;
      yield* bytes.toString('latin1', from, to).split('\n');
    }
  }
  const casesFor = (shape, seed, count) => {
    const make = () => ask('cases', { shape, seed, count, verdicts: '' });
    if (count > MOST_KEPT) {
      return make();
    }
    const key = `${seed} ${count} ${shape}`;
    if (!made.has(key)) {
      made.set(key, make());
    }
    return made.get(key);
  };

  const property = (...args) => {
    const check = args.pop();
    return { all: all(args), check, isAsync: false };
  };
  const FALSE = new Error('The property returned false');
  const describe = (error, index, args, seed) => {
    const failure = new Error(
      `Property failed on case ${index + 1}: ${inspect(args, {
        depth: 6
      })}\nTo run it again: { seed: ${seed} }\n${error?.message ?? error}`
    );
    const trace = String(error?.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at /.test(line));
    if (trace.length && error !== FALSE) {
      failure.stack = [failure, ...trace].join('\n');
    }
    failure.cause = error;
    return failure;
  };

  function* search({ all: parts }, given) {
    const {
      seed: wanted = explore() ? Math.floor(Math.random() * WORD) : 1,
      numRuns = 100,
      examples = []
    } = { ...shared, ...given };
    for (const [index, example] of examples.entries()) {
      const error = yield example;
      if (error) {
        throw describe(error, index, example, wanted);
      }
    }
    const shape = JSON.stringify(parts.shape);
    const seed = wanted >>> 0;
    let index = -1;
    for (const line of linesOf(casesFor(shape, seed, numRuns))) {
      index += 1;
      let error = yield parts.build(JSON.parse(line));
      if (error) {
        let args = parts.build(JSON.parse(line));
        let verdicts = '';
        while (shrinks()) {
          const [next] = linesOf(
            ask('smaller', {
              shape,
              seed: seed + index,
              count: SHRINK_TRIES,
              verdicts
            })
          );
          if (next.startsWith('=')) {
            args = parts.build(JSON.parse(next.slice(1)));
            break;
          }
          const smaller = fitting(() => parts.build(JSON.parse(next)));
          const still = smaller && (yield smaller);
          verdicts += still ? 'F' : 'P';
          error = still ?? error;
        }
        throw describe(error, index, args, seed);
      }
    }
  }

  const fitting = (build) => {
    try {
      return build();
    } catch (error) {
      if (error === UNFIT) {
        return undefined;
      }
      throw error;
    }
  };

  const failureOf = (caught) =>
    caught === SKIPPED ? undefined : caught ?? new Error('Empty failure');
  const sample = (of, given) => {
    const { numRuns = 10, seed = 1 } =
      typeof given === 'number' ? { numRuns: given } : given ?? {};
    const lines = linesOf(casesFor(JSON.stringify(of.shape), seed >>> 0, numRuns));
    return Array.from(lines, (line) => of.build(JSON.parse(line)));
  };

  const forgetShared = () => {
    for (const name of Object.keys(shared)) {
      delete shared[name];
    }
  };

  const assert = (tested, parameters) => {
    const steps = search(tested, parameters);
    if (tested.isAsync) {
      return (async () => {
        for (let step = steps.next(); !step.done; ) {
          let error;
          try {
            error = (await tested.check(...step.value)) === false && FALSE;
          } catch (caught) {
            error = failureOf(caught);
          }
          step = steps.next(error || undefined);
        }
      })();
    }
    for (let step = steps.next(); !step.done; ) {
      let error;
      try {
        error = tested.check(...step.value) === false && FALSE;
      } catch (caught) {
        error = failureOf(caught);
      }
      step = steps.next(error || undefined);
    }
    return undefined;
  };

  return Object.assign(Object.create(strict('fc.')), generators, {
    pre: (fits) => {
      if (!fits) {
        throw SKIPPED;
      }
    },
    sample,
    configureGlobal: (parameters) => {
      forgetShared();
      Object.assign(shared, parameters);
    },
    readConfigureGlobal: () => ({ ...shared }),
    resetConfigureGlobal: forgetShared,
    property,
    asyncProperty: (...args) => ({ ...property(...args), isAsync: true }),
    assert
  });
};
