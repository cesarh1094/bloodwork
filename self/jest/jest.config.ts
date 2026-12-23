import type { Config } from 'jest';

const config = async (): Promise<Config> => ({
  roots: ['<rootDir>/spec'],
  testMatch: ['**/?(*.)check.ts', '**/*.test.ts'],
  testPathIgnorePatterns: ['left-out'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/lib/$1', '\\.css$': 'identity-obj-proxy' },
  setupFilesAfterEnv: ['<rootDir>/lib/setup.ts'],
  clearMocks: true
});

export default config;
