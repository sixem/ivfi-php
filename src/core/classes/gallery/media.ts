/** Config */
import data from '../../config/data';
import text from '../../data.json';
/** Modules */
import { log } from '../../modules/logger';
import { eventHooks } from '../../modules/event-hooks';
import { loadImage, playVideo, releaseMedia } from '../../helpers/media';
import { AudioCard } from '../../components/audio/card';
import { getAudioVolume, saveAudioVolume } from '../../helpers/audioVolume';
/** Helpers */
import { DOM, identifyExtension } from '../../helpers';

/** Types */
import { TGalleryTableItem } from '../../types';
import type galleryClass from './index';

/**
 * Loads and displays the selected gallery item (image, video or audio)
 *
 * Owns all media state, so a newer navigation always cancels an older load.
 */
export class GalleryMedia
{
	/* Incremented on every navigation; stale loads compare against it */
	request = 0;

	/* Whether the selected item has finished loading */
	ready = false;

	imageLoad: AbortController = null;

	pendingVideo: HTMLVideoElement = null;

	audioCard: AudioCard = null;

	audioResume: { src: string; time: number } = null;

	private videoCleanup = new Map<HTMLVideoElement, () => void>();

	constructor(private gallery: galleryClass) {}

	/**
	 * Releases all media (called when the page is replaced)
	 */
	dispose = (): void =>
	{
		this.cancelMediaLoad();
		this.audioCard?.dispose();
		for(const video of this.videoCleanup.keys()) this.disposeVideo(video);
		this.gallery.container?.querySelectorAll('img').forEach(image => releaseMedia(image));
	};

	/**
	 * Stops audio when the gallery is hidden, remembering the position to resume from
	 */
	suspendAudio = (): void =>
	{
		if(!this.audioCard) return;
		this.audioResume = { src: this.gallery.data.selected.src, time: this.audioCard.media.currentTime };
		this.audioCard.dispose();
		this.audioCard = null;
		this.ready = false;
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
			&& preview.src === this.gallery.items[index ?? this.gallery.data.selected.index]?.url
			&& preview.element.readyState >= 2 && !preview.element.error && preview.element.isConnected;
	};

	hasAudioPreview = (index: number): boolean =>
		!!data.preview.hasAudio?.(this.gallery.items[index ?? this.gallery.data.selected.index]?.url);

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
		if(!this.gallery.options.reverseOptions)
		{
			return false;
		}

