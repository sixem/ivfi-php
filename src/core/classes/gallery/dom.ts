/** Vendors */
import cookies from 'js-cookie';
/** Modules */
import { createOverlayScrollbar } from '../../modules/scrollbar';
import { onPageReplace } from '../../modules/lifecycle';
import { createIcon } from '../../icons';
/** Helpers */
import { DOM } from '../../helpers';
/** List */
import { populateTable } from './list';

/** Constants */
import { CookieKey } from '../../constant';

/** Types */
import { TUserStorage } from '../../types';
import type galleryClass from './index';

/**
 * Adds the top bar buttons (download, previous/next on desktop, close)
 */
const barConstruct = (bar: HTMLElement, mobile: boolean): HTMLElement =>
{
	/* Create `download` button */
	const download = DOM.new('a', {
		'class': 'download',
		'download': '',
		'aria-label': 'Download current item'
	});
	download.append(createIcon('download'));
	bar.append(download);

	if(!mobile)
	{
		/* Create `previous` button */
		const previous = DOM.new('button', {
			type: 'button',
			'data-action': 'previous',
			'aria-label': 'Previous item'
		});
		previous.append(createIcon('arrow-left'));
		bar.append(previous);

		/* Create `next` button */
		const next = DOM.new('button', {
			type: 'button',
			'data-action': 'next',
			'aria-label': 'Next item'
		});
		next.append(createIcon('arrow-left'));
		bar.append(next);

	}

	/* Create `close` button */
	const close = DOM.new('button', {
		type: 'button',
		'data-action': 'close',
		'aria-label': 'Close gallery'
	});
	close.append(createIcon('close'));
	bar.append(close);

	return bar;
};

/**
 * Creates the gallery elements and populates the list
 */
export const createGalleryDom = (gallery: galleryClass): void =>
{
	/* Fix body overflow and paddings */
	gallery.limitBody(true);

	/* Create main container */
	gallery.container = DOM.new('div', {
		class: 'rootGallery'
	});

	document.body.prepend(gallery.container);

	/* Create gallery top bar */
	const top: HTMLElement = DOM.new('div', {
		class: 'galleryBar'
	});

	gallery.container.append(top);

	/* Create left area of top bar */
	top.append(DOM.new('div', {
		class: 'galleryBarLeft'
	}));

	/* Create right area of top bar */
	top.append(barConstruct(DOM.new('div', {
		class: 'galleryBarRight'
	}), gallery.options.mobile));

	/* Create content (media) outer container */
	const content: HTMLElement = DOM.new('div', {
		class: 'galleryContent' + (gallery.options.list.reverse ? ' reversed': '')
	});
	const listVisible = gallery.options.list.show && !gallery.options.mobile;
	content.classList.toggle('list-collapsed', !listVisible);

	gallery.container.append(content);

	const media: HTMLElement = DOM.new('div', {
		class: 'media'
	});

	/* Create list */
	const list: HTMLElement = DOM.new('div', {
		class: 'ns list',
		id: 'gallery-list',
		'aria-label': 'Gallery files',
		'aria-hidden': String(!listVisible)
	});
	list.toggleAttribute('inert', !listVisible);
	const listToggle = DOM.new('button', {
		type: 'button', class: 'galleryListToggle', 'data-action': 'toggle',
		'aria-controls': list.id, 'aria-keyshortcuts': 'L'
	});
	listToggle.hidden = gallery.options.mobile;
	gallery.update.listToggle(listVisible, listToggle);
	media.append(listToggle);

	/* Add to content container, respecting list reverse status */
	content.append(gallery.options.list.reverse ? list: media);
	content.append(gallery.options.list.reverse ? media: list);

	/* Create dragable element on list edge */
	gallery.data.listDrag = DOM.new('div', {
		class: 'drag'
	});

	list.append(gallery.data.listDrag);

	/* Declare variables */
	gallery.data.list = list;
	gallery.data.listDragged = false;

	/* Get user storage */
	const client: TUserStorage = JSON.parse(
		cookies.get(CookieKey)
	);

	try
	{
		/* Get gallery list width */
		const width: number = JSON.parse(
			client.gallery.listWidth.toString().toLowerCase()
		);

		/* If list width is settable */
		if(width && parseInt(width.toString()) > (window.innerWidth / 2))
		{
			client.gallery.listWidth = Math.floor(window.innerWidth / 2);

			cookies.set(CookieKey, JSON.stringify(client), {
				sameSite: 'lax',
				expires: 365
			});
		}

		if(width)
		{
			content.style.setProperty('--gallery-list-size', `${width}px`);
		}
	} catch (e: unknown) {
		client.gallery.listWidth = false;

		cookies.set(CookieKey, JSON.stringify(client), {
			sameSite: 'lax',
			expires: 365
		});
	}

	/* Create mobile navigation (left & right) */
	if(gallery.options.mobile === true)
	{
		const navigateLeft: HTMLElement = DOM.new('div', {
			'class': 'screenNavigate navigateLeft',
			'data-action': 'previous'
		});

		const navigateRight: HTMLElement = DOM.new('div', {
			'class': 'screenNavigate navigateRight',
			'data-action': 'next'
		});

		const leftIcon = DOM.new('span');
		const rightIcon = DOM.new('span');
		leftIcon.append(createIcon('arrow-left'));
		rightIcon.append(createIcon('arrow-left'));
		navigateLeft.append(leftIcon);
		navigateRight.append(rightIcon);

		content.append(navigateRight, navigateLeft);
	}

	media.append(DOM.new('div', {
		class: 'wrapper' + (gallery.options.fitContent ? ' fill': '')
	}));

	media.append(DOM.new('div', {
		class: 'spinner'
	}));

	/* Create list table */
	const table = DOM.new('table', {
		cellspacing: '0'
	});

	table.append(DOM.new('tbody'));

	list.append(table);

	/* Add items to list */
	populateTable(gallery, gallery.items);

	createOverlayScrollbar(list, {
		label: 'Gallery list scroll position', parent: gallery.container,
		hoverOnly: true, shadows: true, layoutElement: media
	});
	const layout = new ResizeObserver(() => gallery.update.listWidth());
	layout.observe(media);
	onPageReplace(() => layout.disconnect());
};
