// Revisión del código (solo desarrollo, no va en el HTML): npx eslint src
import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser, __VERSION__: 'readonly' } },
    rules: {
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
      'no-shadow': 'error',
      'no-use-before-define': ['error', { functions: false, classes: true, variables: false }], // las constantes de módulo se usan dentro de funciones
      'prefer-const': 'error',
      'no-var': 'error',
      eqeqeq: ['error', 'smart'],
      'no-implicit-globals': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  { files: ['src/trabajador.js', 'src/**/trabajador*.js'], languageOptions: { globals: { ...globals.worker } } },
];
