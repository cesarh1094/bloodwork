const fs = require('node:fs');
const { basename, dirname, join } = require('node:path');
const { parts } = require('./expect.cjs');

const nameOf = (value) =>
  (typeof value.constructor === 'function' && value.constructor.name) ||
  'Object';

function simple(value) {
  switch (typeof value) {
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'bigint':
      return `${value}n`;
    case 'string':
      return `"${value}"`;
    case 'function':
      return value._isMockFunction ? undefined : '[Function]';
    case 'symbol':
      return `Symbol(${value.description ?? ''})`;
    case 'object':
      break;
    default:
      return String(value);
  }
  if (value === null) {
    return 'null';
  }
  if (value instanceof Date) {
    return Number.isNaN(Number(value)) ? 'Date { NaN }' : value.toISOString();
  }
  if (value instanceof RegExp) {
    return String(value).replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');
  }
  if (value instanceof Error) {
    return `[${Error.prototype.toString.call(value)}]`;
  }
  return value instanceof WeakMap || value instanceof WeakSet
    ? `${nameOf(value)} {}`
    : undefined;
}

/** `Any<Number>`, `StringContaining "a"`. */
function writeLoose({ label, sample, toAsymmetricMatcher }, inside) {
  if (toAsymmetricMatcher) {
    return toAsymmetricMatcher(inside);
  }
  const name = label
    .replace(/^not\.(\w+)(Containing|Matching)$/, '$1Not$2')
    .replace(/^\w/, (first) => first.toUpperCase());
  if (name === 'Any') {
    return `Any<${sample.name}>`;
  }
  return sample === undefined ? name : `${name} ${inside(sample)}`;
}

/** Writes a value the way a snapshot has it. */
function write(value, indent, seen, serializers, plain) {
  const inner = `${indent}  `;
  const down = (child) => write(child, inner, [...seen, value], serializers);
  const own = plain ? undefined : serializers.find((one) => one.test(value));
  if (own) {
    const here = (child, _config, at = indent) =>
      write(child, at, [...seen, value], serializers, child === value);
    return own.serialize
      ? own.serialize(value, { indent: '  ' }, indent, seen.length, seen, here)
      : own.print(value, here, (text) => inner + text.replace(/\n/g, `\n${inner}`));
  }
  if (parts.isLoose(value)) {
    return writeLoose(value, (sample) =>
      write(sample, indent, [...seen, value], serializers)
    );
  }
  const short = simple(value);
  if (short !== undefined) {
    return short;
  }
  if (seen.includes(value)) {
    return '[Circular]';
  }
  const around = (open, lines, close) =>
    lines.length
      ? `${open}\n${lines.map((line) => `${inner}${line},\n`).join('')}${indent}${close}`
      : `${open}${close}`;
  if (value._isMockFunction) {
    const name = value.getMockName();
    const label = name === 'vi.fn()' ? '[MockFunction]' : `[MockFunction ${name}]`;
    const { calls, results } = value.mock;
    return calls.length
      ? around(`${label} {`, [`"calls": ${down(calls)}`, `"results": ${down(results)}`], '}')
      : label;
  }
  if (typeof value.toJSON === 'function') {
    return write(value.toJSON(), indent, [...seen, value], serializers);
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    const kind = nameOf(value);
    const list = Array.from(value, (child, at) => (at in value ? down(child) : ''));
    return around(kind === 'Array' ? '[' : `${kind} [`, list, ']');
  }
  if (value instanceof Map) {
    const lines = [...value].map(([key, item]) => `${down(key)} => ${down(item)}`);
    return around('Map {', lines, '}');
  }
  if (value instanceof Set) {
    return around('Set {', [...value].map(down), '}');
  }
  const kind = nameOf(value);
  const keys = [
    ...Object.keys(value).sort(),
    ...Object.getOwnPropertySymbols(value).filter((key) =>
      Object.prototype.propertyIsEnumerable.call(value, key)
    )
  ];
  const lines = keys.map((key) => `${down(key)}: ${down(value[key])}`);
  return around(kind === 'Object' ? '{' : `${kind} {`, lines, '}');
}

/** Drops the indentation of a snapshot written inside a test. */
function unindent(text) {
  const lines = text.split('\n');
  const [, space] = /^\n?([^\S\n]*)\S/m.exec(text) ?? [];
  const framed = lines.length > 2 && !lines[0].trim() && !lines.at(-1).trim();
  const inside = lines.slice(1, -1);
  if (!space || !framed || !inside.every((line) => !line || line.startsWith(space))) {
    return text;
  }
  return inside.map((line) => line.slice(space.length)).join('\n');
}

/** Compares with snapshots that exist. It never writes one: that stays with Vitest or Jest. */
module.exports = function createSnapshots({ root, runningTest, partly }) {
  const serializers = [];
  const stored = new Map();

  const load = (path) => {
    if (!stored.has(path)) {
      const file = join(dirname(path), '__snapshots__', `${basename(path)}.snap`);
      const found = {};
      if (fs.existsSync(file)) {
        // eslint-disable-next-line no-new-func
        new Function('exports', fs.readFileSync(file, 'utf8'))(found);
      }
      stored.set(path, found);
    }
    return stored.get(path);
  };

  function filled(value, wanted) {
    if (wanted === undefined) {
      return value;
    }
    parts.need(partly(value, wanted), 'The snapshot has other properties');
    const merge = (a, b) =>
      parts.isObject(b) && !parts.isLoose(b) && !Array.isArray(b)
        ? Object.fromEntries(
            [...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [
              key,
              key in b ? merge(a[key], b[key]) : a[key]
            ])
          )
        : b;
    return merge(value, wanted);
  }
  function compare(value, expected, message, where) {
    const text = write(value, '', [], serializers).replace(/\r\n?/g, '\n');
    if (expected === undefined) {
      throw new Error(`${where} has no snapshot yet. Let Vitest write it, bloodwork only compares.\nreceived ${text}`);
    }
    if (text.trim() !== expected.trim()) {
      throw new Error(`${message ? `${message}: ` : ''}Snapshot ${where} mismatched\nexpected ${expected.trim()}\nreceived ${text}`);
    }
  }
  const kept = (value, args, message) => {
    const [properties, hint] = typeof args[0] === 'string' ? [undefined, args[0]] : args;
    const { fullName, path, snapshots } = runningTest();
    const name = hint ? `${fullName} > ${hint}` : fullName;
    const count = (snapshots.get(name) ?? 0) + 1;
    snapshots.set(name, count);
    compare(filled(value, properties), load(join(root, path))[`${name} ${count}`], message, `\`${name} ${count}\``);
  };
  const inline = (value, args, message) => {
    const [properties, text] = typeof args[0] === 'string' ? [undefined, args[0]] : args;
    const expected = text === undefined ? undefined : unindent(text);
    compare(filled(value, properties), expected, message, 'in the test');
  };

  return {
    addSerializer: (one) => serializers.unshift(one),
    checks: {
      toMatchSnapshot: kept,
      matchSnapshot: kept,
      toMatchInlineSnapshot: inline,
      toThrowErrorMatchingSnapshot: kept,
      toThrowErrorMatchingInlineSnapshot: inline
    }
  };
};
