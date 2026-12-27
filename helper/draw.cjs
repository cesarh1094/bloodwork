const WORDS = 32;
const BYTE = 0x100;
const BIG = 2 ** 32;

/** Spreads a word over all 32 bits. */
function scramble(word) {
  let mixed = Math.imul(word ^ (word >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** Reads the numbers Blood wrote, in the same order. `write` in `src/shape.blood` picks the same sizes. */
class Drawn {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    this.at = 0;
  }
  whole(min, max) {
    const { at } = this;
    const span = max - min;
    if (span < BYTE) {
      this.at = at + 1;
      return min + this.bytes[at];
    }
    if (span < BIG) {
      this.at = at + 4;
      return min + this.view.getUint32(at, true);
    }
    this.at = at + 8;
    return this.view.getFloat64(at, true);
  }
  skip(size) {
    this.at += size;
  }
}

/** Draws from a shape that is only known while a test runs. `words` come from Blood, and zeros draw the
 * smallest value, so Blood can still make a failing case smaller. */
class Words {
  constructor(words, salt = 0) {
    this.words = words;
    this.salt = salt;
    this.at = 0;
  }
  next() {
    const word = this.words[this.at % WORDS];
    const turn = this.at + this.salt;
    this.at += 1;
    if (word === 0 || turn < WORDS) {
      return word;
    }
    return scramble(word ^ Math.imul(turn, 0x9e3779b1));
  }
  upTo(most) {
    if (most < BIG) {
      return BigInt(Math.floor((this.next() / BIG) * (most + 1)));
    }
    const wide = (BigInt(this.next()) << 32n) + BigInt(this.next());
    return (wide * (BigInt(most) + 1n)) >> 64n;
  }
  whole(min, max) {
    const value = BigInt(Math.max(min, Math.min(max, 0))) + this.upTo(max - min);
    return Number(value > max ? value - BigInt(max) + BigInt(min) - 1n : value);
  }
  skip() {}
}

const sizeOf = (min, max) => {
  if (max - min < BYTE) {
    return 1;
  }
  return max - min < BIG ? 4 : 8;
};
/** How many bytes a value of this shape takes, or NaN when that differs from value to value. */
const sizes = {
  whole: ({ min, max }) => sizeOf(min, max),
  flag: () => 1,
  pick: ({ count }) => sizeOf(0, count - 1),
  same: () => 0,
  list: ({ min, max, of }) =>
    min === max ? 1 + min * sizes[of.kind](of) : NaN,
  all: ({ of }) => of.reduce((sum, part) => sum + sizes[part.kind](part), 0),
  one: () => NaN
};

/** Makes what steps over some values of this shape. */
function skipper(shape) {
  const size = sizes[shape.kind](shape);
  if (size >= 0) {
    return (from, times) => from.skip(times * size);
  }
  const { kind, min, max, of } = shape;
  const inside = [of].flat().map(skipper);
  return (from, times) => {
    for (let i = 0; i < times; i += 1) {
      if (kind === 'list') {
        inside[0](from, from.whole(min, max));
      } else if (kind === 'one') {
        inside[from.whole(0, of.length - 1)](from, 1);
      } else {
        inside.forEach((skip) => skip(from, 1));
      }
    }
  };
}

module.exports = { WORDS, Drawn, Words, scramble, skipper };
