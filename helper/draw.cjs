const WORDS = 32;
const BIG = 2 ** 32;

/** Spreads a word over all 32 bits. */
function scramble(word) {
  let mixed = Math.imul(word ^ (word >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** Draws from a shape that is only known while a test runs. `words` come from Blood, and zeros draw the
 * smallest value, so Blood can still make a failing case smaller. */
function draw(shape, words, salt = 0) {
  let at = 0;
  const next = () => {
    const word = words[at % WORDS];
    const turn = at + salt;
    at += 1;
    if (word === 0 || turn < WORDS) {
      return word;
    }
    return scramble(word ^ Math.imul(turn, 0x9e3779b1));
  };
  const upTo = (most) => {
    if (most < BIG) {
      return BigInt(Math.floor((next() / BIG) * (most + 1)));
    }
    const wide = (BigInt(next()) << 32n) + BigInt(next());
    return (wide * (BigInt(most) + 1n)) >> 64n;
  };
  const kinds = {
    whole({ min, max }) {
      const value = BigInt(Math.max(min, Math.min(max, 0))) + upTo(max - min);
      return Number(value > max ? value - BigInt(max) + BigInt(min) - 1n : value);
    },
    flag: () => upTo(1) === 1n,
    pick: ({ count }) => Number(upTo(count - 1)),
    same: () => 0,
    list: ({ min, max, of }) =>
      Array.from({ length: min + Number(upTo(max - min)) }, () => one(of)),
    all: ({ of }) => of.map(one),
    one({ of }) {
      const choice = Number(upTo(of.length - 1));
      return [choice, one(of[choice])];
    }
  };
  const one = (part) => kinds[part.kind](part);
  return one(shape);
}

module.exports = { WORDS, draw, scramble };
