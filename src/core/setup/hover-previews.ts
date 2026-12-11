/** Vendors */
import hoverPreview from '../vendors/hover-preview/hover-preview';
/** Config */
import { config } from '../config/config';
import data from '../config/data';
import { selector } from '../classes/selector';
/** Modules */
import { log } from '../modules/logger';
import { eventHooks } from '../modules/event-hooks';
import { onPageReplace } from '../modules/lifecycle';
import { hasPreviewSoundPrompt, playPreviewVideo } from '../helpers/previewUtils';
import { isAutoplayMuted } from '../helpers/media';
import { getAudioVolume, saveAudioVolume } from '../helpers/audioVolume';
import { AudioPreview } from '../components/audio/preview';
/** Helpers */
import { setVideoVolume, identifyExtension, stripUrl } from '../helpers';

/** Types */
import { TOnPreviewLoad, TExtensionArray } from '../types';

/**
 * Creates the hover previews for media rows (desktop only, when enabled)
 */
export const setupHoverPreviews = (): void =>
{
	if(config.get('mobile') !== false
		|| config.get('preview.enabled') !== true) return;


	let resume = null;
	let cancelReveal: (() => void) = null;

	const onLoaded = (event: TOnPreviewLoad) =>
	{
		log.debug('preview', 'Loaded', event);

		cancelReveal?.();

		const [element, type, src] = [
			event.element,
			event.type,
			event.src
		];

		data.preview.data = event;

		if(element && type === 'VIDEO')
		{
			/* If a resume is set, then set currentTime */
			if(resume && resume.src === src)
			{
				(element as HTMLVideoElement).currentTime = resume.timestamp;
			} else {
				resume = null;
			}

			const video = element as HTMLVideoElement;
			const reveal = () =>
			{
				if(video.readyState < 2 || video.seeking || data.preview.data?.element !== video) return;
				video.style.visibility = 'visible';
				cancelReveal?.();
			};
			cancelReveal = () =>
			{
				video.removeEventListener('loadeddata', reveal);
				video.removeEventListener('seeked', reveal);
				cancelReveal = null;
			};
			video.addEventListener('loadeddata', reveal);
			video.addEventListener('seeked', reveal);
			setVideoVolume(video, data.preview.volume / 100, false);
			void playPreviewVideo(video, () => data.preview.data?.element === video);
			reveal();
		} else {
			/* Not a video, clear resume */
			resume = null;
		}

		/* Store timestamp if exists */
		if(typeof event.timestamp === 'number')
		{
			const timestamp = event.timestamp;

			resume = {
				src,
				timestamp
			};
		}

		/* If video is audible, enable scrollLock */
		if(event.loaded && event.audible)
		{
			data.scrollLock = true;
		} else {
			data.scrollLock = false;
		}
	};

	const extensions: TExtensionArray = config.get('extensions');
	const preview = hoverPreview(selector.use('TABLE') as HTMLElement, {
		available: () => data.preview.isLoadable && document.hasFocus() && !document.hidden
			&& !document.documentElement.hasAttribute('gallery-is-visible'),
		delay: config.get('preview.hoverDelay'),
		cursor: config.get('preview.cursorIndicator'),
		encodeAll: config.get('encodeAll'),
		resolve: element =>
		{
			const identified = identifyExtension(stripUrl(element.getAttribute('href')), extensions);
			return identified && identified[1] !== 2 ? { extension: identified[0], type: identified[1] } : null;
		},
		on: { onLoaded }
	});
	data.preview.takeVideo = (src, parent) => preview.takeVideo(src, parent);

	const audioPreview = new AudioPreview(selector.use('TABLE') as HTMLElement, {
		extensions,
		delay: config.get('preview.hoverDelay'),
		volume: getAudioVolume,
		onExpand: config.get('gallery.enabled') ? anchor => anchor.click() : undefined,
		available: () => data.preview.isLoadable && document.hasFocus() && !document.hidden
			&& !document.documentElement.hasAttribute('gallery-is-visible')
			&& !document.documentElement.hasAttribute('dialog-is-visible')
			&& !document.documentElement.hasAttribute('context-menu-is-visible'),
		onActive: card =>
		{
			data.preview.audio = card;
			data.scrollLock = !card && !!(data.preview.data?.loaded && data.preview.data?.audible);
		},
		onVolumeChange: saveAudioVolume
	});
	data.preview.takeAudio = (src, parent) => audioPreview.take(src, parent);
	data.preview.hasAudio = src => audioPreview.has(src);
	const unlockVideo = (event: Event) =>
	{
		const video = data.preview.data?.element;
		// Keep the prompt active until the matching click can consume it.
		const link = event.target instanceof Element ? event.target.closest('a.preview') : null;
		if(event instanceof MouseEvent && event.type === 'pointerdown' && event.button === 0
			&& !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
			&& link?.getAttribute('href') === data.preview.data?.src
			&& hasPreviewSoundPrompt(video as HTMLVideoElement)) return;
		if(video instanceof HTMLVideoElement && isAutoplayMuted(video))
		{
			setVideoVolume(video, data.preview.volume / 100);
			void playPreviewVideo(video, () => data.preview.data?.element === video);
		}
	};
	window.addEventListener('pointerdown', unlockVideo);
	window.addEventListener('keydown', unlockVideo);
	const hidePreview = () => { preview.hide(true); audioPreview.hide(); };
	const onVisibility = () => { if(document.hidden) hidePreview(); };
	window.addEventListener('blur', hidePreview);
	window.addEventListener('pagehide', hidePreview);
	document.addEventListener('visibilitychange', onVisibility);
	eventHooks.subscribe('galleryOpen', 'hidePreview', hidePreview);
	onPageReplace(() =>
	{
		window.removeEventListener('pointerdown', unlockVideo);
		window.removeEventListener('keydown', unlockVideo);
		preview.destroy();
		audioPreview.destroy();
		data.preview.takeAudio = null;
		data.preview.hasAudio = null;
		data.preview.takeVideo = null;
		cancelReveal?.();
		window.removeEventListener('blur', hidePreview);
		window.removeEventListener('pagehide', hidePreview);
		document.removeEventListener('visibilitychange', onVisibility);
		eventHooks.unsubscribe('galleryOpen', 'hidePreview');
	});
};
