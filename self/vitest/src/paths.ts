import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

export const folder = __dirname;
export const isStrict = (function (this: unknown) {
  return this === undefined;
})();
export const separator: string = require('node:path').sep;
export { tick } from './clock';
