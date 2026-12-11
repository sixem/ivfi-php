/** Config */
import { config } from '../config/config';
import data from '../config/data';
import { selector } from '../classes/selector';
/** Modules */
import { log } from '../modules/logger';
import { eventHooks } from '../modules/event-hooks';
import { disposePage } from '../modules/lifecycle';

/** Types */
import { IWindowGlobals, IDocumentGlobals } from '../types';

/**
 * Enables navigating between directories without full page reloads (`single_page`)
 */
export const setupSinglePageNavigation = (): void =>
{
	if(!config.get('singlePage')) return;


	let isNavigating = false;

	const pageNavigate = (location: string, pushState = true) =>
	{
		if(isNavigating)
		{
			return;
		} else {
			isNavigating = true;
		}
		
		/* Get location data */
		const windowProtocol = window.location.protocol,
			windowPort = window.location.port,
			windowHostName = window.location.hostname + (
				(windowPort && windowPort !== '80'
					|| windowPort !== '443') ? ':' + windowPort : ''
			),
			windowSubPath = location.replace(/([^:]\/)\/+/g, '$1').replace(/^\/|\/$/g, '');

		/* Construct upcoming title and URL */
		const nextLocation = `${windowProtocol}//${windowHostName}/${windowSubPath ? windowSubPath + '/' : ''}`,
			nextTitle = config.get('format').title.replace('%s', `/${windowSubPath}/`);

		/* Create POST body */
		const postData = Object.entries({
			navigateType: 'dynamic'
		}).map((([key, value], index) => `${index > 0 ? '&' : ''}${key}=${value}`)).join('');

		/* Avoid any new previews */
		data.preview.isLoadable = false;

		/* Create spinner */
		const indicator: HTMLElement = document.createElement('div');
		indicator.classList.add('navigateLoad');
		document.body.prepend(indicator);

		setTimeout(() => indicator.style.opacity = '1', 10);

		/**
		 * [Resets the loading state]
		 * 
		 * Even though every attempt at navigating will
		 * result in either a successful "redirect" or a forced
		 * redirect through `window.location` replacing, browsers
		 * will still save the state of the previous page in the cache.
		 * 
		 * This can result in a stalled loading state when navigating
		 * backwards in the browser after a failed navigation attempt.
		 * 
		 * This resets that state specifically for these scenarios.
		 */
		const resetNavigate = () =>
		{
			isNavigating = false;
			indicator.remove();
			data.preview.isLoadable = true;
		};

		/* Fetch new document */
		fetch(`/${windowSubPath}/`, {
			method: 'POST',
			redirect: 'follow',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: postData
		}).then((response) =>
		{
			/* Check if the correct response headers are set
			 * This removes any accidental navigates to unknown sources */
			if(response.headers.get('navigate-type') === 'dynamic')
			{
				log.info('navigation', 'Loading directory');
				
				response.text().then((content) =>
				{
					/**
					 * Clear any low-level DOM `eventHooks`, as these properties
					 * will not be reset on `document.write()` call
					 */
					(document as IDocumentGlobals).eventHooks = null;
					(window as IWindowGlobals).eventHooks = null;

					/* Update URL */
					if(pushState)
					{
						window.history.pushState({
							path: '/' + windowSubPath
						}, nextTitle, nextLocation);
					}
	
					/* Write changes to document */
					disposePage();
					document.open();
					document.write(content);
					document.close();

					/* Scroll to top */
					window.scrollTo({
						top: 0,
						behavior: 'auto'
					});
				});
			} else {
				resetNavigate();

				/* Incorrect document type - fallback to normal redirection */
				window.location.replace(nextLocation);
			}
		}).catch(() =>
		{
			resetNavigate();

			/* Fallback to a normal redirection */
			window.location.replace(nextLocation);
		});
	};

	eventHooks.listen(window, 'popstate', 'mainPopState', () =>
	{
		pageNavigate(window.location.pathname, false);
	});

	eventHooks.listen(selector.use('TABLE') as HTMLElement, 'click', 'tableClick', (e) =>
	{
		if(e.target.tagName === 'A')
		{
			const parent = e.target.closest('tr');
	
			if(parent
				&& (parent.classList.contains('directory')
				|| parent.classList.contains('parent')))
			{
				e.preventDefault();

				pageNavigate(e.target.getAttribute('href'));
			}
		}
	});

	const quickPath = document.body.querySelector(':scope > div.topBar > div.directoryInfo'),
		topBar = document.body.querySelector(':scope > div.path');

	eventHooks.listen(quickPath as HTMLElement, 'click', 'quickPathClick', (event: MouseEvent) =>
	{
		if((event.target as HTMLElement).tagName === 'A')
		{
			const parent = ((event.target as HTMLElement).parentNode as HTMLElement);

			if(parent && parent.classList.contains('quickPath'))
			{
				event.preventDefault();

				pageNavigate((event.target as HTMLElement).getAttribute('href'));
			}
		}
	});

	eventHooks.listen(topBar as HTMLElement, 'click', 'pathClick', (event: MouseEvent) =>
	{
		if((event.target as HTMLElement).tagName === 'A')
		{
			event.preventDefault();

			pageNavigate((event.target as HTMLElement).getAttribute('href'));
		}
	});
};
