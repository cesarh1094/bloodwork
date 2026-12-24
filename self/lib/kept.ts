expect.extend({
  toBeKept: (value: unknown) => ({ pass: value === 'kept', message: () => 'It is not kept' })
});
