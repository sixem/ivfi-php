/** Config */
import data from '../../config/data';
import text from '../../data.json';
/** Modules */
import { log } from '../../modules/logger';
import { loadImage, playVideo, releaseMedia } from '../../helpers/media';
import { AudioCard } from '../../components/audio/card';
import { getAudioVolume, saveAudioVolume } from '../../helpers/audioVolume';
/** Helpers */
import { DOM, identifyExtension } from '../../helpers';

/** Types */
import { IGalleryOptions, TGalleryTableItem } from '../../types';

type TDimensions = { width: number; height: number };

/**
 * Everything the media part needs from the gallery around it
 *
 * The gallery owns selection, options and its chrome (top bar, spinner, list);
 * media reads through this interface and reports back through its callbacks.
 */
export interface GalleryMediaHost
{
	/* Gallery root (created after the media part, so read it lazily) */
	readonly container: HTMLElement;
	readonly visible: boolean;
	readonly options: Readonly<Pick<IGalleryOptions, 'extensions' | 'autoplay' | 'sharpen' | 'fitContent' | 'reverseOptions'>>;
	/* The item being navigated to (set before `GalleryMedia.load` runs) */
	readonly selected: Readonly<{ index: number; src: string; ext: string }>;
	item(index: number): TGalleryTableItem;
	/* Video volume, 0–1; setting it stores and announces the new value */
	volume: number;
	/* Returns and forgets the saved resume time for `src`, if any */
	takeContinueTime(src: string): number | null;
	clearContinueTime(): void;
	setBusy(busy: boolean): void;
	/* Stores the item's dimensions (when given) and updates the info badge */
	applyDimensions(index: number, dimensions?: TDimensions): void;
	fitListWidth(wrapper: HTMLElement): void;
	/* The selected item is on screen: refresh the top bar */
	itemShown(type: number): void;
}

/**
 * Loads and displays the selected gallery item (image, video or audio)
 *
 * Owns all media state, so a newer navigation always cancels an older load.
 */
export class GalleryMedia
{
	/* Incremented on every navigation; stale loads compare against it */
	private request = 0;

	/* Whether the selected item has finished loading */
	private loaded = false;

	private imageLoad: AbortController = null;

	private pendingVideo: HTMLVideoElement = null;

	private card: AudioCard = null;

	private audioResume: { src: string; time: number } = null;

	private videoCleanup = new Map<HTMLVideoElement, () => void>();

	constructor(private host: GalleryMediaHost) {}

	/* Whether the selected item has finished loading */
	get ready(): boolean
	{
		return this.loaded;
	}

	/* Whether the selected item is shown or still loading */
	get active(): boolean
	{
		return this.loaded || !!this.imageLoad || !!this.pendingVideo;
	}

	/* The audio card of the selected item, if it is audio */
	get audioCard(): AudioCard | null
	{
		return this.card;
	}

	/**
	 * Cancels the current item before navigating to `src`
	 *
	 * Returns the request id for the new load and where audio for `src` should resume.
	 */
	begin = (src: string): { request: number; audioStartTime: number } =>
	{
		this.cancelMediaLoad();
		this.host.container.querySelector('.galleryVideoError')?.remove();
		this.loaded = false;
		this.card?.dispose();
		this.card = null;
		const audioStartTime = this.audioResume?.src === src ? this.audioResume.time : 0;
		this.audioResume = null;
		return { request: this.request, audioStartTime };
	};

	/**
	 * Releases all media (called when the page is replaced)
	 */
	dispose = (): void =>
	{
		this.cancelMediaLoad();
		this.card?.dispose();
		for(const video of this.videoCleanup.keys()) this.disposeVideo(video);
		this.host.container?.querySelectorAll('img').forEach(image => releaseMedia(image));
	};

	/**
	 * Stops audio when the gallery is hidden, remembering the position to resume from
	 */
	suspendAudio = (): void =>
	{
		if(!this.card) return;
		this.audioResume = { src: this.host.selected.src, time: this.card.media.currentTime };
		this.card.dispose();
		this.card = null;
		this.loaded = false;
	};

	disposeVideo = (video: HTMLVideoElement): void =>
	{
		this.videoCleanup.get(video)?.();
		this.videoCleanup.delete(video);
		if(this.pendingVideo === video) this.pendingVideo = null;
		releaseMedia(video);
	};

	hasVideoPreview = (index: number): boolean =>
	{
		const preview = data.preview.data;
		return preview?.element instanceof HTMLVideoElement
			&& preview.src === this.host.item(index ?? this.host.selected.index)?.url
			&& preview.element.readyState >= 2 && !preview.element.error && preview.element.isConnected;
	};

