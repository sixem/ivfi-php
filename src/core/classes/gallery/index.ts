/** Vendors */
import { formatDate } from '../../vendors/date/date';
/** Config */
import { config, user } from '../../config/config';
/** Modules */
import { log } from '../../modules/logger';
import { eventHooks } from '../../modules/event-hooks';
import { onPageReplace } from '../../modules/lifecycle';
import { playVideo } from '../../helpers/media';
import { createTooltip } from '../../modules/tooltip';
import { createContextMenu } from '../../modules/context-menu';
import { createIcon } from '../../icons';
/** Classes */
import optimizeClass from './../optimize';
/** Gallery parts */
import { GalleryMedia, GalleryMediaHost } from './media';
import { populateTable, isScrolledIntoView, bindListResize } from './list';
import { bindGalleryInput } from './input';
import { createGalleryDom } from './dom';
/** Helpers */
import { DOM, debounce, encodeUrl, identifyExtension } from '../../helpers';
/** Stylesheet */
import '../../../css/gallery.scss';

/** Constants */
import { Keys } from '../../constant';

/** Types */
import {
	TGalleryDefaults,
	TPageObject,
	TGalleryDataActive,
	TGalleryTableItem,
	IGalleryOptions,
	TUserStorage,
	THTMLElement,
	HTMLElementExtend
} from '../../types';

/**
 * Media gallery
 *
 * Members without `private` are shared with the gallery modules
 * (media, list, input and dom) in this directory.
 */
export default class galleryClass
{
	isVisible: null | boolean;

	container: THTMLElement;

	table: THTMLElement;

	list: THTMLElement;

	private defaults: object;

	items: Array<TGalleryTableItem>;

	private optimize: optimizeClass;

	private page: TPageObject;

	public data: TGalleryDataActive;

	public options: IGalleryOptions;

	/* Media loading and playback for the selected item */
	media = new GalleryMedia(this.createMediaHost());

	constructor(items: Array<TGalleryTableItem>, options: object = {})
	{
		/* Get default values */
		const defaults = this.setDefaults();

		/* Override any default values passed as an option */
		Object.keys(defaults).forEach((key) =>
		{
			if(!Object.prototype.hasOwnProperty.call(options, key))
			{
				options[key] = defaults[key];
			}
		});

		this.isVisible = null;

		/* Set options */
		this.options = options;

		onPageReplace(() =>
		{
			this.media.dispose();
			this.optimize?.destroy();
		});

		/* Initiate */
		this.init(items);

		return this;
	}

	/**
	 * The view of this gallery that `GalleryMedia` works through
	 *
	 * A prototype method (not an arrow field), so it exists when the `media` field is initialized.
	 */
	private createMediaHost(): GalleryMediaHost
	{
		const gallery = this;
		return {
			get container() { return gallery.container; },
			get visible() { return !!gallery.isVisible; },
			get options() { return gallery.options; },
			get selected() { return gallery.data.selected; },
			get volume() { return gallery.options.volume; },
			set volume(volume: number)
			{
				gallery.options.volume = volume;
				eventHooks.trigger('galleryVolumeChange', volume);
			},
			item: index => gallery.items[index],
			takeContinueTime: src =>
			{
				const saved = gallery.options.continue.video;
				if(saved?.src !== src) return null;
				gallery.options.continue.video = null;
				return saved.time;
			},
			clearContinueTime: () => { gallery.options.continue.video = null; },
			setBusy: busy => { gallery.busy(busy); },
			applyDimensions: (index, dimensions) =>
			{
				if(dimensions) gallery.items[index].dimensions = dimensions;
				gallery.apply.itemDimensions(index);
			},
			fitListWidth: wrapper => gallery.update.listWidth(wrapper),
			itemShown: type =>
			{
				gallery.apply.itemInfo(true);
				gallery.data.selected.type = type;
			}
		};
	}

