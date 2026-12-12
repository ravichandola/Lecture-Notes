import { fileURLToPath } from 'node:url';

// The unpacked extension that `npm run build` writes. The e2e tests load this folder in Chromium.
export const EXT_DIR = fileURLToPath(new URL('../../dist/extension', import.meta.url));
