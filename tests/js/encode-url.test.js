import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(new URL('../../src/core/helpers/stringUtils.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, {
	compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;

const module = { exports: {} };
vm.runInNewContext(javascript, { module, exports: module.exports, encodeURI });
const { encodeUrl } = module.exports;

test('default mode passes raw URLs through encodeURI', () =>
{
	assert.equal(encodeUrl('/media/my photo.jpg'), '/media/my%20photo.jpg');
	assert.equal(encodeUrl('/media/100%.jpg'), '/media/100%25.jpg');
	assert.equal(encodeUrl('/media/äö.png'), '/media/%C3%A4%C3%B6.png');
});

test('every + is encoded in both modes', () =>
{
	assert.equal(encodeUrl('/x+y+z.mp4'), '/x%2By%2Bz.mp4');
	assert.equal(encodeUrl('/x+y+z.mp4', true), '/x%2By%2Bz.mp4');
});

test('encodeAll encodes every # and ?', () =>
{
	assert.equal(encodeUrl('/a#b#c.jpg', true), '/a%23b%23c.jpg');
	assert.equal(encodeUrl('/what?no?.webm', true), '/what%3Fno%3F.webm');
});

test('encodeAll does not double-encode server-encoded URLs', () =>
{
	assert.equal(encodeUrl('/a%23b%23c.jpg', true), '/a%23b%23c.jpg');
	assert.equal(encodeUrl('/what%3Fno%3F.webm', true), '/what%3Fno%3F.webm');
});