	hasAudioPreview = (index: number): boolean =>
		!!data.preview.hasAudio?.(this.host.item(index ?? this.host.selected.index)?.url);

	cancelMediaLoad = (): void =>
	{
		this.request++;
		this.imageLoad?.abort();
		this.imageLoad = null;
		if(this.pendingVideo) this.disposeVideo(this.pendingVideo);
	};

	private loadImage = async (src: string) =>
	{
		const controller = new AbortController();
		this.imageLoad = controller;
		try
		{
			const img = await loadImage(src, controller.signal);
			return {
				src, img, cancelled: false,
				dimensions: { width: img.naturalWidth, height: img.naturalHeight }
			};
		} catch(error)
		{
			if(error instanceof DOMException && error.name === 'AbortError')
			{
				return { src, img: null, dimensions: null, cancelled: true };
			}
			throw error;
		} finally
		{
			if(this.imageLoad === controller) this.imageLoad = null;
		}
	};

	/**
	 * Constructs reverse search URLs
	 */
	private getReverseOptions = (url: string): object =>
	{
		// The selected source is already encoded for loading; escape it as one query value.
		url = encodeURIComponent(new URL(url, document.baseURI).href);

		const reverseObj = {};

		Object.keys(text.reverseSearch).forEach((key: string) =>
		{
			reverseObj[key] = text.reverseSearch[key].replace('{URL}', url);
		});

		return reverseObj;
	};

	/**
	 * Adds image reverse search options
	 */
	private reverse = (cover: HTMLElement): void | boolean =>
	{
		if(!this.host.options.reverseOptions)
		{
			return false;
		}

		let container: HTMLElement = this.host.container.querySelector(
			':scope > div.galleryContent > div.media .reverse'
		);

		if(!container)
		{
			const reverse: HTMLDivElement = DOM.new('div', {
				class: 'reverse'
			}) as HTMLDivElement;

			cover.prepend(reverse);
			container = reverse;
		}

		const options: object = this.getReverseOptions(this.host.selected.src);

		container.innerHTML = Object.keys(options).map((site: string) =>
		{
			return DOM.new('a', {
				class: 'reverse-link', target: '_blank', rel: 'noopener noreferrer', href: options[site], text: site
			}).outerHTML;
		}).join('');

		this.host.container.querySelector(
			':scope > div.galleryContent > div.media > div.wrapper > div.cover'
		).append(container);
	};

	/**
	 * Video functions
	 */
	video = {
		/* Creates a video element */
		create: (extension: string): [HTMLVideoElement, HTMLSourceElement] =>
		{
			const video: HTMLVideoElement = DOM.new('video', {
				controls: '',
				preload: 'auto',
				loop: ''
			}) as HTMLVideoElement;

			const source: HTMLSourceElement = DOM.new('source', {
				type: `video/${extension === 'mov' ? 'mp4': (
					extension === 'ogv' ? 'ogg': extension
				)}`
			}) as HTMLSourceElement;

			video.append(source);

			this.video.setVolume(video, this.video.getVolume());

			return [video, source];
		},
		/* Volume getter */
		getVolume: (): number =>
		{
			let volume = parseFloat(String(this.host.volume));

			volume = (isNaN(volume) || volume < 0 || volume > 1) ? 0: volume;

			return volume;
		},
		/* Volume setter */
		setVolume: (video: HTMLVideoElement, i: number): number =>
		{
			if(i > 0)
			{
				video.volume = i >= 1 ? 1.0: i;
			} else {
				video.muted = true;
			}

			return i;
		},
		/* Video seeker */
		seek: (i: number): void | boolean =>
		{
			const video: HTMLVideoElement = this.host.container.querySelector(
				':scope > div.galleryContent > div.media > div.wrapper video'
			);

			if(video)
			{
				const current = Math.round(video.currentTime), duration = Math.round(video.duration);

				if(i > 0)
				{
					if((current + i) > duration)
					{
						return true;
					} else {
						video.currentTime = current + i;
					}
				} else if(i < 0)
				{
					if((current + i) < 0)
					{
						return true;
					} else {
						video.currentTime = current + i;
					}
				}

				return false;
			}
		}
	};

