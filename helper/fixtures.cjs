/** Values a test asks for by name: `test.extend({ page: async ({}, use) => .. })`. */
const OPTIONS = ['auto', 'scope', 'injected'];
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isOptions = (value) =>
  isObject(value) && OPTIONS.some((key) => key in value);
const asked = Symbol('asked');

/** The names in `({ page, user: me }) => ..`, read from the function itself. */
function namesIn(work, position = 0) {
  const [from, at] = work[asked] ?? [work, position];
  const text = String(from).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const parts = [''];
  let depth = 0;
  for (const c of text.slice(text.indexOf('(') + 1)) {
    if ('([{'.includes(c)) {
      depth += 1;
    } else if (')]}'.includes(c)) {
      depth -= 1;
    }
    if (depth < 0) {
      break;
    }
    if (c === ',' && depth === 0) {
      parts.push('');
    } else {
      parts[parts.length - 1] += c;
    }
  }
  const part = (parts[at] ?? '').trim();
  if (!part.startsWith('{')) {
    return undefined;
  }
  let level = 0;
  let names = '';
  for (const c of part.slice(1, part.lastIndexOf('}'))) {
    level -= ')]}'.includes(c) ? 1 : 0;
    names += level ? '' : c;
    level += '([{'.includes(c) ? 1 : 0;
  }
  return names
    .split(',')
    .map((name) => name.replace(/[:=][\s\S]*/, '').trim())
    .filter(Boolean);
}

/** `extend('page', options?, value)` says the same as `extend({ page: value })`. */
function given(first, second, third) {
  if (typeof first !== 'string') {
    return first;
  }
  const alone = third === undefined;
  const options = alone && !isOptions(second) ? undefined : second;
  const value = alone ? (options ? {} : second) : third;
  if (typeof value !== 'function') {
    return { [first]: options ? [value, options] : value };
  }
  const work = async (context, use) => {
    let cleanup;
    await use(
      await value(context, {
        onCleanup: (run) => {
          cleanup = run;
        }
      })
    );
    await cleanup?.();
  };
  work[asked] = [value, 0];
  return { [first]: options ? [work, options] : work };
}

function parse(known, more) {
  const all = new Map(known);
  for (const [name, item] of Object.entries(more)) {
    const [value, options] =
      Array.isArray(item) && isOptions(item[1]) ? item : [item, undefined];
    const parent = all.get(name);
    all.set(name, {
      name,
      value,
      parent,
      auto: options?.auto ?? parent?.auto ?? false,
      scope: options?.scope ?? parent?.scope ?? 'test'
    });
  }
  return all;
}

class Fixtures {
  constructor(known = new Map()) {
    this.known = known;
    this.inBlock = new Map();
    this.shared = new Map();
  }

  extend(...args) {
    return new Fixtures(parse(this.known, given(...args)));
  }

  override(block, ...args) {
    const next = parse(this.at(block), given(...args));
    if (block.parent) {
      this.inBlock.set(block, next);
    } else {
      this.known = next;
    }
  }

  at(block) {
    for (let node = block; node; node = node.parent) {
      if (this.inBlock.has(node)) {
        return this.inBlock.get(node);
      }
    }
    return this.known;
  }
}

/** Starts a fixture. It ends when its cleanup runs, after the code behind `use`. */
async function start({ name, value }, context, cleanups) {
  if (typeof value !== 'function') {
    return value;
  }
  let finish;
  const held = new Promise((done) => {
    finish = done;
  });
  return new Promise((ready, fail) => {
    let used = false;
    const running = (async () =>
      value(context, async (result) => {
        used = true;
        ready(result);
        await held;
      }))();
    running.then(
      () =>
        used || fail(new Error(`Fixture "${name}" returned without calling "use"`)),
      (error) => used || fail(error)
    );
    cleanups.push(async () => {
      finish();
      if (used) {
        await running;
      }
    });
  });
}

/** Puts the fixtures `work` asks for into the test's context. */
async function prepare(work, { fixtures, block, context, made, cleanups, lateCleanups }) {
  const known = fixtures.at(block);
  if (!known.size) {
    return;
  }
  const make = async (fixture, asking) => {
    if (asking.includes(fixture)) {
      throw new Error(`Fixture "${fixture.name}" needs itself`);
    }
    const late = fixture.scope !== 'test';
    const store = late ? fixtures.shared : made;
    if (!store.has(fixture)) {
      const names = typeof fixture.value === 'function' ? namesIn(fixture.value) ?? [] : [];
      const inputs = {};
      for (const name of names) {
        const next = name === fixture.name ? fixture.parent : known.get(name);
        inputs[name] = next ? await make(next, [...asking, fixture]) : context[name];
      }
      if (late) {
        lateCleanups.push(() => store.delete(fixture));
      }
      const seen = Object.assign(Object.create(context), inputs);
      store.set(fixture, start(fixture, seen, late ? lateCleanups : cleanups));
    }
    return store.get(fixture);
  };
  const names = namesIn(work) ?? [];
  for (const fixture of known.values()) {
    if (fixture.auto || names.includes(fixture.name)) {
      context[fixture.name] = await make(fixture, []);
    }
  }
}

module.exports = { Fixtures, asked, prepare };
