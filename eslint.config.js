import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['tracks/**'] },
  {
    ...js.configs.recommended,
    files: ['src/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    ...js.configs.recommended,
    files: ['public/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
]
