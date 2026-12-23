import { defineConfig } from 'vitest/config';

export const shared = defineConfig({
  resolve: { alias: [{ find: /^#src\/(.*)$/, replacement: new URL('./src/$1', import.meta.url).pathname }] },
  test: { env: { SHOP_NAME: 'corner' }, unstubGlobals: true }
});