		let container: HTMLElement = this.gallery.container.querySelector(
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

		const options: object = this.getReverseOptions(this.gallery.data.selected.src);

		container.innerHTML = Object.keys(options).map((site: string) =>
		{
			return DOM.new('a', {
				class: 'reverse-link', target: '_blank', rel: 'noopener noreferrer', href: options[site], text: site
			}).outerHTML;
		}).join('');

		this.gallery.container.querySelector(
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
			let volume = parseFloat(String(this.gallery.options.volume));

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
			const video: HTMLVideoElement = this.gallery.container.querySelector(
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
		const wrapper = this.gallery.container.querySelector(':scope > div.galleryContent > div.media > div.wrapper') as HTMLElement;
		const cover = wrapper.querySelector(':scope > .cover') as HTMLElement;
		const commit = () =>
		{
			wrapper.querySelectorAll(':scope > div:not(.cover)').forEach(element => element.remove());
			this.gallery.apply.itemInfo(true);
			this.gallery.data.selected.type = type;
			this.ready = true;
			wrapper.style.display = '';
			this.gallery.busy(false);
		};

		if(type === 0)
		{
			const image = element as HTMLImageElement;
			const imageCover = cover || DOM.new('div', { class: 'cover' });
			const previous = imageCover.querySelector('img');
			if(!cover) wrapper.prepend(imageCover);
			this.gallery.items[index].dimensions = dimensions;
			this.gallery.apply.itemDimensions(index);
			if(this.gallery.options.sharpen) image.setAttribute('sharpened', '');
			if(this.gallery.options.fitContent)
			{
				const height = `calc(calc(100vw - var(--width-list)) / ${(dimensions.width / dimensions.height).toFixed(4)})`;
				this.gallery.update.listWidth(wrapper);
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
			this.gallery.options.continue.video = null;
			video.controls = true;
			video.preload = 'auto';
			video.autoplay = false;
			video.muted = false;
			this.video.setVolume(video, this.video.getVolume());
			video.style.removeProperty('max-width');
			video.style.removeProperty('max-height');
			video.style.removeProperty('visibility');
			if(!this.gallery.options.autoplay) video.pause();
		}
		const request = this.request;
		const current = () => request === this.request && src === this.gallery.data.selected.src;
		const readyEvents = ['canplay', 'canplaythrough', 'playing', 'seeked'];
		let loaded = false;
		const metadata = () =>
		{
			if(current() && this.gallery.options.continue.video?.src === src)
			{
				video.currentTime = this.gallery.options.continue.video.time;
				this.gallery.options.continue.video = null;
			}
		};
		const ready = () =>
		{
			if(!current() || loaded || video.seeking || video.readyState < 2) return;
			loaded = true;
			this.pendingVideo = null;
			clearReady();
			const dimensions = { width: video.videoWidth, height: video.videoHeight };
			this.gallery.items[index].dimensions = dimensions;
			this.gallery.apply.itemDimensions(index);
			if(this.gallery.options.fitContent)
			{
				this.gallery.update.listWidth(wrapper);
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
			if(this.gallery.isVisible && this.gallery.options.autoplay) void playVideo(video);
		};
		const clearReady = () =>
		{
			video.removeEventListener('loadedmetadata', metadata);
			readyEvents.forEach(event => video.removeEventListener(event, ready));
		};
		const error = (event: Event) =>
		{
			if(current() || (this.ready && src === this.gallery.data.selected.src))
			{
				log.error('gallery', 'Failed to load video', src, event);
				this.ready = false;
				this.gallery.busy(false);
			}
			this.disposeVideo(video);
		};
		const volumeChange = () =>
		{
			if(src !== this.gallery.data.selected.src) return;
			this.gallery.options.volume = video.muted ? 0 : parseFloat(video.volume.toFixed(2));
			eventHooks.trigger('galleryVolumeChange', this.gallery.options.volume);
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
		else
		{
			source.src = src;
			video.load();
		}
	};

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
		const type = identifyExtension(item.name, this.gallery.options.extensions)?.[1];

		/* If selected item is an image */
		if(type === 0)
		{
			/* Set busy state */
			this.gallery.busy(true);

			/* Await image loading */
			this.loadImage(encodedItemSource).then(({ src, img, dimensions, cancelled }) =>
			{
				if(cancelled) return;
				if(request !== this.request || this.gallery.data.selected.src !== src)
				{
					releaseMedia(img);
					return;
				}
				this.showItem(0, img, src, index, dimensions);
				if(this.gallery.options.reverseOptions) this.reverse(img.parentElement);
			}).catch((error: unknown) =>
			{
				if(request !== this.request) return;
				/* Image could not be loaded */
				log.error('gallery', 'Failed to load image', encodedItemSource, error);

				this.gallery.busy(false);
				this.gallery.data.selected.index = index;

				this.gallery.container.querySelectorAll(':scope > div.galleryContent > div.media > div.wrapper img, \
					:scope > div.galleryContent > div.media > div.wrapper video').forEach((element: HTMLElement) =>
				{
					if(element instanceof HTMLVideoElement) this.disposeVideo(element);
					else element.style.display = 'none';
				});

				if(this.gallery.container.querySelector(
					':scope > div.galleryContent > div.media > div.wrapper > div:not(.cover)'
				)) {
					this.gallery.container.querySelector(
						':scope > div.galleryContent > div.media > div.wrapper > div:not(.cover)'
					).remove();
				}

				const imageError: HTMLElement = DOM.new('div', {
					class: 'error'
				});

				imageError.innerHTML = 'Error: Image could not be displayed.';

				this.gallery.container.querySelector('.media .wrapper').append(imageError);
			});

			return true;
		}

		if(type === 2)
		{
			const wrapper = this.gallery.container.querySelector('.media > .wrapper') as HTMLElement;
			wrapper.querySelectorAll(':scope > div:not(.cover)').forEach(element => element.remove());
			const cover = wrapper.querySelector<HTMLElement>(':scope > .cover');
			if(cover) cover.style.display = 'none';
			wrapper.querySelectorAll('video').forEach(video => this.disposeVideo(video));
			const card = data.preview.takeAudio?.(item.url, wrapper) || new AudioCard({
				src: new URL(item.url, document.baseURI).href, name: item.name,
				volume: getAudioVolume(), startTime: audioStartTime, bytes: item.bytes
			});
			card.setGallery();
			if(this.gallery.options.autoplay) void card.play(true);
			else card.pause();
			this.audioCard = card;
			saveAudioVolume(card.media.muted ? 0 : card.media.volume);
			if(card.element.parentElement !== wrapper) wrapper.append(card.element);
			card.onVolumeChange = saveAudioVolume;
			this.gallery.data.selected.type = 2;
			this.ready = true;
			wrapper.style.display = '';
			this.gallery.apply.itemInfo(true);
			this.gallery.apply.itemDimensions(index);
			this.gallery.busy(false);
			return true;
		}

		/* If selected item is a video */
		if(type === 1)
		{
			/* Set busy state */
			this.gallery.busy(true);

			const wrapper = this.gallery.container.querySelector(':scope > div.galleryContent > div.media > div.wrapper') as HTMLElement;
			const nextVideo = data.preview.takeVideo?.(item.url, wrapper) || this.video.create(this.gallery.data.selected.ext)[0];
			nextVideo.style.display = 'none';
			if(nextVideo.parentElement !== wrapper) wrapper.append(nextVideo);
			this.showItem(1, nextVideo, encodedItemSource, index);

			return true;
		}
	};
}
