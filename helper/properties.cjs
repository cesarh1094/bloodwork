const { spawnSync } = require('node:child_process');
const { inspect } = require('node:util');
const { WORDS, Drawn, Words, scramble, skipper } = require('./draw.cjs');
const strict = require('./strict.cjs');

/** Taken now, so `trace.cjs` sees only what the tests ask for. */
const { env } = process;

const SHRINK_TRIES = 256;
/** A filter runs here, not in Blood, so each filtered value comes with spares. */
const SPARES = 24;
/** More cases than this are made again when they are needed again. */
const MOST_KEPT = 10_000;
const SKIPPED = new Error('This case does not count');
const UNFIT = new Error(`A filter refused ${SPARES} values in a row`);

/** `shape` tells Blood what to draw. `read` turns what Blood drew into the test's own value. */
const methods = Object.assign(Object.create(strict('arbitrary.')), {
  noShrink() {
    return this;
  }
});
const arbitrary = (shape, read) => ({
  __proto__: methods,
  shape,
  read,
  map: (change) => arbitrary(shape, (from) => change(read(from))),
  chain: (change) =>
    all([{ shape, read }, words()]).map(([value, drawn]) =>
      change(value).read(new Words(drawn))
    ),
  filter: (keep) => {
    const skip = skipper(shape);
    return arbitrary({ kind: 'list', min: SPARES, max: SPARES, of: shape }, (from) => {
      from.whole(SPARES, SPARES);
      for (let left = SPARES - 1; left >= 0; left -= 1) {
        const value = read(from);
        if (keep(value)) {
          skip(from, left);
          return value;
        }
      }
      throw UNFIT;
    });
  }
});
const whole = (min, max) =>
  arbitrary({ kind: 'whole', min, max }, (from) => from.whole(min, max));
const all = (parts) =>
  arbitrary({ kind: 'all', of: parts.map(({ shape }) => shape) }, (from) =>
    parts.map(({ read }) => read(from))
  );

const oneOf = (parts) =>
  arbitrary({ kind: 'one', of: parts.map(({ shape }) => shape) }, (from) =>
    parts[from.whole(0, parts.length - 1)].read(from)
  );
const listOf = ({ shape, read }, min, max) =>
  arbitrary({ kind: 'list', min, max, of: shape }, (from) => {
    const length = from.whole(min, max);
    const list = [];
    while (list.length < length) {
      list.push(read(from));
    }
    return list;
  });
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
  const given = max + SPARES;
  const skip = skipper(of.shape);
  return arbitrary(all([whole(min, max), listOf(of, given, given)]).shape, (from) => {
    const length = from.whole(min, max);
    from.whole(given, given);
    const kept = [];
    const keys = [];
    let left = given;
    for (; left > 0 && kept.length < length; left -= 1) {
      const value = of.read(from);
      const key = selector(value);
      if (!keys.some((other) => same(other, key))) {
        kept.push(value);
        keys.push(key);
      }
    }
    if (kept.length < min) {
      throw UNFIT;
    }
    skip(from, left);
    return kept;
  });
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
        known.set(key, of.read(new Words(drawn, salt)));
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
  boolean: () => arbitrary({ kind: 'flag' }, (from) => from.whole(0, 1) === 1),
  constant: (value) => arbitrary({ kind: 'same' }, () => value),
  constantFrom: (...values) =>
    arbitrary({ kind: 'pick', count: values.length }, (from) =>
      values[from.whole(0, values.length - 1)]
    ),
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
module.exports = function createProperties({ blood, shared, shrinks, explore, casesOf }) {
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
    const cases = casesOf(examples.length + numRuns);
    for (const [index, example] of examples.entries()) {
      if (!cases.isWanted(index)) {
        continue;
      }
      cases.start(index);
      const error = yield example;
      cases.end();
      if (error) {
        cases.failed(index);
        throw describe(error, index, example, wanted);
      }
    }
    const shape = JSON.stringify(parts.shape);
    const seed = wanted >>> 0;
    const from = new Drawn(casesFor(shape, seed, numRuns));
    const skip = skipper(parts.shape);
    for (let index = 0; index < numRuns; index += 1) {
      const which = examples.length + index;
      if (!cases.isWanted(which)) {
        skip(from, 1);
        continue;
      }
      const { at } = from;
      cases.start(which);
      let error = yield parts.read(from);
      cases.end();
      if (error) {
        cases.failed(which);
        from.at = at;
        let args = parts.read(from);
        let verdicts = '';
        while (shrinks()) {
          const next = ask('smaller', {
            shape,
            seed: seed + index,
            count: SHRINK_TRIES,
            verdicts
          });
          if (next.at(-1) === 1) {
            args = parts.read(new Drawn(next));
            break;
          }
          const smaller = fitting(() => parts.read(new Drawn(next)));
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
    const from = new Drawn(casesFor(JSON.stringify(of.shape), seed >>> 0, numRuns));
    return Array.from({ length: numRuns }, () => of.read(from));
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
