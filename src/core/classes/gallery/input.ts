/** Vendors */
import { SwipeEvent } from '../../vendors/swiped-events';
/** Modules */
import { log } from '../../modules/logger';
import { eventHooks } from '../../modules/event-hooks';
import { showFileContextMenu, notifyDownloadStarted } from '../../modules/file-actions';
/** Helpers */
import { DOM } from '../../helpers';

/** Constants */
import { Keys } from '../../constant';

/** Types */
import type galleryClass from './index';

/** Approximate height of the native video control bar (seek bar and buttons), in px */
const VIDEO_CONTROLS_HEIGHT = 48;

/**
 * Whether a swipe began on a media control, where a quick drag means seeking or
 * changing volume rather than navigating (e.g. the audio card sliders, or the
 * native control bar along the bottom of a video, which lives inside the element)
 */
const swipeStartedOnControl = (e: SwipeEvent): boolean =>
{
	const target = e.target as HTMLElement;

	if(target.closest('input, button, select, textarea, a')) return true;

	if(target instanceof HTMLVideoElement && target.controls)
	{
		return e.detail.yStart >= target.getBoundingClientRect().bottom - VIDEO_CONTROLS_HEIGHT;
	}

	return false;
};

/**
 * Handles keypresses
 */
const handleKey = (gallery: galleryClass, key: string, callback: (prevent: boolean) => void) =>
{
	log.debug('gallery', 'Keyboard input', key);

	if(key === Keys.escape)
	{
		/* Close gallery on `escape` */
		gallery.show(false);
	} else if(key === Keys.arrowDown
		|| key === Keys.pageDown
		|| key === Keys.arrowRight)
	{
		if(key === Keys.arrowRight && gallery.media.audioCard)
		{
			gallery.media.audioCard.seek(gallery.media.audioCard.media.currentTime + 5);
		} else if(key === Keys.arrowRight && gallery.media.ready && gallery.data.selected.type === 1)
		{
			/* Seek (+) video on `arrowRight` (video elements) */
			if(gallery.media.video.seek(5)) gallery.navigate(null, 1);
		} else {
			/* Next gallery item on `arrowRight` (image elements) */
			gallery.navigate(null, 1);
		}
	} else if(key === Keys.arrowUp
		|| key === Keys.pageUp
		|| key === Keys.arrowLeft)
	{
		if(key === Keys.arrowLeft && gallery.media.audioCard)
		{
			gallery.media.audioCard.seek(gallery.media.audioCard.media.currentTime - 5);
		} else if(key === Keys.arrowLeft && gallery.media.ready && gallery.data.selected.type === 1)
		{
			/* Seek (-) video on `arrowLeft` (video elements) */
			if(gallery.media.video.seek(-5)) gallery.navigate(null, -1);
		} else {
			/* Previous gallery item on `arrowLeft` (image elements) */
			gallery.navigate(null, -1);
		}
	} else if(key === 'Space' && gallery.media.audioCard)
	{
		gallery.media.audioCard.toggle();
	} else if(key === Keys.l)
	{
		/* Toggle list on `l` */
		gallery.toggleList();
	}

	callback(gallery.data.keyPrevent.includes(key));
};

/**
 * Binds actions, list clicks, swipes, scroll and keyboard navigation
 * (listeners are removed again when the gallery is unbound)
 */
