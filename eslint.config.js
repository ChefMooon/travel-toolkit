import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'dist/', 'dist-ssr/', '.claude/', '.scratch/', '.tanstack/', '.wrangler/', '.playwright-cli/',
    // Plan working files (screenshots, scratch scripts) are not project code.
    'docs/plans/**',
    // Generated files (see AGENTS.md). public/brand/*.png is not lintable.
    'src/routeTree.gen.ts',
    'src/features/forecast/forecastEvents.ts',
    'src/features/trip/airports.generated.ts',
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  { files: ['**/*.{js,mjs,ts,tsx}'], extends: [js.configs.recommended] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true,
      }],
      '@typescript-eslint/triple-slash-reference': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
    languageOptions: { globals: globals.browser },
  },
  { files: ['src/**/*.test.{ts,tsx}'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
  { files: ['*.config.{js,ts}', 'vitest.setup.ts', 'scripts/**/*.mjs'], languageOptions: { globals: globals.node } },
  // Playwright scripts run page.evaluate callbacks in the browser.
  { files: ['scripts/{capture-readme-screenshots,verify-*}.mjs'], languageOptions: { globals: globals.browser } },
);
