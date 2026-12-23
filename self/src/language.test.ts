import { pay } from 'payments';
import Clock, { tick, ticks } from '@/clock.js';
import * as clock from './clock';
import { join } from 'node:path';

enum Size {
  Small,
  Large = 5,
  Huge
}

describe('the language', () => {
  it('runs the setup file first', () => {
    expect((globalThis as Record<string, unknown>).fromSetup).toBe(true);
  });

  it('swaps a package for a file', () => {
    expect(pay()).toBe('pretend');
  });

  it('sees an export change', () => {
    const before = ticks;
    tick();
    expect(ticks).toBe(before + 1);
    expect(clock.ticks).toBe(ticks);
  });

  it('keeps constructor fields', () => {
    expect(new Clock(new Date(0), 'a')).toMatchObject({ label: 'a' });
  });

  it('builds enums both ways', () => {
    expect([Size.Huge, Size[6]]).toEqual([6, 'Huge']);
  });

  it('reads names from import.meta and import()', async () => {
    expect(__filename).toBe(join(__dirname, 'language.test.ts'));
    expect((await import('./clock')).default).toBe(Clock);
  });
});
