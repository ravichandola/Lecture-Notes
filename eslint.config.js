// ESLint flat config. Formatting is Prettier's job; eslint-config-prettier turns off rules that would clash.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'output/',
      'coverage/',
      '.claude/',
      'node_modules/',
      'src/admin-console/backend/database/',
      'tests/unit/fixtures/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {...globals.browser, ...globals.node, ...globals.webextensions},
    },
    linterOptions: {reportUnusedDisableDirectives: 'error'},
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none'},
      ],
      eqeqeq: ['error', 'always', {null: 'ignore'}],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  {
    // The two classic rules of hooks. The React Compiler rules (refs, purity, set-state-in-effect, immutability)
    // stay off: this app does not use the compiler, and they flag deliberate patterns such as latest-value refs.
    files: ['src/**/*.tsx', 'src/**/*.ts'],
    plugins: {'react-hooks': reactHooks},
    rules: {'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error'},
  },
  {
    // Classic scripts loaded with a plain <script> tag before the app (no modules), written for older browsers.
    files: ['src/admin-console/ui/js/theme.js', 'src/shared/design-system/select.js'],
    languageOptions: {sourceType: 'script'},
    rules: {'no-var': 'off'},
  },
  prettier,
);
