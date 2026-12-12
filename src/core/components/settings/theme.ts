/** Config */
import { config, user } from '../../config/config';
/** Helpers */
import { DOM } from '../../helpers';

/** Types */
import { MComponentSettings } from '../../types';

/**
 * Theme functions
 */
const theme: MComponentSettings.TThemeCapsule = {};

/**
 * Sets a theme for the client
 * 
 * @param theme the theme to set as active
 * @param setCookie whether or not to set a cookie for the theme
 * @returns {void | boolean}
 */
theme.set = (theme: any = null, setCookie = true): void | boolean =>
{
	/** Get the current themes path (relative to the indexer) */
	const themesPath = config.get('style.themes.path');

	/** Get the set path of the theme that is to be applied */
	const setThemesPath = config.get('style.themes.pool')?.[theme]?.path;

	/* Get current stylesheets */
	const activeStylesheets: NodeListOf<HTMLElement> = document.querySelectorAll(
		'head > link[rel="stylesheet"]'
	);

	/** Convert to array */
	let stylesheets: Array<HTMLElement> = Array.from(activeStylesheets) || [];

	if(stylesheets.length > 0)
	{
		stylesheets = Array.from(stylesheets);

		/* Filter sheets that are not themes */
		stylesheets = (stylesheets).filter((sheet) =>
		{
			return sheet.hasAttribute('href')
				&& sheet.getAttribute('href').includes(themesPath);
		});
	}

	/* Set config theme */
	config.set('style.themes.set', theme);

	/* If null theme, then remove active sheets */
	if(!theme)
	{
		if(stylesheets.length > 0)
		{
			stylesheets.forEach((sheet) => sheet.remove());
		}

		return false;
	} else {
		if(setCookie)
		{
			/* Save client */
			user.set(user.get().style.theme = theme);
		}
	}

	if(setThemesPath)
	{
		/* Create stylesheet element */
		const sheet = DOM.new('link', {
			rel : 'stylesheet',
			type : 'text/css',
			href : `${setThemesPath}?bust=${
				config.data.bust
			}`.replace(/\/\//g, '/')
		});

		/* Apply to document */
		document.querySelector('head').append(sheet);

		/* Remove stylesheets that were active prior to change */
		if(stylesheets.length > 0)
		{
			stylesheets.forEach((sheet): void => sheet.remove());
		}
	}
};

export { theme };