	/**
	 * Keeps the previous media visible until its replacement is ready.
	 */
	showItem = (
		type: number,
		element: HTMLVideoElement | HTMLImageElement,
		src: string,
		index: number,
		dimensions?: { width: number; height: number }
	): void =>
	{
		const wrapper = this.host.container.querySelector(':scope > div.galleryContent > div.media > div.wrapper') as HTMLElement;
		const cover = wrapper.querySelector(':scope > .cover') as HTMLElement;
		const commit = () =>
		{
			wrapper.querySelectorAll(':scope > div:not(.cover)').forEach(element => element.remove());
			this.loaded = true;
			wrapper.style.display = '';
			this.host.itemShown(type);
			this.host.setBusy(false);
		};

		if(type === 0)
		{
			const image = element as HTMLImageElement;
			const imageCover = cover || DOM.new('div', { class: 'cover' });
			const previous = imageCover.querySelector('img');
			if(!cover) wrapper.prepend(imageCover);
			this.host.applyDimensions(index, dimensions);
			if(this.host.options.sharpen) image.setAttribute('sharpened', '');
			if(this.host.options.fitContent)
			{
				const height = `calc(calc(100vw - var(--width-list)) / ${(dimensions.width / dimensions.height).toFixed(4)})`;
				this.host.fitListWidth(wrapper);
				DOM.style.set(image, { width: 'auto', height });
				DOM.style.set(imageCover, { height });
			}

			image.style.display = 'inline-block';
			if(previous) previous.replaceWith(image);
			else imageCover.prepend(image);
			imageCover.style.display = '';
			if(previous) releaseMedia(previous);
			wrapper.querySelectorAll('video').forEach(video => this.disposeVideo(video));
			commit();
			return;
		}

		const video = element as HTMLVideoElement;
		const source = video.querySelector('source');
		const reused = !!video.currentSrc && video.readyState >= 2;
		if(reused)
		{
			this.host.clearContinueTime();
			video.controls = true;
			video.preload = 'auto';
			video.autoplay = false;
			video.muted = false;
			this.video.setVolume(video, this.video.getVolume());
			video.style.removeProperty('max-width');
			video.style.removeProperty('max-height');
			video.style.removeProperty('visibility');
			if(!this.host.options.autoplay) video.pause();
		}
		const request = this.request;
		const current = () => request === this.request && src === this.host.selected.src;
		const readyEvents = ['canplay', 'canplaythrough', 'playing', 'seeked'];
		let loaded = false;
		const metadata = () =>
		{
			if(!current()) return;
			const time = this.host.takeContinueTime(src);
			if(time !== null) video.currentTime = time;
		};
		const ready = () =>
		{
			if(!current() || loaded || video.seeking || video.readyState < 2) return;
			loaded = true;
			this.pendingVideo = null;
			clearReady();
			const dimensions = { width: video.videoWidth, height: video.videoHeight };
			this.host.applyDimensions(index, dimensions);
			if(this.host.options.fitContent)
			{
				this.host.fitListWidth(wrapper);
				DOM.style.set(video, {
					width: 'auto',
					height: `calc(calc(100vw - var(--width-list)) / ${(dimensions.width / dimensions.height).toFixed(4)})`
				});
			}
			video.style.display = 'inline-block';
			if(cover) cover.style.display = 'none';
			wrapper.querySelectorAll('video').forEach(previous =>
			{
				if(previous !== video) this.disposeVideo(previous);
			});
			commit();
			if(this.host.visible && this.host.options.autoplay) void playVideo(video);
		};
		const clearReady = () =>
		{
			video.removeEventListener('loadedmetadata', metadata);
			readyEvents.forEach(event => video.removeEventListener(event, ready));
		};
		const error = (event: Event) =>
		{
			const selected = current() || (loaded && this.loaded && src === this.host.selected.src);
			this.disposeVideo(video);
			if(!selected) return;

			log.error('gallery', 'Failed to load video', src, event);
			this.loaded = false;
			this.host.setBusy(false);
			this.host.itemShown(1);
			this.host.applyDimensions(index);
			wrapper.querySelectorAll('video').forEach(previous => this.disposeVideo(previous));
			const panel = DOM.new('div', { class: 'galleryVideoError' });
			const retry = DOM.new('button', { type: 'button', text: 'Retry' });
			retry.addEventListener('click', () =>
			{
				this.host.clearContinueTime();
				this.begin(src);
				this.loadVideo(index, src, true);
			});
			panel.append(
				DOM.new('p', { role: 'alert', text: 'Couldn’t play this video' }),
				retry,
				DOM.new('a', { href: src, download: this.host.item(index).name, text: 'Download original' })
			);
			wrapper.replaceChildren(panel);
			wrapper.style.display = '';
		};
		const volumeChange = () =>
		{
			if(src !== this.host.selected.src) return;
			this.host.volume = video.muted ? 0 : parseFloat(video.volume.toFixed(2));
		};
		this.videoCleanup.set(video, () =>
		{
			clearReady();
			video.removeEventListener('error', error);
			source.removeEventListener('error', error);
			video.removeEventListener('volumechange', volumeChange);
		});
		this.pendingVideo = video;
		video.addEventListener('loadedmetadata', metadata);
		readyEvents.forEach(event => video.addEventListener(event, ready));
		video.addEventListener('error', error);
		source.addEventListener('error', error);
		video.addEventListener('volumechange', volumeChange);
		if(reused) ready();
		else video.load();
	};

