import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** CommonJS globals are not available in the ES module scripts. */
const noCommonJs = {
	exports: 'off',
	module: 'off',
	require: 'off',
	__dirname: 'off',
	__filename: 'off'
};

export default tseslint.config(
	{
		ignores: ['src/core/vendors/', '**/src/php/**', 'build/', 'node_modules/']
	},
	js.configs.recommended,
	tseslint.configs.recommended,
	{
		languageOptions: {
			ecmaVersion: 'latest',
			sourceType: 'module'
		},
		plugins: {
			'@stylistic': stylistic
		},
		rules: {
			'no-var': 'warn',
			'no-dupe-class-members': 'error',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-namespace': 'off',
			'@typescript-eslint/no-this-alias': 'off',
			'@typescript-eslint/no-empty-function': 'off',
			'@stylistic/indent': ['error', 'tab', { SwitchCase: 1 }],
			'@stylistic/quotes': ['error', 'single'],
			'@stylistic/semi': ['error', 'always']
		}
	},
	{
		/* Front-end code runs in the browser, bundled by webpack */
		files: ['src/core/**/*.ts'],
		languageOptions: {
			globals: { ...globals.browser, ...globals.node, ...globals.es2021 }
		}
	},
	{
		/* Build and dev scripts and the JS tests are Node ES modules */
		files: ['scripts/**/*.js', 'tests/js/**/*.js'],
		languageOptions: {
			globals: { ...globals.node, ...globals.es2021, ...noCommonJs }
		}
	},
	{
		/* These also contain code that runs inside the page */
		files: ['scripts/dev/client.js', 'tests/js/gallery.test.js'],
		languageOptions: {
			globals: { ...globals.browser }
		}
	}
);