export const bindGalleryInput = (gallery: galleryClass): void =>
{
	/* Add action events */
	eventHooks.listen('body > div.rootGallery', 'click', 'galleryContainerClick', (event: MouseEvent) =>
	{
		const target = event.target as HTMLElement;
		const download = target.closest<HTMLAnchorElement>('a.download[download][href]');
		if(download && event.button === 0 && !event.defaultPrevented)
		{
			notifyDownloadStarted(download.getAttribute('filename'));
		}

		const eventTarget = target.closest<HTMLElement>('[data-action]');
		if(eventTarget)
		{
			/* Current action */
			const action = eventTarget.getAttribute('data-action').toLowerCase();
		
			/* Translate action */
			const translate = {
				next: ((): void =>
				{
					gallery.navigate(null, 1);
				}),
				previous: ((): void =>
				{
					gallery.navigate(null, -1);
				}),
				toggle: ((): void =>
				{
					gallery.toggleList();
				}),
				close: ((): void =>
				{
					gallery.show(false);
				})
			};

			/* Call action if present */
			if(translate[action])
			{
				translate[action]();
			}
		}
	}, {
		onAdd: gallery.removeOnUnbind
	});

	/* List item click listener */
	eventHooks.listen('body > div.rootGallery > div.galleryContent \
		> div.list table', 'click', 'listNavigateClick', (event: MouseEvent): void =>
	{
		if((event.target as HTMLElement).tagName === 'TD')
		{
			gallery.navigate(DOM.getIndex((event.target as HTMLElement).closest('tr')));

		} else if((event.target as HTMLElement).tagName === 'TR')
		{
			gallery.navigate(DOM.getIndex((event.target as HTMLElement)));
		}
	}, {
		onAdd: gallery.removeOnUnbind
	});

	eventHooks.listen(gallery.table, 'contextmenu', 'galleryListContextMenu', (event: MouseEvent): void =>
	{
		const row = (event.target as Element).closest<HTMLElement>('tr');
		if(!row || row.closest('table') !== gallery.table) return;
		const item = gallery.items[DOM.getIndex(row)];
		if(!item?.url) return;
		event.preventDefault();
		const keyboard = event.clientX === 0 && event.clientY === 0;
		showFileContextMenu({ name: item.name, url: gallery.encodeUrl(item.url) }, row,
			keyboard ? null : { x: event.clientX, y: event.clientY }, keyboard);
	}, {
		onAdd: gallery.removeOnUnbind
	});

	/* Gallery media click listener */
	eventHooks.listen('body > div.rootGallery > div.galleryContent \
		> div.media', 'click', 'mediaClick', (event: MouseEvent) =>
	{
		if((event.target as Element).closest('.audioCard, .galleryListToggle, .galleryVideoError')) return;
		/* Hide gallery if media background is clicked */
		if(!['IMG', 'VIDEO', 'A'].includes((event.target as HTMLElement).tagName))
		{
			gallery.show(false);
		}
	}, {
		onAdd: gallery.removeOnUnbind
	});

	/* Used to create a scroll break to avoid accidental multi-swipes */
	let swipeTimeout: null | number = null;
	let swipeBreak = false;

	if(gallery.options.mobile === true)
	{
		const swipeTarget = document.querySelector('body > div.rootGallery div.wrapper');

		/* Handle swipe events */
		swipeTarget.addEventListener('swiped', (e: SwipeEvent) =>
		{
			if(swipeStartedOnControl(e)) return;

			clearTimeout(swipeTimeout);

			if(!swipeBreak)
			{
				if(e.detail.dir === 'down' || e.detail.dir === 'right')
				{
					/** Navigate forwards */
					gallery.navigate(null, -1);

					swipeBreak = true;
				} else if(e.detail.dir === 'up' || e.detail.dir === 'left')
				{
					/** Navigate backwards */
					gallery.navigate(null, 1);

					swipeBreak = true;
				}
			}
			
			/** Effectively locks swiping for 200 ms */
			swipeTimeout = window.setTimeout(() =>
			{
				swipeBreak = false;
			}, 200);
		});
	}

	/* Scroll navigation listener */
	eventHooks.listen(
		'body > div.rootGallery  > div.galleryContent > div.media',
		['scroll', 'DOMMouseScroll', 'mousewheel'], 'galleryScrollNavigate', 
		(event: WheelEvent): void | boolean =>
		{
			if((event.target as Element).closest('.audioCard, .galleryListToggle')) return;
			if(gallery.options.scrollInterval > 0 && gallery.data.scrollbreak === true)
			{
				return false;
			}

			gallery.navigate(null, (event.detail > 0 || event.deltaY > 0) ? 1 : -1);

			if(gallery.options.scrollInterval > 0)
			{
				gallery.data.scrollbreak = true;

				setTimeout(() => gallery.scrollBreak(), gallery.options.scrollInterval);
			}
		}, {
			onAdd: gallery.removeOnUnbind
		});

	/* Handles `keyup` events in the gallery (well - document, but unbinds on close) */
	eventHooks.listen(window, 'keyup', 'galleryKeyUp', (event: KeyboardEvent): void =>
	{
		if(event.code !== Keys.escape && (event.target as Element).closest?.('.audioCard input, .audioCard button')) return;
		if((event.target as Element).closest?.('.galleryListToggle') && ['Space', 'Enter'].includes(event.code)) return;
		if(document.documentElement.hasAttribute('context-menu-is-visible')
			|| document.documentElement.hasAttribute('dialog-is-visible')) return;

		handleKey(gallery, event.code, (prevent: boolean) =>
		{
			if(prevent)
			{
				event.preventDefault();
			}
		});
	}, {
		onAdd: gallery.removeOnUnbind
	});

	/* Handles `keydown` events */
	eventHooks.listen(window, 'keydown', 'galleryKeyDown', (event: KeyboardEvent): void =>
	{
		if(event.code !== Keys.escape && (event.target as Element).closest?.('.audioCard input, .audioCard button')) return;
		if((event.target as Element).closest?.('.galleryListToggle') && ['Space', 'Enter'].includes(event.code)) return;
		if(document.documentElement.hasAttribute('context-menu-is-visible')
			|| document.documentElement.hasAttribute('dialog-is-visible')) return;

		if(gallery.data.keyPrevent.includes(event.code) || (event.code === 'Space' && gallery.media.audioCard))
		{
			event.preventDefault();
		}

		if(event.code === Keys.g)
		{
			gallery.show(false);
		}
	}, {
		onAdd: gallery.removeOnUnbind
	});
};
