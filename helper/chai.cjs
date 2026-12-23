/** Checks that read like a sentence: `expect(a).to.deep.equal(b)`. Vitest takes them from Chai. */
const FILLERS =
  'to be been is and has have with that which at of same but does still also';
const FLAGS = ['deep', 'nested', 'own', 'ordered', 'any', 'all'];
const missing = (value) => value === null || value === undefined;
const kindOf = (value) => {
  const own = value?.[Symbol.toStringTag];
  return typeof own === 'string'
    ? own.toLowerCase()
    : Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
};
const sizeOf = (value) => value?.size ?? value?.length;

module.exports = ({
  base,
  getter,
  method,
  judge,
  strictly,
  readPath,
  has,
  need
}) => {
  const word = (name, work) =>
    getter(name, function read() {
      work(this);
      return this;
    });
  for (const name of FILLERS.split(' ')) {
    word(name, () => undefined);
  }
  for (const name of FLAGS) {
    word(name, ({ flags }) => {
      flags[name] = true;
    });
  }
  const chaiEqual = (a, b) => strictly(a, b, []);
  const alike = ({ flags }) => (flags.deep ? chaiEqual : (a, b) => a === b);

  const states = {
    ok: Boolean,
    true: (a) => a === true,
    false: (a) => a === false,
    null: (a) => a === null,
    undefined: (a) => a === undefined,
    NaN: Number.isNaN,
    exist: (a) => !missing(a),
    finite: Number.isFinite,
    extensible: Object.isExtensible,
    sealed: Object.isSealed,
    frozen: Object.isFrozen,
    empty: (a) => {
      need(!missing(a) && typeof a !== 'function', '.empty needs a value');
      return (sizeOf(a) ?? Object.keys(a).length) === 0;
    }
  };
  states.exists = states.exist;
  for (const [name, check] of Object.entries(states)) {
    word(name, (self) => judge(self, name, check(self._obj), []));
  }

  /** The check, and this again, so `and` can follow. */
  const sentence = (names, check) => {
    for (const name of names.split(' ')) {
      method(name, (self, args) => {
        judge(self, name, check(self, ...args), args);
        return self;
      });
    }
  };
  const measured = ({ _obj, flags }) => (flags.length ? sizeOf(_obj) : _obj);
  const compare = (check) => (self, limit) => {
    const value = measured(self);
    need(
      typeof value === typeof limit || value instanceof Date,
      'This needs a number or a date'
    );
    return check(value, limit);
  };
  sentence('equal equals eq', (self, b) => alike(self)(self._obj, b));
  sentence('eql eqls', (self, b) => chaiEqual(self._obj, b));
  sentence('above gt greaterThan', compare((a, b) => a > b));
  sentence('least gte greaterThanOrEqual', compare((a, b) => a >= b));
  sentence('below lt lessThan', compare((a, b) => a < b));
  sentence('most lte lessThanOrEqual', compare((a, b) => a <= b));
  sentence('within', (self, low, high) => {
    const value = measured(self);
    return value >= low && value <= high;
  });
  sentence('instanceof instanceOf', (self, type) => self._obj instanceof type);
  sentence('match matches', ({ _obj }, pattern) => pattern.test(_obj));
  sentence('string', ({ _obj }, part) => _obj.includes(part));
  sentence('satisfy satisfies', ({ _obj }, test) => test(_obj));
  sentence('closeTo approximately', ({ _obj }, wanted, delta) => {
    need(typeof delta === 'number', '.closeTo needs a distance');
    return Math.abs(_obj - wanted) <= delta;
  });
  sentence('oneOf', (self, list) =>
    self.flags.contains
      ? list.some((item) => self._obj.includes(item))
      : list.some((item) => alike(self)(self._obj, item))
  );
  sentence('respondTo respondsTo', ({ _obj }, name) =>
    typeof (typeof _obj === 'function' ? _obj.prototype : _obj)?.[name] ===
    'function'
  );
  sentence('members', (self, list) => {
    const { contains, ordered } = self.flags;
    const same = alike(self);
    const left = [...self._obj];
    if (ordered) {
      return (
        (contains || left.length === list.length) &&
        list.every((item, i) => same(left[i], item))
      );
    }
    const all = list.every((item) => {
      const at = left.findIndex((other) => same(other, item));
      if (at !== -1 && !contains) {
        left.splice(at, 1);
      }
      return at !== -1;
    });
    return all && (contains || left.length === 0);
  });
  sentence('keys key', ({ _obj, flags }, ...given) => {
    const [first] = given;
    const list =
      given.length === 1 && typeof first === 'object'
        ? Array.isArray(first)
          ? first
          : Object.keys(first)
        : given;
    need(list.length, 'keys are needed');
    const isKeyed = _obj instanceof Map || _obj instanceof Set;
    const real = isKeyed ? [..._obj.keys()] : Reflect.ownKeys(_obj);
    const wanted = isKeyed ? list : list.map((key) => (typeof key === 'symbol' ? key : String(key)));
    const known = (key) => real.some((other) => chaiEqual(other, key));
    return flags.any
      ? wanted.some(known)
      : wanted.every(known) && (flags.contains || wanted.length === real.length);
  });

  for (const name of ['property', 'haveOwnProperty', 'ownProperty']) {
    method(name, (self, args) => {
      const [path, wanted] = args;
      const { _obj, flags } = self;
      need(!missing(_obj), '.property needs an object');
      const own = flags.own || name !== 'property';
      const found = flags.nested
        ? readPath(_obj, path)
        : {
            exists: own ? has(_obj, path) : path in Object(_obj),
            value: _obj[path]
          };
      const pass =
        found.exists && (args.length < 2 || alike(self)(found.value, wanted));
      judge(self, name, pass, args);
      self._obj = found.value;
      return self;
    });
  }

  /** Words that also stand alone: `.a('string')`, `.include(1)` and `.include.keys('b')`. */
  const both = (names, flag, check) => {
    for (const name of names.split(' ')) {
      getter(name, function read() {
        if (flag) {
          this.flags[flag] = true;
        }
        const self = this;
        const call = (...args) => {
          judge(self, name, check(self, ...args), args);
          return self;
        };
        const skip = new Set(Reflect.ownKeys(call));
        return new Proxy(call, {
          get(target, key) {
            if (skip.has(key) || !(key in base)) {
              return target[key];
            }
            const { value } = Object.getOwnPropertyDescriptor(base, key);
            return value ? value.bind(self) : Reflect.get(base, key, self);
          }
        });
      });
    }
  };
  both('a an', undefined, ({ _obj }, type) => {
    const wanted = type.toLowerCase();
    return wanted === 'function'
      ? typeof _obj === 'function'
      : kindOf(_obj) === wanted;
  });
  both('length lengthOf', 'length', ({ _obj }, wanted) => {
    need(!missing(sizeOf(_obj)), 'This needs a length');
    return sizeOf(_obj) === wanted;
  });
  both('include includes contain contains', 'contains', (self, item) => {
    const { _obj } = self;
    const same = alike(self);
    need(!missing(_obj), 'include needs a value to look in');
    if (typeof _obj === 'string') {
      return _obj.includes(item);
    }
    if (_obj instanceof Map || _obj instanceof Set || Array.isArray(_obj)) {
      return [..._obj.values()].some((other) => same(other, item));
    }
    return Object.keys(item).every(
      (key) => key in _obj && same(_obj[key], item[key])
    );
  });
};
