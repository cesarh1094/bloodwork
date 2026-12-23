import { resolve } from 'node:path';
import { loadEnv } from 'vite';
import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import { shared } from './vitest.shared';

process.env.SHOP_COUNTRY = 'NL';

export default mergeConfig(
  shared,
  defineConfig(({ mode }) => ({
    define: { home: JSON.stringify(loadEnv(mode, '/').HOME) },
    resolve: { alias: { '~shop': resolve(__dirname, 'src/shop.ts') } },
    test: {
      exclude: [...configDefaults.exclude, '**/*.slow.test.ts'],
      setupFiles: ['./test/setup.ts'],
      testTimeout: 1234
    }
  }))({ mode: 'test', command: 'serve' })
);
