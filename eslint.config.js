// ESLint 9 (flat config) para el proyecto. Configuración conservadora:
// no se auto-corrige nada en CI; sirve para detectar problemas y obtener
// estilo consistente vía Prettier.
//
// Requiere instalar las dependencias de lint antes de usar:
//   npm i -D eslint @eslint/js typescript-eslint eslint-plugin-react-hooks \
//     eslint-config-prettier prettier
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist/**', 'build/**', 'node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'off', // el proyecto usa `any` de forma intencional
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
  eslintConfigPrettier
);