	private setDefaults = (): object =>
	{
		const data: TGalleryDefaults = {};

		/* Valid extensions */
		data.extensions = {
			image: ['jpg', 'jpeg', 'gif', 'png', 'ico', 'svg', 'bmp', 'webp'],
			video: ['mp4', 'webm', 'ogv', 'mov'],
			audio: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus']
		};

		/* Item list */
		data.list = {
			show: true,
			reverse: false
		};

		/* Video */
		data.video = {
			video: null
		};

		/* Performance mode */
		data.performance = false;

		/* Media autoplay */
		data.autoplay = true;

		/* Video volume */
		data.volume = 0;

		/* Verbose */
		data.console = true;

		/* Reverse image search */
		data.reverseOptions = true;

		/* Sharpen images */
		data.sharpen = true;

		/* Mobile mode */
		data.mobile = false;

		/* Fit content to fill space */
		data.fitContent = false;

		/* Encode all characters */
		data.encodeAll = false;

		/* Forced scroll break */
		data.scrollInterval = 35;

		/* Start index */
		data.start = 0;

		/* List alignment */
		data.listAlignment = 0;

		/* Set class variable */
		this.defaults = data;

		return this.defaults;
	};

	/**
	 * Initiates the class
	 * 
	 * Set values, options and call initiating functions
	 */
	private init = (items: Array<TGalleryTableItem>) =>
	{
		/* Create data object */
		this.data = {};

		/* Busy state */
		this.data.busy = false;

		/* Store bound listeners */
		this.data.boundEvents = {};

		/* Scrollbreak state */
		this.data.scrollbreak = false;

		/* Apply prevent default to these keys */
		this.data.keyPrevent = [
			Keys.pageUp,
			Keys.pageDown,
			Keys.arrowLeft,
			Keys.arrowUp,
			Keys.arrowRight,
			Keys.arrowDown
		];

		this.data.selected = {
			src: null,
			ext: null,
			index: null,
			type: null
		};

		this.container = document.body.querySelector(':scope > div.rootGallery');
		this.items = this.options.filter ? this.filterItems(items): items;

		if(this.items.length === 0)
		{
			return false;
		}

		if(!this.exists())
		{
			this.initiate((): void =>
			{
				this.bind();
			});
		} else {
			this.show(true);
		}

		const start = this.options.start > (this.items.length - 1) ? (this.items.length - 1): this.options.start;

		this.navigate(start);

		/* Enable optimizer if enabled */
		if(this.options.performance)
		{
			this.useOptimzer(this.table);
		}

	};


	/**
	 * Checks if an element has a scrollbar
	 */
	private elementHasScrollbar = (element: HTMLElement): boolean =>
	{
		let height = element.getBoundingClientRect().height;
		const style = window.getComputedStyle(element);

		height = ['top', 'bottom'].map((side) =>
		{
			return parseInt(style['margin-' + side], 10);
		}).reduce((total, side) =>
		{
			return total + side;
		}, height);

		return height > window.innerHeight;
	};

	/**
	 * Encodes a URL
	 */
	encodeUrl = (input: string): string =>
		encodeUrl(input, this.options.encodeAll);

	/**
	 * Filters an array of items to keep supported media
	 */
	private filterItems = (items: Array<TGalleryTableItem>) =>
	{
		return items.filter((item: { name: string }): boolean =>
			identifyExtension(item.name, this.options.extensions) !== null);
	};


	/**
	 * Gets the width of the scrollbar
	 */
	private getScrollbarWidth = (): number =>
	{
		if(document.documentElement.classList.contains('overlayScrollArea')) return 0;

		if(!this.elementHasScrollbar(document.body))
		{
			return 0;
		}

		const outer: HTMLDivElement = document.createElement('div');

		DOM.style.set(outer, {
			visibility: 'hidden',
			overflow: 'scroll',
			msOverflowStyle: 'scrollbar'
		});

		document.body.appendChild(outer);

		const inner = document.createElement('div');

		outer.appendChild(inner);

		const scrollbarWidth = (outer.offsetWidth - inner.offsetWidth);

		outer.parentNode.removeChild(outer);

		return scrollbarWidth;
	};