	private loadVideo(index: number, src: string, retry = false): void
	{
		this.host.setBusy(true);
		const wrapper = this.host.container.querySelector('.media > .wrapper') as HTMLElement;
		let video = retry ? null : data.preview.takeVideo?.(this.host.item(index).url, wrapper);
		if(!video)
		{
			const [player, source] = this.video.create(this.host.selected.ext);
			// Chromium can reuse a failed media resource even for a new player.
			// A fresh fragment changes its media cache key without changing the HTTP URL.
			source.src = retry ? `${src}${src.includes('#') ? '&' : '#'}ivfi-retry=${this.request}` : src;
			video = player;
		}
		video.style.display = 'none';
		if(video.parentElement !== wrapper) wrapper.append(video);
		this.showItem(1, video, src, index);
	}

	/**
	 * Loads the media for an item that has just been selected
	 */
	load = (
		index: number,
		item: TGalleryTableItem,
		encodedItemSource: string,
		audioStartTime: number,
		request: number
	): boolean | void =>
	{
		const type = identifyExtension(item.name, this.host.options.extensions)?.[1];

		/* If selected item is an image */
		if(type === 0)
		{
			/* Set busy state */
			this.host.setBusy(true);

			/* Await image loading */
			this.loadImage(encodedItemSource).then(({ src, img, dimensions, cancelled }) =>
			{
				if(cancelled) return;
				if(request !== this.request || this.host.selected.src !== src)
				{
					releaseMedia(img);
					return;
				}
				this.showItem(0, img, src, index, dimensions);
				if(this.host.options.reverseOptions) this.reverse(img.parentElement);
			}).catch((error: unknown) =>
			{
				if(request !== this.request) return;
				/* Image could not be loaded */
				log.error('gallery', 'Failed to load image', encodedItemSource, error);

				this.host.setBusy(false);

				this.host.container.querySelectorAll<HTMLElement>(':scope > div.galleryContent > div.media > div.wrapper img, \
					:scope > div.galleryContent > div.media > div.wrapper video').forEach(element =>
				{
					if(element instanceof HTMLVideoElement) this.disposeVideo(element);
					else element.style.display = 'none';
				});

				if(this.host.container.querySelector(
					':scope > div.galleryContent > div.media > div.wrapper > div:not(.cover)'
				)) {
					this.host.container.querySelector(
						':scope > div.galleryContent > div.media > div.wrapper > div:not(.cover)'
					).remove();
				}

				const imageError: HTMLElement = DOM.new('div', {
					class: 'error'
				});

				imageError.innerHTML = 'Error: Image could not be displayed.';

				this.host.container.querySelector('.media .wrapper').append(imageError);
			});

			return true;
		}

		if(type === 2)
		{
			const wrapper = this.host.container.querySelector('.media > .wrapper') as HTMLElement;
			wrapper.querySelectorAll(':scope > div:not(.cover)').forEach(element => element.remove());
			const cover = wrapper.querySelector<HTMLElement>(':scope > .cover');
			if(cover) cover.style.display = 'none';
			wrapper.querySelectorAll('video').forEach(video => this.disposeVideo(video));
			const card = data.preview.takeAudio?.(item.url, wrapper) || new AudioCard({
				src: new URL(item.url, document.baseURI).href, name: item.name,
				volume: getAudioVolume(), startTime: audioStartTime, bytes: item.bytes
			});
			card.setGallery();
			if(this.host.options.autoplay) void card.play(true);
			else card.pause();
			this.card = card;
			saveAudioVolume(card.media.muted ? 0 : card.media.volume);
			if(card.element.parentElement !== wrapper) wrapper.append(card.element);
			card.onVolumeChange = saveAudioVolume;
			this.loaded = true;
			wrapper.style.display = '';
			this.host.itemShown(2);
			this.host.applyDimensions(index);
			this.host.setBusy(false);
			return true;
		}

		/* If selected item is a video */
		if(type === 1)
		{
			this.loadVideo(index, encodedItemSource);
			return true;
		}
	};
}
