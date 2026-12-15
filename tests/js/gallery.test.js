import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { startServer } from '../../scripts/dev/server.js';

// Generate real, seekable media without checking binary fixtures into the repository.
function audioFixture()
{
	const sampleRate = 8000, samples = sampleRate * 40;
	const wav = Buffer.alloc(44 + samples * 2);
	wav.write('RIFF', 0);
	wav.writeUInt32LE(wav.length - 8, 4);
	wav.write('WAVEfmt ', 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(sampleRate, 24);
	wav.writeUInt32LE(sampleRate * 2, 28);
	wav.writeUInt16LE(2, 32);
	wav.writeUInt16LE(16, 34);
	wav.write('data', 36);
	wav.writeUInt32LE(samples * 2, 40);
	for(let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(1000 * Math.sin(i * 2 * Math.PI * 220 / sampleRate)), 44 + i * 2);
	return wav;
}

test('gallery: audio controls, preview handoff and responsive sidebar', { timeout: 90000 }, async t => {
	const files = await mkdtemp(join(tmpdir(), 'ivfi-gallery-'));
	t.after(() => rm(files, { recursive: true, force: true }));
	const wav = audioFixture();
	await Promise.all(['a-track.wav', 'b-track.wav'].map(name => writeFile(join(files, name), wav)));
	const server = await startServer({ files, port: 0, php: process.env.PHP_BINARY || 'php',
		buildDir: fileURLToPath(new URL('../../build', import.meta.url)) });
	t.after(() => server.close());
	server.update();
	const origin = `http://127.0.0.1:${server.port}`;
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
	t.after(() => browser.close());

	const openPage = async (t, gallery = {}, viewport = { width: 1280, height: 800 }) => {
		const context = await browser.newContext({ viewport });
		t.after(() => context.close());
		await context.addCookies([{ name: 'IVFi', url: origin, value: encodeURIComponent(JSON.stringify({
			gallery: { autoplay: false, volume: 0.25, ...gallery }
		})) }]);
		const page = await context.newPage();
		page.setDefaultTimeout(5000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		t.after(() => assert.deepEqual(errors, [], 'no browser errors'));
		await page.addInitScript(() => localStorage.setItem('IVFi.previewVolume', '37'));
		return page;
	};
	const visit = async page => {
		await page.goto(origin);
		await page.waitForSelector('body:not([is-loading])');
	};
	const ready = page => page.waitForFunction(() => document.querySelector('.rootGallery audio')?.readyState >= 2);
	const state = page => page.locator('.rootGallery audio').evaluate(media => ({
		time: media.currentTime, volume: media.volume, muted: media.muted, paused: media.paused
	}));
	const seek = async (page, time) => {
		await page.locator('.rootGallery .audioSeek').fill(String(time));
		await page.locator('.rootGallery .audioSeek').dispatchEvent('change');
		await page.waitForFunction(value => Math.abs(document.querySelector('.rootGallery audio').currentTime - value) < 0.001, time);
	};

	/** Records short WebM clips (one with an audio track, one silent) in the browser */
	const recordVideoFixtures = async () => {
		const recording = await browser.newPage();
		await recording.setContent('<button>Record fixture</button>');
		await recording.locator('button').click();
		const bytes = await recording.evaluate(async () => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 64;
			const context = canvas.getContext('2d');
			const stream = canvas.captureStream(10);
			const audio = new AudioContext();
			await audio.resume();
			const tone = audio.createOscillator(), output = audio.createMediaStreamDestination();
			tone.connect(output);
			tone.start();
			stream.addTrack(output.stream.getAudioTracks()[0]);
			const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
			const silentStream = canvas.captureStream(10);
			const silentRecorder = new MediaRecorder(silentStream, { mimeType: 'video/webm;codecs=vp8' });
			const chunks = [], silentChunks = [];
			recorder.ondataavailable = event => chunks.push(event.data);
			silentRecorder.ondataavailable = event => silentChunks.push(event.data);
			const done = new Promise(resolve => { recorder.onstop = resolve; });
			const silentDone = new Promise(resolve => { silentRecorder.onstop = resolve; });
			const timer = setInterval(() => { context.fillStyle = 'purple'; context.fillRect(0, 0, 64, 64); }, 50);
			recorder.start();
			silentRecorder.start();
			await new Promise(resolve => setTimeout(resolve, 1200));
			recorder.stop();
			silentRecorder.stop();
			await Promise.all([done, silentDone]);
			clearInterval(timer);
			stream.getTracks().forEach(track => track.stop());
			silentStream.getTracks().forEach(track => track.stop());
			await audio.close();
			return {
				audible: Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())),
				silent: Array.from(new Uint8Array(await new Blob(silentChunks).arrayBuffer()))
			};
		});
		await recording.close();
		return bytes;
	};

	await t.test('directory search matches literal names, leading wildcards and explicit regex', async t => {
		const names = ['photo[1].jpg', 'photo1.jpg', 'clip+1.webm', 'clip11.webm'];
		await Promise.all(names.map(name => writeFile(join(files, name), '')));
		t.after(() => Promise.all(names.map(name => rm(join(files, name), { force: true }))));
		const page = await openPage(t);
		await visit(page);
		await page.locator('button[data-action="filter"]').click();
		const input = page.getByRole('textbox', { name: 'Search files and folders' });
		const regex = page.getByRole('checkbox', { name: 'Regex' });
		const matches = () => page.locator('tr.file:not(.filtered) td:first-child')
			.evaluateAll(cells => cells.map(cell => cell.dataset.raw).sort());

		await input.fill('PHOTO[1].JPG');
		assert.deepEqual(await matches(), ['photo[1].jpg']);
		await regex.check();
		assert.deepEqual(await matches(), ['photo1.jpg']);
		await input.fill('[');
		assert.equal(await input.getAttribute('aria-invalid'), 'true');
		await regex.uncheck();
		assert.deepEqual(await matches(), ['photo[1].jpg']);
		assert.equal(await input.getAttribute('aria-invalid'), null);
		await input.fill('*.webm');
		assert.deepEqual(await matches(), ['clip+1.webm', 'clip11.webm']);
		await input.fill('*+1.webm');
		assert.deepEqual(await matches(), ['clip+1.webm']);

		await regex.check();
		await input.fill('^clip[0-9]+');
		await page.getByRole('button', { name: 'Hide search (keep filter)' }).click();
		assert.deepEqual(await matches(), ['clip11.webm']);
		await page.locator('button[data-action="filter"]').click();
		assert.equal(await regex.isChecked(), true);
		await page.getByRole('button', { name: 'Clear and close search' }).click();
		await page.locator('button[data-action="filter"]').click();
		assert.equal(await regex.isChecked(), false);
		assert.equal(await input.inputValue(), '');
	});

	await t.test('keyboard sorting updates the rows and announces one active column, including after reload', async t => {
		const page = await openPage(t);
		await visit(page);
		const table = page.locator('.tableContainer table');
		const filename = table.getByRole('button', { name: 'Filename', exact: true });
		const active = table.locator('th[aria-sort]');
		const names = table.locator('tr.file td:first-child');
		assert.equal(await active.count(), 0);

		for(let i = 0; i < 30 && !await filename.evaluate(el => el === document.activeElement); i++)
			await page.keyboard.press('Tab');
		assert.equal(await filename.evaluate(el => el.matches(':focus-visible')), true);
		await page.keyboard.press('Enter');
		assert.equal(await active.getAttribute('aria-sort'), 'ascending');
		assert.equal(await names.first().getAttribute('data-raw'), 'a-track.wav');
		await page.keyboard.press('Space');
		assert.equal(await active.getAttribute('aria-sort'), 'descending');
		assert.equal(await names.first().getAttribute('data-raw'), 'b-track.wav');

		for(const label of ['Modified', 'Size'])
		{
			await page.keyboard.press('Tab');
			await page.keyboard.press('Enter');
			assert.equal(await active.getAttribute('aria-sort'), 'ascending');
			assert.equal(await active.getByRole('button', { name: label, exact: true }).count(), 1);
		}
		await table.getByRole('button', { name: 'Size', exact: true }).click();
		await visit(page);
		assert.equal(await active.getByRole('button', { name: 'Size', exact: true }).count(), 1);
		assert.equal(await active.getAttribute('aria-sort'), 'descending');
	});

	await t.test('media previews and the gallery use the processor URL for a renamed image', async t => {
		const config = join(files, 'indexer.config.php');
		const file = join(files, 'alias.svg');
		await writeFile(file, '');
		await writeFile(config, `<?php return ['processor' => ['item' => function ($data) {
			foreach ($data['files'] as &$item) if ($item[1] === 'alias.svg') {
				$item[1] = 'Cover'; $item['url'] = '/preview/?id=7';
			}
			return $data;
		}]];`);
		t.after(() => Promise.all([rm(config), rm(file)]));
		const page = await openPage(t);
		const url = origin + '/preview/?id=7';
		await page.route(url, route => route.fulfill({ contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>' }));
		await visit(page);
		const link = page.getByRole('link', { name: 'Cover', exact: true });
		const loaded = selector => page.waitForFunction(([selector, url]) => {
			const img = document.querySelector(selector);
			return img?.currentSrc === url && img.naturalWidth === 16;
		}, [selector, url]);
		await link.hover();
		await loaded('.preview-container img');
		await link.click();
		await loaded('.rootGallery .media img');
	});

	await t.test('video wheel volume keeps blocked autoplay moving and unlocks on interaction', async t => {
		const bytes = await recordVideoFixtures();
		await Promise.all([
			writeFile(join(files, 'c-video.webm'), Buffer.from(bytes.audible)),
			writeFile(join(files, 'd-silent.webm'), Buffer.from(bytes.silent))
		]);
		t.after(() => Promise.all([
			rm(join(files, 'c-video.webm'), { force: true }),
			rm(join(files, 'd-silent.webm'), { force: true })
		]));
		const blockAutoplay = () => {
			// Browser automation evaluations can grant activation; model real pointer/key gestures explicitly.
			let activated = false;
			Object.defineProperty(navigator, 'userActivation', { value: { get hasBeenActive() { return activated; } } });
			for(const type of ['pointerdown', 'keydown']) window.addEventListener(type, event => { if(event.isTrusted) activated = true; }, true);
			const play = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function() {
				if(!this.muted && !navigator.userActivation.hasBeenActive)
					return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
				return play.call(this);
			};
			localStorage.setItem('IVFi.audioVolume', '61');
		};
		const page = await openPage(t);
		await page.addInitScript(blockAutoplay);
		await visit(page);
		await page.locator('a.preview[href="/c-video.webm"]').hover();
		await page.waitForFunction(() => {
			const video = document.querySelector('.preview-container video');
			return video?.muted && !video.paused && video.readyState >= 2;
		}, null, { timeout: 10000 });
		const hint = page.locator('.preview-container #indicatorPreviewVolume');
		assert.equal(await hint.getAttribute('role'), 'status');
		assert.equal(await page.locator('.overlayStack #indicatorPreviewVolume').count(), 0);
		await page.mouse.wheel(0, -100);
		await page.waitForFunction(() => document.querySelector('.previewVolumeValue')?.textContent === '39%');
		assert.equal(await hint.getAttribute('data-state'), 'blocked');
		assert.equal(await hint.locator('.previewSoundPrompt').textContent(), 'Click filename to enable sound');
		assert.equal(await page.locator('.preview-container video').evaluate(video => video.paused), false);
		assert.equal(await page.evaluate(() => localStorage.getItem('IVFi.audioVolume')), '61');
		assert.equal(await hint.evaluate(element => {
			const badge = element.getBoundingClientRect();
			const video = element.parentElement.querySelector('video').getBoundingClientRect();
			return badge.left >= video.left && badge.top >= video.top && badge.left < video.right && badge.top < video.bottom;
		}), true, 'the volume cue starts over the video');
		await page.locator('a.preview[href="/c-video.webm"]').evaluate(anchor =>
			anchor.dispatchEvent(new MouseEvent('mousemove', {
				bubbles: true, clientX: innerWidth - 1, clientY: 200, movementX: 1
			})));
		await page.waitForFunction(() => {
			const video = document.querySelector('.preview-container video')?.getBoundingClientRect();
			const prompt = document.querySelector('.previewSoundPrompt')?.getBoundingClientRect();
			const badge = document.querySelector('.previewVolumeBadge')?.getBoundingClientRect();
			return video && prompt && badge && video.left > innerWidth - 100 && prompt.width > 120
				&& prompt.left >= 8 && prompt.right <= innerWidth - 7 && badge.right <= innerWidth - 7;
		}, null, { timeout: 5000 });
		await page.waitForTimeout(50);
		await page.mouse.wheel(0, -100);
		await page.waitForFunction(() => document.querySelector('.previewVolumeValue')?.textContent === '41%');

		await page.locator('a.preview[href="/c-video.webm"]').click();
		await page.waitForFunction(() => {
			const video = document.querySelector('.preview-container video');
			return video && !video.muted && !video.paused && video.volume === 0.41;
		});
		await hint.getByText('Scroll to adjust volume').waitFor();
		assert.equal(await hint.getAttribute('data-state'), 'volume');
		assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('gallery-is-visible')), false,
			'enabling sound does not open the gallery');
		await page.waitForFunction(() => document.querySelector('#indicatorPreviewVolume')?.classList.contains('is-hidden'));
		await page.mouse.wheel(0, -100);
		await page.waitForFunction(() => document.querySelector('.previewVolumeValue')?.textContent === '43%');
		assert.equal(await hint.evaluate(element => element.classList.contains('is-hidden')), false,
			'a later volume change brings the cue back');

		const cell = page.locator('tr.file').filter({ has: page.locator('a[href="/a-track.wav"]') }).locator('td').nth(1);
		await cell.dispatchEvent('click', { button: 0 });
		await page.locator('.selectionSummary').waitFor();
		assert.equal(await page.locator('.overlayItem.is-visible').count(), 1, 'the selection summary remains independent');
		await page.locator('.selectionSummary').click();
		await page.locator('.contextMenu:not([hidden])').waitFor();
		assert.equal(await page.evaluate(() => {
			const toast = document.querySelector('.selectionSummary').getBoundingClientRect();
			const menu = document.querySelector('.contextMenu').getBoundingClientRect();
			return Math.abs(menu.top - toast.bottom - 4) < 1
				&& Math.abs(toast.left + toast.width / 2 - menu.left - menu.width / 2) < 1;
		}), true, 'the selection menu remains positioned under the toast');
		await page.keyboard.press('Escape');
		await page.locator('a.preview[href="/d-silent.webm"]').hover();
		await page.waitForFunction(() => document.querySelector('#indicatorPreviewVolume')?.dataset.state === 'no-audio');
		assert.equal(await page.locator('.previewVolumeValue').textContent(), 'No audio');
		assert.equal(await page.locator('.previewSoundPrompt').isHidden(), true);
		assert.equal(await page.locator('#indicatorPreviewVolume').count(), 1, 'the previous preview leaves no stale indicator');

		await page.locator('a.preview[href="/c-video.webm"]').hover();
		await page.waitForFunction(() => {
			const video = document.querySelector('.preview-container video');
			return video && !video.paused && !video.muted;
		});
		assert.equal(await page.locator('.previewSoundPrompt').isHidden(), true);

		await visit(page);
		await page.keyboard.press('a');
		await page.locator('a.preview[href="/c-video.webm"]').hover();
		await page.getByText('Scroll to adjust volume').waitFor();

		const keyboardPage = await openPage(t);
		await keyboardPage.addInitScript(blockAutoplay);
		await visit(keyboardPage);
		await keyboardPage.locator('a.preview[href="/c-video.webm"]').hover();
		await keyboardPage.waitForFunction(() => {
			const video = document.querySelector('.preview-container video');
			return video?.muted && !video.paused && video.readyState >= 2;
		}, null, { timeout: 10000 });
		await keyboardPage.mouse.wheel(0, -100);
		await keyboardPage.waitForFunction(() => document.querySelector('#indicatorPreviewVolume')?.dataset.state === 'blocked');
		await keyboardPage.keyboard.press('a');
		await keyboardPage.waitForFunction(() => {
			const video = document.querySelector('.preview-container video');
			return video && !video.muted && !video.paused && video.volume === 0.39;
		});
		await keyboardPage.getByText('Scroll to adjust volume').waitFor();

		const mutedPage = await openPage(t);
		await mutedPage.addInitScript(() => localStorage.setItem('IVFi.previewVolume', '1'));
		await visit(mutedPage);
		await mutedPage.locator('a.preview[href="/c-video.webm"]').hover();
		await mutedPage.waitForFunction(() => document.querySelector('.preview-container video')?.readyState >= 2);
		await mutedPage.mouse.wheel(0, 100);
		await mutedPage.waitForFunction(() => document.querySelector('.previewVolumeValue')?.textContent === 'Muted');
		assert.equal(await mutedPage.locator('#indicatorPreviewVolume').getAttribute('data-state'), 'muted');
		assert.equal(await mutedPage.locator('.previewSoundPrompt').isHidden(), true);
		assert.equal(await mutedPage.locator('.preview-container video').evaluate(video => video.muted), true);
	});

	await t.test('hover preview recovers from a final-frame decode error and discards failed resume positions', async t => {
		const { silent } = await recordVideoFixtures();
		const file = join(files, 'silent-loop.webm');
		await writeFile(file, Buffer.from(silent));
		t.after(() => rm(file, { force: true }));
		const page = await openPage(t);
		await visit(page);
		const link = page.locator('a.preview[href="/silent-loop.webm"]');
		const video = page.locator('.preview-container video');
		await link.hover();
		await video.waitFor();

		// Decoder behavior varies by browser. Inject the reported error and timestamp,
		// then let the real video element reload and play from the local server.
		const failAt = time => video.evaluate((element, time) => {
			for(const [key, value] of Object.entries({
				duration: 6, currentTime: time, error: { code: MediaError.MEDIA_ERR_DECODE }
			})) Object.defineProperty(element, key, { configurable: true, value });
			element.dispatchEvent(new Event('error'));
			for(const key of ['duration', 'currentTime', 'error']) delete element[key];
		}, time);
		await failAt(5.85);
		await page.waitForFunction(() => {
			const v = document.querySelector('.preview-container video');
			return v && !v.paused && v.currentTime > 0.1 && v.currentTime < 1;
		});

		await failAt(3);
		await video.waitFor({ state: 'detached' });
		await page.mouse.move(0, 0);
		await link.hover();
		await page.waitForFunction(() => {
			const v = document.querySelector('.preview-container video');
			return v && !v.seeking && v.currentTime > 0 && v.currentTime < 1 && getComputedStyle(v).visibility === 'visible';
		});
	});

	await t.test('audio volume is independent, survives reload, and ignores wheel before activation', async t => {
		const page = await openPage(t);
		await page.addInitScript(() => {
			// Browser automation evaluations can grant activation; model real pointer/key gestures explicitly.
			let activated = false;
			Object.defineProperty(navigator, 'userActivation', { value: { get hasBeenActive() { return activated; } } });
			for(const type of ['pointerdown', 'keydown']) window.addEventListener(type, event => { if(event.isTrusted) activated = true; }, true);
			const play = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function() {
				if(!this.muted && !navigator.userActivation.hasBeenActive)
					return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
				return play.call(this);
			};
		});
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').hover();
		await page.waitForFunction(() => document.querySelector('.audioPreview audio')?.muted);
		assert.equal(await page.locator('.audioVolume').inputValue(), '0.37', 'fallback mute still shows the chosen volume');
		await page.locator('.audioVolume').dispatchEvent('wheel', { deltaY: -100 });
		assert.equal(await page.locator('.audioVolume').inputValue(), '0.37');
		assert.equal(await page.locator('#indicatorPreviewVolume').count(), 0);
		await page.locator('.audioVolume').click();
		await page.locator('.audioVolume').fill('0.62');
		await page.waitForFunction(() => {
			const audio = document.querySelector('.audioPreview audio');
			return audio.volume === 0.62 && !audio.muted && !audio.paused;
		});
		await page.locator('.audioExpand').click();
		await ready(page);
		assert.equal((await state(page)).volume, 0.62);
		await page.locator('.audioVolume').fill('0.41');
		await page.waitForFunction(() => localStorage.getItem('IVFi.audioVolume') === '41');
		assert.equal(await page.evaluate(() => localStorage.getItem('IVFi.previewVolume')), '37');
		assert.equal(await page.evaluate(() => JSON.parse(decodeURIComponent(document.cookie.split('; ').find(c => c.startsWith('IVFi=')).slice(5))).gallery.volume), 0.25);
		await page.reload();
		await page.locator('a.preview[href="/a-track.wav"]').click();
		await ready(page);
		assert.equal((await state(page)).volume, 0.41);
	});

	for(const handoff of [false, true]) await t.test(`focused audio controls keep native keys (${handoff ? 'preview handoff' : 'direct entry'})`, async t => {
		const page = await openPage(t);
		await visit(page);
		const anchor = page.locator('a.preview[href="/a-track.wav"]');
		if(handoff)
		{
			await anchor.hover();
			await page.waitForFunction(() => document.querySelector('.audioPreview audio')?.readyState >= 2);
		}
		await anchor.click();
		await ready(page);
		await seek(page, 10);
		await page.locator('.audioSeek').focus();
		await page.keyboard.press('ArrowRight');
		await page.waitForFunction(() => Math.abs(document.querySelector('.rootGallery audio').currentTime - 10.01) < 0.001);
		await page.keyboard.press('ArrowLeft');
		await page.waitForFunction(() => Math.abs(document.querySelector('.rootGallery audio').currentTime - 10) < 0.001);

		await page.locator('.audioVolume').focus();
		const before = await state(page);
		await page.keyboard.press('ArrowRight');
		await page.waitForFunction(volume => Math.abs(document.querySelector('.rootGallery audio').volume - volume) < 0.001, before.volume + 0.01);
		assert.equal((await state(page)).time, before.time, 'volume keys must not seek playback');
		await page.keyboard.press('ArrowLeft');
		assert.equal((await state(page)).volume, before.volume);
		await page.keyboard.press('Home');
		assert.equal((await state(page)).volume, 0);
		await page.keyboard.press('End');
		assert.equal((await state(page)).volume, 1);

		await page.locator('.audioPlay').focus();
		await page.keyboard.press('Space');
		await page.waitForFunction(() => !document.querySelector('.rootGallery audio').paused);
		await page.keyboard.press('Space');
		await page.waitForFunction(() => document.querySelector('.rootGallery audio').paused);
		await seek(page, 10);
		await page.evaluate(() => document.activeElement.blur());
		await page.keyboard.press('ArrowRight');
		await page.waitForFunction(() => document.querySelector('.rootGallery audio').currentTime === 15);
		await page.keyboard.press('ArrowLeft');
		await page.waitForFunction(() => document.querySelector('.rootGallery audio').currentTime === 10);
		await page.locator('.audioVolume').focus();
		await page.keyboard.press('Escape');
		await page.waitForFunction(() => !document.documentElement.hasAttribute('gallery-is-visible'));
	});

	for(const autoplay of [false, true]) await t.test(`gallery restores autoplay fallback volume (autoplay ${autoplay})`, async t => {
		const page = await openPage(t, { autoplay });
		await page.addInitScript(() => {
			const play = HTMLMediaElement.prototype.play;
			let blocked = false;
			HTMLMediaElement.prototype.play = function() {
				if(this.tagName === 'AUDIO' && !this.muted && !blocked)
				{
					blocked = true;
					return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
				}
				return play.call(this);
			};
		});
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').hover();
		await page.waitForFunction(() => {
			const media = document.querySelector('.audioPreview audio');
			return media?.muted && !media.paused && media.readyState >= 2;
		});
		const preview = await page.locator('.audioPreview audio').elementHandle();
		await preview.evaluate(media => { media.currentTime = 10; });
		await page.locator('.audioExpand').click();
		await ready(page);
		assert.equal(await preview.evaluate(media => media === document.querySelector('.rootGallery audio')), true, 'reuse the preview media element');
		const current = await state(page);
		assert.equal(current.muted, false);
		assert.equal(current.volume, 0.37);
		assert.equal(current.paused, !autoplay);
		assert.ok(current.time >= 10, 'handoff retains the preview timestamp');
		assert.equal(await page.locator('.audioVolume').inputValue(), '0.37');
		await page.locator('.galleryBar [data-action="next"]').click();
		await ready(page);
		assert.equal((await state(page)).volume, 0.37, 'temporary fallback must not mute following tracks');
	});

	await t.test('gallery preserves intentional preview mute', async t => {
		const page = await openPage(t, { autoplay: true });
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').hover();
		await page.waitForFunction(() => document.querySelector('.audioPreview audio')?.readyState >= 2);
		// A volume gesture explicitly selects mute, independent of the browser autoplay policy.
		await page.locator('.audioPreview .audioVolume').fill('0');
		await page.locator('.audioExpand').click();
		await ready(page);
		assert.equal((await state(page)).volume, 0);
		assert.equal((await state(page)).muted, true);
		await page.locator('.galleryBar [data-action="next"]').click();
		await ready(page);
		assert.equal((await state(page)).volume, 0, 'explicit mute carries to subsequent tracks');
	});

	for(const listState of [0, 1]) await t.test(`sidebar restores desktop preference ${listState} after mobile resize`, async t => {
		const page = await openPage(t, { listState });
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').click();
		await ready(page);
		await page.locator('.galleryListToggle').focus();
		await page.setViewportSize({ width: 390, height: 800 });
		await page.waitForFunction(() => {
			const list = document.querySelector('.galleryContent > .list');
			return list.inert && list.getAttribute('aria-hidden') === 'true'
				&& document.querySelector('.galleryListToggle').hidden
				&& document.querySelector('.galleryContent > .media').getBoundingClientRect().width >= 389;
		});
		assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-action')), 'close', 'focus moves out of hidden controls');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.waitForFunction(visible => {
			const toggle = document.querySelector('.galleryListToggle');
			return !toggle.hidden && toggle.getAttribute('aria-expanded') === String(visible)
				&& document.querySelector('.galleryContent > .list').inert === !visible;
		}, !!listState);
	});

	await t.test('mobile-first gallery gains a usable desktop sidebar toggle', async t => {
		const page = await openPage(t, { listState: 1 }, { width: 390, height: 800 });
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').click();
		await ready(page);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.waitForFunction(() => {
			const toggle = document.querySelector('.galleryListToggle');
			return toggle && !toggle.hidden && toggle.getAttribute('aria-expanded') === 'true';
		});
		await page.locator('.galleryListToggle').click();
		assert.equal(await page.locator('.galleryListToggle').getAttribute('aria-expanded'), 'false');
		await page.locator('.galleryListToggle').click();
		assert.equal(await page.locator('.galleryListToggle').getAttribute('aria-expanded'), 'true');
	});

	await t.test('sidebar toggle fades in only while the cursor is over the media pane', async t => {
		const page = await openPage(t);
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').click();
		await ready(page);
		const opacity = value => page.waitForFunction(expected =>
			getComputedStyle(document.querySelector('.galleryListToggle')).opacity === expected, value);
		const center = async selector => {
			const box = await page.locator(selector).boundingBox();
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		};
		await center('.rootGallery .galleryContent > .list');
		await opacity('0');
		await center('.rootGallery .galleryContent > .media');
		await opacity('1');
		await center('.rootGallery .galleryBar');
		await opacity('0');
		await page.locator('.galleryListToggle').focus();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		await opacity('1');
	});

	await t.test('failed gallery video can be downloaded or retried in place', async t => {
		const name = 'clip+original.webm';
		const file = join(files, name);
		const broken = Buffer.from('unplayable WebM');
		await writeFile(file, broken);
		t.after(() => rm(file, { force: true }));
		const page = await openPage(t);
		await visit(page);
		await page.locator('a.preview[href="/a-track.wav"]').click();
		const gallery = page.locator('.rootGallery');
		await gallery.locator('.list tr', { hasText: name }).click();
		const message = gallery.getByText('Couldn’t play this video');
		await message.waitFor();
		assert.equal(await gallery.locator('.galleryFileName').textContent(), name);

		const downloading = page.waitForEvent('download');
		await gallery.getByRole('link', { name: 'Download original' }).click();
		const download = await downloading;
		assert.equal(download.suggestedFilename(), name);
		assert.deepEqual(await readFile(await download.path()), broken);

		const { silent } = await recordVideoFixtures();
		await writeFile(file, Buffer.from(silent));
		await gallery.getByRole('button', { name: 'Retry' }).click();
		await page.waitForFunction(() => document.querySelector('.rootGallery video')?.readyState >= 2);
		assert.equal(await gallery.locator('video').isVisible(), true);
		assert.equal(await message.count(), 0);
		assert.equal(await gallery.locator('.galleryFileName').textContent(), name);

		// A decoder can also fail after the video has already reached canplay.
		await gallery.locator('video').dispatchEvent('error');
		await message.waitFor();
		await gallery.locator('.list tr', { hasText: 'a-track.wav' }).click();
		await ready(page);
		assert.equal(await message.count(), 0);
	});

	await t.test('top bar follows the selected item across media types', async t => {
		// 1x1 PNG
		const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
		const bytes = await recordVideoFixtures();
		await Promise.all([
			writeFile(join(files, 'c-clip.webm'), Buffer.from(bytes.silent)),
			writeFile(join(files, 'd-image.png'), Buffer.from(png, 'base64'))
		]);
		t.after(() => Promise.all(['c-clip.webm', 'd-image.png'].map(name => rm(join(files, name), { force: true }))));
		const page = await openPage(t);
		await visit(page);
		const current = () => page.evaluate(() => ({
			bar: document.querySelector('.rootGallery .galleryBarLeft')?.textContent.trim(),
			row: document.querySelector('.rootGallery tr.selected')?.textContent.trim()
		}));
		// The bar must name the selected item and give its position in the gallery list
		const shows = name => page.waitForFunction(name => {
			const bar = document.querySelector('.rootGallery .galleryBarLeft');
			const rows = [...document.querySelectorAll('.rootGallery .list tbody tr')];
			const selected = rows.findIndex(row => row.classList.contains('selected'));
			return !!bar && selected >= 0 && rows[selected].textContent.includes(name)
				&& bar.textContent.trim().startsWith(`${selected + 1} / ${rows.length}`)
				&& bar.querySelector('.galleryFileName')?.textContent === name;
		}, name).catch(async error => {
			assert.fail(`expected ${name}, got ${JSON.stringify(await current())} (${error.message.split('\n')[0]})`);
		});
		const select = name => page.locator('.rootGallery .list tbody tr', { hasText: name }).click();

		await page.locator('a.preview[href="/c-clip.webm"]').click();
		await shows('c-clip.webm');
		await select('b-track.wav');
		await shows('b-track.wav');
		await page.locator('.galleryBar [data-action="close"]').click();
		// Reopening on a video while only the audio card is on screen used to keep the audio file's name
		await page.locator('a.preview[href="/c-clip.webm"]').click();
		await shows('c-clip.webm');
		await select('d-image.png');
		await shows('d-image.png');
		await select('b-track.wav');
		await shows('b-track.wav');
		await select('c-clip.webm');
		await shows('c-clip.webm');

		// Video volume changes are saved to the user cookie
		await page.locator('.rootGallery video').evaluate(video => { video.volume = 0.6; });
		await page.waitForFunction(() => JSON.parse(decodeURIComponent(
			document.cookie.split('; ').find(cookie => cookie.startsWith('IVFi='))?.slice(5) || '{}'
		)).gallery?.volume === 0.6);

		// Image dimensions reach the info badge
		await select('d-image.png');
		await shows('d-image.png');
		await page.waitForFunction(() => document.querySelector('.rootGallery .item-info-static')?.textContent.startsWith('1 x 1'));
	});
});
