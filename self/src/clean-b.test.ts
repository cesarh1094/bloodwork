import fc from 'fast-check';

const matchers = expect as unknown as Record<string, unknown>;
const added = Object.keys(matchers).includes('toBeLeft');
expect.extend({
  toBeLeft: (value: unknown) => ({ pass: value === 'left', message: () => 'It is not left' })
});
const settings = fc.readConfigureGlobal();
fc.configureGlobal({ numRuns: 7 });

it('sees no matcher of the other file, and leaves one', () => {
  expect(added).toBe(false);
  (expect('left') as unknown as { toBeLeft(): void }).toBeLeft();
});

it('sees no fast-check settings of the other file, and leaves some', () => {
  expect(settings).toEqual({});
  let runs = 0;
  fc.assert(fc.property(fc.integer(), () => void (runs += 1)));
  expect(runs).toBe(7);
});

it('keeps the matchers of a file that loads once', () => {
  (expect('kept') as unknown as { toBeKept(): void }).toBeKept();
});
