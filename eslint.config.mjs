// The two packages come from the core checkout named by ORBERAD_CORE: nothing is installed here.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const core = process.env.ORBERAD_CORE;
if (!core) throw new Error('set ORBERAD_CORE to a checkout of orberad with node_modules');
const req = createRequire(path.join(core, 'package.json'));
const load = async (name) => (await import(pathToFileURL(req.resolve(name)))).default;
const js = await load('@eslint/js');
const globals = await load('globals');

const rules = {
  'no-undef': 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-restricted-properties': ['error', { object: 'document', property: 'write' }],
  'no-restricted-syntax': [
    'error',
    { selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]' },
    { selector: "CallExpression[callee.property.name='insertAdjacentHTML']" },
  ],
  'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
};

export default [
  { ignores: ['node_modules/**', '.venv*/**', 'test-results/**', 'src/orberad_xr/static/vendor/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules,
  },
  {
    files: ['tests/js/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  // moved code, kept as it is: it has unused names, control characters in expressions and the like
  {
    files: ['src/orberad_xr/static/**/*.js', 'tests/js/**/*.mjs', 'tests/e2e/*.js'],
    rules: {
      'no-unused-vars': 'off',
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-constant-condition': 'off',
      'no-irregular-whitespace': 'off',
    },
  },
  // the headset mock swallows what a real browser would refuse
  { files: ['tests/e2e/xrmock.js', 'tests/e2e/xrroommock.js'], rules: { 'no-empty': 'off' } },
];
