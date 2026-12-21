import { builtinModules } from 'node:module';

import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Core runs unchanged in the Electron main process and in Hermes, so it may not import anything
// tied to one platform. See docs/adr/002-monorepo-and-core-boundary.md.
const platformImports = [
  'node:*',
  'electron',
  'electron/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'react-native',
  'react-native/*',
  'react-native-*',
  'expo',
  'expo/*',
  'expo-*',
  '@expo/*',
];

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.expo/**',
      'coverage/**',
      'spikes/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/core/src/testing/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: builtinModules.map((name) => ({
            name,
            message: 'Core may not import Node modules; inject the capability from the app.',
          })),
          patterns: [
            {
              group: platformImports,
              message: 'Core may not import platform modules; inject the capability from the app.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // Injected into web pages as text: classic scripts with browser globals.
    files: [
      'packages/core/src/capture/extract-script.js',
      'packages/core/src/capture/outline-script.js',
      'packages/core/src/testing/page-probe.js',
    ],
    languageOptions: { globals: globals.browser, sourceType: 'script' },
  },
  prettier,
);