	/**
	 * Limits the body (hides overflow etc.)
	 * 
	 * This allows the gallery to operate without a scrollbar in the background
	 */
	limitBody = (bool = true): void =>
	{
		const body: HTMLElement = document.body,
			root: HTMLElement = document.documentElement,
			scrollpadding: number = this.getScrollbarWidth();

		if(bool === true)
		{
			document.documentElement.setAttribute('gallery-is-visible', '');
			this.isVisible = true;

			this.data.body = {
				'max-height': body.style['max-height'],
				'overflow': body.style.overflow
			};

			if(scrollpadding > 0)
			{
				DOM.style.set(root, {
					'padding-right': scrollpadding + 'px'
				});
			}

			DOM.style.set(body, {
				'overflow': 'hidden'
			});
		} else {
			document.documentElement.removeAttribute('gallery-is-visible');
			createTooltip().hide();
			this.isVisible = false;

			if(Object.prototype.hasOwnProperty.call(this.data, 'body'))
			{
				DOM.style.set(body, {
					'overflow': this.data.body['overflow']
				});
			}

			DOM.style.set(root, {
				'padding-right': 'unset'
			});
		}
	};

	/**
	 * Checks for an active gallery DOM element
	 */
	private exists = (): boolean =>
	{
		this.container = document.body.querySelector(':scope > div.rootGallery');

		return this.container ? true: false;
	};

	/**
	 * Shows or hides the gallery
	 */
	public show = (bool = true, index: null | number = null, items: Array<TGalleryTableItem> = null): void =>
	{
		if(items)
		{
			log.debug('gallery', 'Updating items');

			this.data.selected.index = null;
			this.items = this.options.filter ? this.filterItems(items): items;
			populateTable(this, this.items);
		}

		if(bool === true)
		{
			index = index ?? this.data.selected.index ?? Math.min(this.options.start, this.items.length - 1);
			this.bind().style.display = 'block';

			if(index !== this.data.selected.index || !this.media.ready || this.media.hasVideoPreview(index) || this.media.hasAudioPreview(index))
			{
				const elements: NodeList = this.container.querySelectorAll(
					':scope > div.galleryContent > div.media > div.wrapper img, \
					:scope > div.galleryContent > div.media > div.wrapper video'
				);

				elements.forEach((element: HTMLElement) =>
				{
					element.style.display = 'none';
				});

				this.navigate(index);

				if(items && this.options.performance)
				{
					this.useOptimzer(this.table);
				}
			}
		} else {
			this.media.cancelMediaLoad();
			this.container.querySelectorAll('video').forEach(video => video.pause());
			this.media.suspendAudio();
			this.busy(false);
			this.unbind();
			this.container.style.display = 'none';
		}

		this.limitBody(bool);

		const video: HTMLVideoElement = this.container.querySelector(
			':scope > div.galleryContent > div.media > div.wrapper video'
		);

		if(video)
		{
			if(bool === true && this.media.ready &&
				video.style.display !== 'none')
			{
				let sourceMatch = false;

				if(this.options.continue.video &&
					Object.prototype.hasOwnProperty.call(this.options.continue.video, 'src'))
				{
					sourceMatch = video.querySelector('source').getAttribute('src') === this.options.continue.video.src;
				}

				if(this.options.continue.video && sourceMatch)
				{
					video.currentTime = this.options.continue.video.time;
					this.options.continue.video = null;
				}

				video.muted = false;
				this.media.video.setVolume(video, this.media.video.getVolume());
				if(this.options.autoplay) void playVideo(video);
				else video.pause();
			} else if(bool === false)
			{
				video.pause();
			}
		}

		/* Optimization refreshing */
		if(bool &&
			this.options.performance &&
			this.optimize &&
			this.list &&
			this.table)
		{
			const selectedItem = this.table.querySelector<HTMLElementExtend>('tr.selected');
			const selectedItemTop = selectedItem?._offsetTop;

			if(Number.isFinite(selectedItemTop) && selectedItemTop >= 0)
			{
				if(!(this.list.scrollTop <= selectedItemTop &&
					selectedItemTop <= (this.list.scrollTop + this.list.offsetHeight)))
				{
					this.list.scrollTo(0, selectedItemTop);
				}
			}

			this.optimize.attemptRefresh();
		}
	};

	/**
	 * Sets the busy state (while loading images/videos)
	 */
	busy = (bool?: boolean): boolean =>
	{
		if(bool === true || bool === false)
		{
			this.data.busy = bool;

			const loader: HTMLElement = this.container.querySelector(
				':scope > div.galleryContent > div.media > div.spinner'
			);

			if(bool)
			{
				DOM.style.set(loader, {
					opacity: '1'
				});
			} else {
				loader.style.opacity = '0';
			}
		}

		return this.data.busy;
	};

