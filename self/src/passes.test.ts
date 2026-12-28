import { one } from './loud';
import { Animal, rate } from './quiet';
import * as quiet from './quiet';
import * as owner from './quiet/owner';
import { label } from './quiet/stars';
import * as stars from './quiet/stars';

declare global {
  var loaded: string[] | undefined;
}
const early = globalThis.loaded;

describe('an index that passes on names', () => {
  it('loads what is used before the tests start, and nothing else', () => {
    expect(rate).toBe(5);
    expect(early).toEqual(['two', 'rate', 'late']);
  });

  it('loads only what is used of `import * as` too', () => {
    expect(quiet.twice(2)).toBe(4);
  });

  it('loads all of it for a function that gets it as `this`', () => {
    expect(early).toContain('late');
    expect(owner.ownLabel()).toBe('late');
  });

  it('may have files that need each other', () => {
    const dog = new Animal().friend();
    expect(dog).toBeInstanceOf(Animal);
    expect(dog.says).toBe('woof');
  });

  it('loads everything where a package does not say it may wait', () => {
    expect(one).toBe(1);
    expect(early).toContain('two');
  });

  it('finds the one file behind `export *` that has a name', () => {
    expect(label).toBe('label');
    expect(stars.twice(2)).toBe(4);
  });

  it('loads every file behind `export *` for who asks for all of it, and stays whole when one fails', () => {
    for (const _ of [1, 2]) {
      expect(() => jest.requireActual('./quiet/stars')).toThrow('Nobody asked for this file');
    }
    expect(stars.twice(3)).toBe(6);
  });

  it('asks a mock behind `export *` which names it has', () => {
    jest.resetModules();
    jest.doMock('./quiet/label', () => ({ other: 'mocked' }));
    jest.dontMock('./quiet/rate');
    expect(jest.requireActual('./quiet/both')).toMatchObject({ other: 'mocked', word: 'mocked' });
    jest.dontMock('./quiet/label');
  });

  it('fails when somebody asks for a file that cannot load', async () => {
    expect(() => jest.requireActual('./quiet')).toThrow('Nobody asked for this file');
    await expect(import('./quiet')).rejects.toThrow('Nobody asked for this file');
  });

  it('gives all names to who asks for the whole file', async () => {
    jest.resetModules();
    globalThis.loaded = [];
    const whole = await import('./quiet/whole');
    expect(globalThis.loaded).toEqual(['rate']);
    expect(Object.keys(whole)).toEqual(['label', 'twice']);
  });

  it('gives a mock instead of the file behind a name', () => {
    jest.resetModules();
    globalThis.loaded = [];
    jest.doMock('./quiet/rate', () => ({ twice: () => 'mocked' }));
    expect(jest.requireActual('./quiet/whole').twice(1)).toBe('mocked');
    expect(globalThis.loaded).toEqual([]);
  });

  it('can be mocked itself, or in part', () => {
    jest.resetModules();
    jest.dontMock('./quiet/rate');
    jest.doMock('./quiet/whole', () => ({ ...jest.requireActual('./quiet/whole'), label: 'other' }));
    const { label, twice } = jest.requireMock('./quiet/whole');
    expect([label, twice(2)]).toEqual(['other', 4]);
    expect(jest.createMockFromModule<typeof import('./quiet/whole')>('./quiet/whole').twice(1)).toBe(undefined);
  });
});
