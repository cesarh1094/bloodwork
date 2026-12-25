it('may hold more than a process gets at first', () => {
  const held = Array.from({ length: 210 }, (_, at) => new Array(1_000_000).fill(at + 0.5));
  expect(held).toHaveLength(210);
});