	/**
	 * Enables the optimizer (performance mode) on the gallery list
	 */
	private useOptimzer = (table: HTMLElement): optimizeClass =>
	{
		/* Removes any previous optimize instances */
		if(this.optimize)
		{
			this.optimize.destroy();
			delete this.optimize;

			eventHooks.unlisten(this.list, 'scroll', 'galleryTableScroll');

			DOM.style.set(this.table, {
				height: 'auto'
			});
		}

		/* Creates a page object for the optimizer */
		const page: TPageObject = {
			update: () =>
			{
				page.windowHeight = window.innerHeight;
				page.windowWidth = window.innerWidth;
				page.scrolledY = window.scrollY;

				return true;
			},
			scope: table
		};


		/* Update function (called on scroll, resize etc.) */
		page.update = () =>
		{
			page.windowHeight = window.innerHeight;
			page.windowWidth = window.innerWidth;
			page.scrolledY = this.list.scrollTop;

			return true;
		};

		/** Initiating update call */
		page.update();

		this.page = page;

		/* Initialize optimize class */
		this.optimize = new optimizeClass({
			page: page,
			table: table,
			scope: [this.list, 'scrollTop']
		});

		/** Remove any previous listeners */
		eventHooks.unlisten(window, 'resize', 'windowGalleryResize');

		/** Listen to window resizing */
		eventHooks.listen(window, 'resize', 'windowGalleryResize', debounce((): void =>
		{
			if(this.options.performance && this.optimize.enabled)
			{
				log.debug('gallery', 'Window resized');
				page.update();
				this.optimize.attemptRefresh();
			}
		}));

		/* The optimizer coalesces scroll events into one frame. */
		eventHooks.listen(this.list, 'scroll', 'galleryTableScroll', (): void =>
		{
			this.optimize.attemptRefresh();
		});

		return this.optimize;
	};


	/**
	 * Updating functions
	 */
	public update = {
		layout: (mobile: boolean = this.options.mobile): void =>
		{
			this.options.mobile = mobile;
			const visible = this.options.list.show && !mobile;
			const content = this.list.parentElement;
			const toggle = content.querySelector<HTMLButtonElement>('.galleryListToggle');
			if((!visible && (this.list.contains(document.activeElement)
				|| document.activeElement?.getAttribute('aria-controls') === this.list.id))
				|| (mobile && document.activeElement === toggle))
			{
				const target = mobile ? this.container.querySelector<HTMLButtonElement>('button[data-action="close"]') : toggle;
				target?.focus({ preventScroll: true });
			}
			toggle.hidden = mobile;
			this.list.toggleAttribute('inert', !visible);
			this.list.setAttribute('aria-hidden', String(!visible));
			content.classList.toggle('list-collapsed', !visible);
			this.update.listToggle(visible, toggle);
			this.update.listWidth();
			if(visible && this.options.performance && this.optimize?.enabled)
				this.optimize.attemptRefresh();
		},
		listToggle: (visible: boolean, element: HTMLElement = this.container.querySelector('button[data-action="toggle"]')): void =>
		{
			if(!element) return;
			const pointsRight = visible !== this.options.list.reverse;
			if(!element.firstElementChild) element.append(createIcon('chevron'));
			element.setAttribute('data-points-right', String(pointsRight));
			element.setAttribute('aria-expanded', String(visible));
			element.setAttribute('aria-label', visible ? 'Hide gallery list' : 'Show gallery list');
		},
		/* Updates the list width */
		listWidth: (wrapper?: HTMLElement): void =>
		{
			wrapper = wrapper || this.container.querySelector(':scope > div.galleryContent > div.media > div.wrapper');

			/* Use the animated media width so fitted images/videos resize with the sidebar. */
			const media = wrapper.parentElement;
			const width = Math.max(0, this.container.clientWidth - media.clientWidth);

			wrapper.style.setProperty('--width-list', `${width}px`);
		}
	};


