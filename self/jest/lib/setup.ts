expect.extend({
  toBeOpen: (value: unknown) => ({ pass: value === 'open', message: () => 'It is closed' })
});
