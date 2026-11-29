import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import hooks from 'eslint-plugin-react-hooks';

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.expo/**',
      'app/dist-ios/**',
      '**/test-results/**',
      '**/playwright-report/**',
      '.ai/**',
      'spikes/sealing/.venv/**',
      'spikes/sealing/output/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['app/**/*.tsx'],
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-require-imports': [
        'error',
        { allow: ['\\.ttf$'] },
      ],
    },
  },
  {
    files: ['app/src/platform/*.native.ts', 'app/src/platform/*.native.tsx'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['app/metro.config.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  prettier,
);
