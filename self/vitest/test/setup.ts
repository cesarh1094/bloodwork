import { beforeEach } from 'vitest';

beforeEach(() => {
  (globalThis as { ready?: string }).ready = 'from the setup file';
});
