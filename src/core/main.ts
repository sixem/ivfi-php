/** Vendors */
import './vendors/swiped-events';
/** Config */
import { config, user } from './config/config';
import data from './config/data';
import { selector } from './classes/selector';
/** Modules */
import { log } from './modules/logger';
import { eventHooks } from './modules/event-hooks';
import { onPageReplace } from './modules/lifecycle';
import { enablePreviewSound } from './helpers/previewUtils';
import { createOverlayScrollbar } from './modules/scrollbar';
import { createRowSelection } from './modules/row-selection';
import { createTooltip } from './modules/tooltip';
import { createToast } from './modules/toast';
import { bindTableContextMenu } from './components/main/context-menu';
import { bindSelectionSummary } from './components/main/selection-summary';
/** Setup */
import { setupTableOptimizer } from './setup/table-optimizer';
import { setupHoverPreviews } from './setup/hover-previews';
import { setupSinglePageNavigation } from './setup/single-page';
/** Components */
import {
	componentGallery,
	componentSettings,
	componentFilter,
	componentBind,
	componentMain
} from './components';
import { createFilterControls } from './components/filter/controls';

/** Helpers */
import {
	debounce,
	isMobileViewport
} from './helpers';

/** Types */
import { ITableRowMI } from './types';

/** Stylesheets */
import '../css/root.scss';
import '../css/fonts.scss';
import '../css/main.scss';

/* Keep managed media exclusive without loading or polling inactive players. */
const pauseOtherMedia = (event: Event) =>
{
	const playing = event.target;
	if(!(playing instanceof HTMLMediaElement)
		|| !playing.closest('.preview-container, .rootGallery, .audioCard')) return;
	document.querySelectorAll<HTMLMediaElement>('.preview-container video, .rootGallery video, .audioCard audio').forEach(media =>
	{
		if(media !== playing && !media.paused) media.pause();
	});
};
document.addEventListener('play', pauseOtherMedia, true);
onPageReplace(() => document.removeEventListener('play', pauseOtherMedia, true));

/* References */

/* Disable media play */
try
{
	navigator.mediaSession.setActionHandler('play', null);
} catch(error)
{
	log.debug('media', 'Media Session controls are unavailable', error);
}

/* Set main component in data */
data.components.main = componentMain;

componentMain.selection = createRowSelection(selector.use('TABLE') as HTMLElement, () =>
{
	const optimizer = data.instances.optimize.main;
	return optimizer.enabled ? optimizer.rows : Array.from((selector.use('TABLE') as HTMLElement).querySelectorAll<HTMLElement>('tbody > tr'));
}, config.get('selection.enabled') !== false);

/* Set page dom object */
data.layer.main = {
	windowHeight : window.innerHeight,
	windowWidth : window.innerWidth,
	scrolledY : window.scrollY,
	/**
 	* Updates page data (dimensions etc) — called on resize etc.
 	*/
	update : () =>
	{
		const table = (selector.use('TABLE_CONTAINER') as HTMLElement);
		const topBar = document.body.querySelector(':scope > div.topBar') as HTMLElement;
		document.documentElement.style.setProperty('--topbar-height', `${topBar.offsetHeight}px`);

		data.layer.main.windowHeight = window.innerHeight;
		data.layer.main.windowWidth = window.innerWidth;
		data.layer.main.scrolledY = window.scrollY;
		data.layer.main.tableWidth = table.offsetWidth;

		return true;
	}
};

createOverlayScrollbar(window, {
	label: 'Page scroll position',
	header: document.body.querySelector(':scope > div.topBar')
});

/* Account for the scrollbar width change */
data.layer.main.update();

/* Enable performance mode */
setupTableOptimizer();

/**
 * Filter change event
 */
eventHooks.listen(selector.use('FILTER_INPUT') as HTMLElement, 'input', 'filterInput', (e) =>
{
	data.components.filter.apply(e.currentTarget.value);
});

/**
 * Readme toggle event
 */
