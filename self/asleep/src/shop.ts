/** All of this runs once, while the file loads, except the function in it. */
export const shop = {
  name: 'corner' + ' shop',
  seats: 4 * 5,
  isOpen: true,
  days: ['mon', 'tue'],
  greet(guest: string) {
    return `${guest}, welcome`;
  }
};

export const twice = (value: number) => value * 2;
