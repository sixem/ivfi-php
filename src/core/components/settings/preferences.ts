/** Config */
import { config, user } from '../../config/config';
/** Helpers */
import { checkNested } from '../../helpers';
/** Modules */
import { log } from '../../modules/logger';
/** Live updates */
import { update } from './live-updates';

/** Types */
import { MComponentSettings, TUserClient } from '../../types';

/**
 * Handling of options
 */
const options: MComponentSettings.TOptionsCapsule = {};

/**
 * Gathers set options
 * 
 * @param container settings container
 * @returns {object} object containing set options
 */
options.gather = (container: HTMLElement) =>
{
	const gathered: MComponentSettings.TGathered = {};

	/* Gather settings elements */
	const elements: NodeListOf<MComponentSettings.TIndexElement> =
		container.querySelectorAll(
			'select, input[type="checkbox"]'
		);

	/* Iterate over elements, get settings */
	elements.forEach((element: MComponentSettings.TIndexElement) =>
	{
		if(element.hasAttribute('name'))
		{
			const id: string = element.getAttribute('name');

			/** Get section identifier */
			const section: string = element.hasAttribute('data-key')
				? element.getAttribute('data-key')
				: element.closest('.section').getAttribute('data-key');

			if(!Object.prototype.hasOwnProperty.call(gathered, section))
			{
				gathered[section] = {};
			}

			if(element.tagName === 'SELECT')
			{
				const setValue = (id === 'theme'
					? element[element.selectedIndex].value
					: element.selectedIndex);

				gathered[section][id] = setValue;

			} else if(element.tagName === 'INPUT'
				&& element.getAttribute('type').toUpperCase() === 'CHECKBOX')
			{
				gathered[section][id] = element.checked;
			}
		}
	});

	return gathered;
};

/**
 * Applies the settings passed to the function
 * 
 * @param setData settings to apply
 * @param client user client instance
 * @returns {object} an object containing the changed settings
 */
options.set = (setData: object, client: TUserClient) =>
{
	client = client || user.get();

	/** Perform reload flag */
	let performReload = false;

	Object.keys(setData).forEach((key) =>
	{
		const isMain: boolean = (key === 'main');

		if(!isMain && !Object.prototype.hasOwnProperty.call(client, key))
		{
			client[key] = {};
		}

		Object.keys(setData[key]).forEach((option) =>
		{
			let value = null;

			switch(option)
			{
				case 'theme':
					if(Object.prototype.hasOwnProperty.call(
						config.get('style.themes.pool'), setData[key][option]
					)) {
						const selected = setData[key][option];
						value = (selected === 'default' ? false : selected);
					}
					
					break;
				default:
					value = setData[key][option];
					
					break;
			}

			/** Check if the option has changed, and if so, flag it for updating */
			const changed: boolean = (isMain
				? (client[option] !== value)
				: (client[key][option] !== value)
			);

			/** Recreate object - set changed state and value */
			setData[key][option] = {
				value, changed
			};

			if(isMain)
			{
				client[option] = value;
			} else {
				client[key][option] = value;
			}

			if(changed)
			{
				/* Call any live updating functions for the changed setting */
				if(isMain
					&& Object.prototype.hasOwnProperty.call(update, option))
				{
					update[option](value);
				} else if(checkNested(update, key, option))
				{
					update[key][option](value);
				}

				/**
				 * Themes can alter the way the page is being displayed, and
				 * it may therefor create different offsets that may mess with
				 * certain functions, like the optimizer etc.
				 * 
				 * Attempting to force a reload between changing themes will ensure
				 * that the page is being properly displayed with the newly set theme.
				 */
				if(option === 'theme')
				{
					performReload = true;
				}
			}
		});
	});

	log.info('settings', 'Preferences saved');
	log.debug('settings', 'Changed preferences', setData);

	/** Save settings to client */
	user.set(client);

	/** Reload page if needed */
	if(performReload)
	{
		location.reload();
	}

	return setData;
};

export { options };
