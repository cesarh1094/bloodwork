export const half = (n: number) => (n % 2 === 0 ? n / 2 : (n - 1) / 2);

/** Only few cases come here. */
export const rare = (n: number) => {
  if (n > 950) {
    return n - 950;
  }
  return 0;
};

const seen: number[] = [];
export const remember = (n: number) => {
  if (n > 500) {
    seen.push(n);
  }
  return seen.length;
};

export const start = (n: number) => (n < 0 ? 0 : n);
export const inner = (n: number) => (n > 10 ? 10 : n);
export const example = (n: number) => (n === -7 ? 'seven' : 'none');
