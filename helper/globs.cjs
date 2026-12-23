const CLOSERS = { '(': ')', '{': '}' };

/** Splits at the marks that are in no bracket. */
function split(text, mark) {
  const parts = [''];
  let depth = 0;
  for (const letter of text) {
    if ('({'.includes(letter)) {
      depth += 1;
    } else if (')}'.includes(letter)) {
      depth -= 1;
    }
    if (letter === mark && depth === 0) {
      parts.push('');
    } else {
      parts[parts.length - 1] += letter;
    }
  }
  return parts;
}

function closing(glob, open) {
  let depth = 0;
  for (let at = open; at < glob.length; at += 1) {
    depth += glob[at] === glob[open] ? 1 : glob[at] === CLOSERS[glob[open]] ? -1 : 0;
    if (depth === 0) {
      return at;
    }
  }
  return -1;
}

/** A glob as the text of a pattern: `**`, `*`, `?`, `[ab]`, `{a,b}`, `?(a|b)`, `*(a)`, `+(a)`, `@(a)` and `!(a)`. */
function source(glob) {
  let out = '';
  for (let at = 0; at < glob.length; at += 1) {
    const letter = glob[at];
    const end = '?*+@!'.includes(letter) && glob[at + 1] === '(' ? closing(glob, at + 1) : -1;
    if (end > 0) {
      const inside = split(glob.slice(at + 2, end), '|').map(source).join('|');
      out += letter === '!' ? `(?:(?!(?:${inside})(?:[./]|$))[^/]*)` : `(?:${inside})${letter === '@' ? '' : letter}`;
      at = end;
    } else if (letter === '{' && closing(glob, at) > 0) {
      const close = closing(glob, at);
      out += `(?:${split(glob.slice(at + 1, close), ',').map(source).join('|')})`;
      at = close;
    } else if (glob.startsWith('**/', at)) {
      out += '(?:.*/)?';
      at += 2;
    } else if (glob.startsWith('**', at)) {
      out += '.*';
      at += 1;
    } else if (letter === '*') {
      out += '[^/]*';
    } else if (letter === '?') {
      out += '[^/]';
    } else if (letter === '[' && glob.indexOf(']', at) > 0) {
      const close = glob.indexOf(']', at);
      out += glob.slice(at, close + 1).replace('[!', '[^');
      at = close;
    } else {
      out += letter.replace(/[\\^$.|+()[\]{}]/, '\\$&');
    }
  }
  return out;
}

/** Whether a path, seen from the project folder, fits one of the globs. */
module.exports = (globs) => {
  const patterns = globs.map((glob) => new RegExp(`^${source(glob.replace(/^\.\//, ''))}$`));
  return (path) => patterns.some((pattern) => pattern.test(path));
};