if(selector.use('README_CONTAINER'))
{
	eventHooks.listen(selector.use('README_CONTAINER') as HTMLElement, 'toggle', 'toggledReadme', (e) =>
	{
		const client = user.get();

		if(!client.readme)
		{
			client.readme = {};
		}
	
		client.readme.toggled = e.target.hasAttribute('open');
	
		user.set(client);
	
		/**
		 * Refresh performance rows
		 * 
		 * This is done because long readme content can lead to a deep set of
		 * rows previously being out of view, becoming "visible" without the
		 * optimizer rendering them as visible.
		 */
		if(data.instances.optimize.main.enabled)
		{
			data.instances.optimize.main.attemptRefresh();
		}
	});
}

/**
 * Item click event (show gallery if enabled and table sort)
 */
eventHooks.listen(selector.use('TABLE') as HTMLElement, 'click', 'sortClick', (event: MouseEvent) =>
{
	const eventTarget: HTMLElement = event.target as HTMLElement;
	const previewLink = eventTarget.closest<HTMLAnchorElement>('a.preview');
	const currentPreview = data.preview.data;
	if(previewLink && currentPreview?.type === 'VIDEO' && currentPreview.loaded
		&& previewLink.getAttribute('href') === currentPreview.src
		&& enablePreviewSound(event, currentPreview.element as HTMLVideoElement)) return;

	const sortButton = eventTarget.closest<HTMLButtonElement>('button[sortable]');
	if(sortButton)
	{
		data.components.main.sortTableColumn(sortButton);

	} else if(config.get('gallery.enabled') === true
		&& eventTarget.tagName === 'A'
		&& eventTarget.className == 'preview')
	{
		event.preventDefault();

		let index = 0;

		if(data.instances.optimize.main.enabled)
		{
			/* Get `tr` parent */
			const parent: ITableRowMI = (eventTarget.closest('tr') as HTMLElement);

			/* Check for a index property, use as index if found */
			if(parent._mediaIndex) index = parent._mediaIndex;
		} else {
			(selector.use('TABLE') as HTMLElement).querySelectorAll<HTMLAnchorElement>(
				'tr.file:not(.filtered) a.preview'
			).forEach((element, i) =>
			{
				if(eventTarget === element) index = i;
			});
		}

		data.components.gallery.load(index);
	}
});

/**
 * Re-check mobile sizing on resize
 */
eventHooks.listen(window, 'resize', 'windowResize', debounce((): void =>
{
	log.debug('layout', 'Window resized');

	/** Get mobile status */
	const isMobile = isMobileViewport();

	if(config.get('mobile') !== isMobile)
	{
		/** Update mobile status */
		config.set('mobile', isMobile);

		log.info('layout', `Switched to ${isMobile ? 'mobile' : 'desktop'} view`);
	}

	if(data.instances.gallery)
	{
		data.instances.gallery.update.layout(isMobile);
	}

	/* Update page values */
	data.layer.main.update();

	/* Refresh performance rows */
	if(data.instances.optimize.main.enabled)
	{
		data.instances.optimize.main.attemptRefresh();
	}
}));

/* Create preview events if enabled (and not on mobile) */
setupHoverPreviews();

/* Load directories without a full page reload if enabled */
setupSinglePageNavigation();

/* Assign components */
data.components.settings = new componentSettings();
data.components.gallery = new componentGallery();
data.components.bind = new componentBind();
data.components.filter = componentFilter;

/* Create references for bind functions */
data.components.main.bind = data.components.bind.load;
data.components.main.unbind = data.components.bind.unbind;

/* Initiate listeners */
data.components.main.bind();

/* Load modification dates */
data.components.main.dates.load();

/* Add the filter controls using the shared icons. */
createFilterControls();

/* Create toolbar actions */
data.components.main.toolbar.create();

createTooltip();
createToast();
bindTableContextMenu(selector.use('TABLE') as HTMLElement, componentMain.selection);
bindSelectionSummary(componentMain.selection);

/* Load sorting indicators */
componentMain.sort.load();

/* Remove loading state */
document.body.removeAttribute('is-loading');

/* Listen to gallery `bound` event */
eventHooks.subscribe('galleryBound', 'mainUnbind', () =>
{
	/* Gallery is bound, unbind main event handlers */
	data.components.main.unbind();
});

/* Listen to gallery `unbound` event */
eventHooks.subscribe('galleryUnbound', 'mainBind', () =>
{
	/* Gallery is unbound, rebind main event handlers */
	data.components.main.bind();
});

log.debug('config', 'Loaded', config.data);
log.info('main', 'Ready. Enable Verbose in DevTools for detailed diagnostics.');
