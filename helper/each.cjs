const { format, inspect } = require('node:util');

const PLACEHOLDER = /%[sdifjoOp]/;
const valueAt = (row, path) =>
  path.split('.').reduce((value, key) => value?.[key], row);

/** `each` for a list of rows: one test per row, with the row in its title. */
function titleOf(title, row, index) {
  const plain = title.replace(/%%/g, '\0');
  const isRecord =
    !Array.isArray(row) && row !== null && typeof row === 'object';
  if (isRecord && !PLACEHOLDER.test(plain) && !plain.includes('%#')) {
    return plain
      .replace(/\$#/g, index)
      .replace(/\$([\w.]+)/g, (_, path) => {
        const value = valueAt(row, path);
        return typeof value === 'string' ? value : inspect(value, { depth: 1 });
      })
      .replace(/\0/g, '%');
  }
  let out = plain.replace('%#', index);
  for (const value of Array.isArray(row) ? row : [row]) {
    const [found] = PLACEHOLDER.exec(out) ?? [];
    if (!found) {
      break;
    }
    const text =
      found === '%p' ? inspect(value, { depth: 1 }) : format(found, value);
    out = out.replace(found, () => text.replace(/%/g, '\0'));
  }
  return out.replace(/\0/g, '%');
}

/** Rows written as a table in backticks: names first, then one value per name. */
function fromTable([heading, ...rest], values) {
  const names = heading.split('\n').find((line) => line.trim());
  const keys = names.split('|').map((name) => name.trim());
  if (!rest.length || values.length % keys.length) {
    throw new Error('Each row of the table needs one value per name');
  }
  return Array.from({ length: values.length / keys.length }, (_, row) =>
    Object.fromEntries(
      keys.map((key, i) => [key, values[row * keys.length + i]])
    )
  );
}

module.exports = (register) => (given, ...values) => (title, run, timeout) => {
  const rows = given.raw ? fromTable(given, values) : given;
  const listed = rows.every(Array.isArray);
  rows.forEach((row, index) => {
    const args = listed ? row : [row];
    register(
      titleOf(title, row, index),
      run.length > args.length
        ? (done) => run(...args, done)
        : () => run(...args),
      timeout
    );
  });
};
