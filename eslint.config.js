import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  { ignores: ['**/dist/**', '**/coverage/**', '.npm-cache/**', '.local/**', 'server/uploads/**'] },
  { ...js.configs.recommended, files: ['**/*.{js,jsx}'] },
  {
    files: ['eslint.config.js', 'client/vite.config.js', 'server/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    ...reactHooks.configs.flat.recommended,
    files: ['client/src/**/*.{js,jsx}'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
];
