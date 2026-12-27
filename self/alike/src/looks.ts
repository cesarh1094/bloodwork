let reads = 0;
/** Reading `size` counts, so looking at it one more time would show. */
export const box = {
  get size() {
    reads += 1;
    return reads;
  }
};
export const readsOf = () => reads;
export const isBig = (it: { size: number }) => it.size > 100;

let turns = 0;
/** Turning it into a number counts. */
export const coin = {
  valueOf() {
    turns += 1;
    return 5;
  }
};
export const turnsOf = () => turns;
export const isMore = (a: any, b: any) => a > b;

/** Counts who asks for a method that looks built-in. */
export const shy = {
  asked: 0,
  includes(text: string) {
    this.asked += 1;
    return text === 'a';
  }
};
export const has = (list: any, text: string) => list.includes(text) && text !== '';

export const grade = (points: number, bonus?: number) => {
  if (points > 90 && bonus !== undefined) {
    return 'top';
  }
  if (!bonus) {
    return points >= 50 ? 'pass' : 'fail';
  }
  return points + bonus >= 50 ? 'pass' : 'fail';
};

export const clean = (name: string | undefined) =>
  (name ?? '').trim().toLowerCase().startsWith('x') ? 'x' : 'other';