	/**
	 * Apply functions
	 */
	apply = {
		cache: {
			info: null
		},
		timers: {
			dimensions: null
		},
		/* Sets an item dimension notification on navigate change */
		itemDimensions: (index: number) =>
		{
			const item: TGalleryTableItem = this.items[index];
			let media: HTMLElement = this.container.querySelector('div.media > div.item-info-static');

			if(Object.prototype.hasOwnProperty.call(item, 'dimensions') &&
				item.dimensions.height > 0 &&
				item.dimensions.width > 0)
			{
				if(!media)
				{
					media = DOM.new('div', {
						class: 'item-info-static'
					});

					this.container.querySelector('div.media').appendChild(media);
				}

				media.style.opacity = '1';
				media.style.display = 'inline-block';

				media.textContent = `${item.dimensions.width} x ${item.dimensions.height} (${item.size})`;
			} else if(media) {
				media.style.display = 'none';
			}

			clearTimeout(this.apply.timers.dimensions);

			this.apply.timers.dimensions = setTimeout(() =>
			{
				if(media)
				{
					media.style.opacity = '0';
				}
			}, 3E3);
		},
		/* Displays item information in the top bar */
		itemInfo: (
			update: boolean,
			item: TGalleryTableItem | null = null,
			index: number | null = null,
			max: number | null = null
		): boolean =>
		{
			/* A given item always replaces the cached one; callers without one (media finished loading) use the cache */
			if(item !== null && index !== null && max !== null)
			{
				this.apply.cache.info = [item, index, max];
			} else if(Array.isArray(this.apply.cache.info))
			{
				[item, index, max] = this.apply.cache.info;
			} else {
				return false;
			}

			if(!update) return false;

			const download: HTMLElement = this.container.querySelector(
				'.galleryBar > .galleryBarRight > a.download'
			);

			const left: HTMLElement = this.container.querySelector(
				':scope > div.galleryBar > div.galleryBarLeft'
			);

			const url: string = this.encodeUrl(item.url);

			DOM.attributes.set(download, {
				filename: item.name,
				href: url,
				'aria-label': `Download ${item.name}`
			});

			const name = DOM.new('a', { class: 'galleryFileName', target: '_blank', href: url });
			name.append(DOM.new('span', { text: item.name }));
			const tooltip = createTooltip();
			tooltip.hide();
			tooltip.setDetails(name, item.name, [
				['Size', String(item.size ?? 'Unavailable')],
				['Modified', Number.isFinite(item.modified) ? formatDate(config.get('format.date')[0], item.modified) : 'Unavailable']
			]);
			left.replaceChildren(DOM.new('span', { text: `${index + 1} / ${max}` }), name);

			if(Object.prototype.hasOwnProperty.call(item, 'size') && !this.options.mobile)
			{
				left.append(DOM.new('span', { text: item.size }));
			}

			return true;
		}
	};


	/**
	 * Calculates the navigational index
	 */
	private calculateIndex = (current: number, change: number, max: number): number =>
	{
		let adjusted = (current + change);

		if(adjusted > max)
		{
			adjusted = (adjusted - max) - 1;
		}

		if(adjusted < 0)
		{
			adjusted = max - (Math.abs(adjusted) - 1);
		}

		if(adjusted < 0 || adjusted > max)
		{
			return this.calculateIndex(current, (max - adjusted), max);
		}

		return adjusted;
	};


