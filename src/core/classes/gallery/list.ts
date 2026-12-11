/** Vendors */
import cookies from 'js-cookie';
/** Modules */
import { log } from '../../modules/logger';
import { eventHooks } from '../../modules/event-hooks';
/** Helpers */
import { DOM } from '../../helpers';

/** Constants */
import { CookieKey } from '../../constant';

/** Types */
import { TGalleryTableItem } from '../../types';
import type galleryClass from './index';

/**
 * Populates the gallery list table
 */
export const populateTable = (gallery: galleryClass, items: Array<TGalleryTableItem>, table?: HTMLElement): HTMLElement =>
{
	log.debug('gallery', `Populating list with ${items.length} items`);

	table = table || gallery.container.querySelector(
		'div.galleryContent > div.list > table'
	);

	const buffer: Array<string> = [];

	for(let i = 0; i <= items.length - 1; i++)
	{
		const row = DOM.new('tr');
		row.appendChild(DOM.new('td', { text: items[i].name }));
		buffer[i] = row.outerHTML;
	}

	/* Set directly all at once instead of appending (faster .. ? probably?) */
	table.innerHTML = (buffer.join(''));

	gallery.list = gallery.container.querySelector('div.galleryContent > div.list');
	gallery.table = table;

	return table;
};

/**
 * Checks if a list item is scrolled into view
 */
export const isScrolledIntoView = (container: HTMLElement, element: HTMLElement): boolean =>
{
	const parent = {
		scrolled: container.scrollTop,
		height: container.offsetHeight
	};

	const child = {
		offset: element.offsetTop,
		height: (element.children[0] as HTMLElement).offsetHeight
	};

	log.debug('gallery', 'Checking item visibility', { parent, child });

	return child.offset >= parent.scrolled &&
		(child.offset + child.height) <= (parent.scrolled + parent.height);
};

/**
 * Lets the list edge be dragged to resize the list (width is saved to the preferences cookie)
 */
export const bindListResize = (gallery: galleryClass): void =>
{
	eventHooks.listen(gallery.data.listDrag, 'mousedown', 'galleryListMouseDown', (event: MouseEvent): void =>
	{
		if(event.button !== 0) return;
		event.preventDefault();
		gallery.data.listDragged = true;
		gallery.list.parentElement.classList.add('list-resizing');

		const windowWidth = window.innerWidth,
			startX = event.clientX,
			startWidth = gallery.data.list.getBoundingClientRect().width,
			wrapper: HTMLElement = gallery.container.querySelector(':scope > div.galleryContent > div.media > div.wrapper');

		/* Set cursors and pointer events */
		DOM.style.set(document.body, {
			'cursor': 'w-resize'
		});

		DOM.style.set(wrapper, {
			'pointer-events': 'none'
		});

		if(gallery.list)
		{
			DOM.style.set(gallery.list, {
				'pointer-events': 'none'
			});
		}

		/* Remove `dragged` attribute */
		if(gallery.data.listDrag)
		{
			gallery.data.listDrag.setAttribute('dragged', 'true');
		}

		/* Listens for `mousemove` - this changes the width of the list */
		eventHooks.listen('body > div.rootGallery', 'mousemove', 'galleryListMouseMove', (event: MouseEvent): void =>
		{
			const x = event.clientX;

			if(x < windowWidth)
			{
				const width = startWidth + (x - startX) * (gallery.options.list.reverse ? 1 : -1);

				requestAnimationFrame((): void =>
				{
					gallery.list.parentElement.style.setProperty('--gallery-list-size', `${width}px`);
				});
			}
		}, {
			onAdd: gallery.removeOnUnbind
		});
	}, {
		onAdd: gallery.removeOnUnbind
	});

	eventHooks.listen('body > div.rootGallery', 'mouseup', 'galleryListMouseUp', (): void =>
	{
		if(gallery.data.listDragged === true)
		{
			eventHooks.unlisten('body > div.rootGallery', 'mousemove', 'galleryListMouseMove');

			const wrapper: HTMLElement = gallery.container.querySelector(
				':scope > div.galleryContent > div.media > div.wrapper'
			);

			/* Unset cursors and pointer events */
			DOM.style.set(document.body, {
				'cursor': ''
			});

			DOM.style.set(wrapper, {
				'pointer-events': 'auto'
			});

			if(gallery.list)
			{
				DOM.style.set(gallery.list, {
					'pointer-events': 'auto'
				});
			}

			/* Remove `dragged` attribute */
			if(gallery.data.listDrag)
			{
				gallery.data.listDrag.removeAttribute('dragged');
			}

			const lw = Math.round(gallery.list.getBoundingClientRect().width);
			gallery.list.parentElement.classList.remove('list-resizing');

			log.debug('gallery', `List width saved: ${lw} px`);

			if(lw > 100)
			{
				const client = JSON.parse(cookies.get(CookieKey));

				client.gallery.listWidth = lw;

				cookies.set(CookieKey, JSON.stringify(client), {
					sameSite: 'lax',
					expires: 365
				});

				gallery.update.listWidth(wrapper);
			}

			gallery.data.listDragged = false;
		}
	}, {
		onAdd: gallery.removeOnUnbind
	});
};
