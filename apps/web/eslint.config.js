import base from '@ope/config/eslint';
import i18next from 'eslint-plugin-i18next';

export default [
  ...base,
  {
    // Every user-facing string goes through next-intl (see docs/PLAN.md, "Rules for every UI phase").
    files: ['src/**/*.tsx'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': ['error', { mode: 'jsx-text-only' }],
    },
  },
];