	/**
	 * Navigates the gallery
	 */
	navigate = (index: number, step: number = null): boolean | void =>
	{
		log.debug('gallery', 'Navigation requested', { index, step, busy: this.busy() });

		/* Set maximum navigation index */
		const max = this.items.length - 1;

		/* Index defaulting */
		if(index === null)
		{
			index = this.data.selected.index;
		}

		/* Step defaulting */
		if(step !== null)
		{
			index = this.calculateIndex(index, step, max);
		}

		if(this.data.selected.index === index && this.media.active
			&& !this.media.hasVideoPreview(index) && !this.media.hasAudioPreview(index))
		{
			return false;
		}

		const item = this.items[index];
		const encodedItemSource = this.encodeUrl(item.url);
		const { request, audioStartTime } = this.media.begin(encodedItemSource);

		const contentContainer: HTMLElement = this.container.querySelector(':scope > div.galleryContent');

		/* Select video and image elements */
		const image: HTMLImageElement = contentContainer.querySelector(':scope > div.media > div.wrapper img'),
			video: HTMLVideoElement = contentContainer.querySelector(':scope > div.media > div.wrapper video');

		/* Select list, table and table items */
		const list: HTMLElement = contentContainer.querySelector(':scope > div.list'),
			table: HTMLElement = list.querySelector('table'),
			element: HTMLElementExtend = table.querySelector(`tr:nth-child(${index + 1})`);

		contentContainer.querySelectorAll('video').forEach(video => video.pause());
		this.data.selected.index = index;
		this.data.selected.src = encodedItemSource;
		this.data.selected.ext = (identifyExtension(item.name, this.options.extensions)?.[0] as string) ?? null;

		/* Remove previously selected */
		if(table.querySelector('tr.selected'))
		{
			table.querySelector('tr.selected').classList.remove('selected');
		}

		/* Select element */
		element.classList.add('selected');

		/* Set item information */
		this.apply.itemInfo((!image && !video) ? true: false, item, index, max + 1);

		let hasScrolled = false;

		const useScrollOptimize: boolean = this.options.performance
				&& this.optimize
				&& this.optimize.enabled;

		if(useScrollOptimize && element.classList.contains('hid-row') && element._offsetTop >= 0)
		{
			const scrollPosition = element._offsetTop - (list.offsetHeight / 2);
			/* Scroll to a hidden row as a result of optimization */
			list.scrollTo(0, scrollPosition >= 0 ? scrollPosition: 0);

			/* Set variable to indicate that we've scrolled here instead */
			hasScrolled = true;
		}

		/* Use default `scrollto` if item is out of view */
		if(!hasScrolled && !isScrolledIntoView(list, element))
		{
			list.scrollTo(0, element.offsetTop);
		}

		/* Trigger gallery item change event */
		eventHooks.trigger('galleryItemChanged', {
			source: encodedItemSource,
			index, image, video
		});


		return this.media.load(index, item, encodedItemSource, audioStartTime, request);
	};


	/**
	 * Prepares a listener to be removed on gallery unbind
	 */
	removeOnUnbind = (
		selector: HTMLElement,
		events: Array<string> | string,
		id: string): void =>
	{
		this.data.boundEvents[id] = {
			selector, events
		};
	};

	/**
	 * Unbinds gallery listeners (called on gallery hide)
	 */
	private unbind = (): void =>
	{
		createContextMenu().hide();
		if(this.data.listDragged)
		{
			this.data.listDragged = false;
			this.list.parentElement.classList.remove('list-resizing');
			this.data.listDrag.removeAttribute('dragged');
			document.body.style.cursor = '';
			this.list.style.pointerEvents = '';
			this.container.querySelector<HTMLElement>('.media > .wrapper').style.pointerEvents = '';
		}
		Object.keys(this.data.boundEvents).forEach((eventId: string) =>
		{
			const { selector, events }: {
				selector: HTMLElement,
				events: Array<string> | string
			} = this.data.boundEvents[eventId];

			eventHooks.unlisten(selector, events, eventId);
		});

		this.data.boundEvents = {};

		eventHooks.trigger('galleryUnbound');
	};

	/**
	 * Scrollbreak
	 */
	scrollBreak = (): void =>
	{
		this.data.scrollbreak = false;
	};

	/**
	 * Toggles the visibility of the list of items
	 */
	toggleList = (): boolean =>
	{
		if(this.options.mobile) return false;
		const visible = !this.options.list.show;
		const client: TUserStorage = user.get();
		client.gallery.listState = visible ? 1 : 0;
		user.set(client);
		this.options.list.show = visible;
		this.update.layout();

		return visible;
	};

	/**
	 * Binds listeners (called on create, show etc.)
	 */
	private bind = (): HTMLElement =>
	{
		this.unbind();

		bindListResize(this);
		bindGalleryInput(this);

		/* Dispatches a `bound` event */
		eventHooks.trigger('galleryBound', true);

		return this.container;
	};

	/**
	 * Creates the gallery elements, populates the table etc.
	 */
	private initiate = (callback: (state?: boolean) => void): void =>
	{
		createGalleryDom(this);

		callback(true);
	};
}
