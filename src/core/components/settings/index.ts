/** Config */
import data from '../../config/data';
import text from '../../data.json';
import { config, user } from '../../config/config';
/** Helpers */
import { DOM, checkNested } from '../../helpers';
/** Modules */
import { createDialog } from '../../modules/dialog';
import { enhanceSelect } from '../../modules/select';
/** Settings parts */
import { create } from './elements';
import { options } from './preferences';
import '../../../css/settings.scss';

/** Types */
import { TUserClient } from '../../types';

export class componentSettings
{
	private client: TUserClient;
	private open = false;

	constructor()
	{
		return this;
	}

	available = (): boolean =>
	{
		if(config.exists('style.themes.pool')
			&& Object.keys(config.get('style.themes.pool')).length > 0
			|| config.get('gallery.enabled') === true)
		{
			return true;
		}

		return false;
	};

	/**
	 * Gather and apply settings
	 */
	apply = (element: HTMLElement, client: TUserClient): void =>
	{
		client = client || user.get();

		options.set(options.gather(element), client);

		/** Call functions on settings applied */
		data.layer.main.update();
	};

	/**
	 * Close settings menu
	 */
	close = (): void =>
	{
		if(this.open) createDialog().hide();
	};

	getSectionGallery = (section = create.section('gallery'), settings = 0) =>
	{
		if(!config.get('mobile'))
		{
			section.append(create.option(
				create.select(['right', 'left'].map((alignment: string) =>
				{
					return {
						value: ('align-' + alignment),
						text: alignment
					};
				}), {
					name : 'listAlignment'
				}, (option: any, index: number) =>
				{
					return (index === this.client.gallery.listAlignment);
				}), text.settingsLabels.galleryListAlignment.text)
			);

			settings++;
		}

		const sets = [];

		sets.push([
			text.settingsLabels.galleryReverseSearch.text,
			'reverseOptions'
		]);

		sets.push([
			text.settingsLabels.galleryMediaAutoplay.text,
			'autoplay'
		]);

		sets.push([
			text.settingsLabels.galleryFitContent.text,
			'fitContent'
		]);

		sets.forEach((e) =>
		{
			const [label, key] = e;

			section.append(create.option(
				create.check({
					name : key
				}, () =>
				{
					return checkNested(this.client, 'gallery', key)
						? (this.client.gallery[key])
						: config.get(`gallery.${key}`);
				}), label)
			);

			settings++;
		});

		return {
			settings,
			section
		};
	};

	getSectionMain = (section: HTMLElement = create.section('main', 'Appearance'), settings = 0) =>
	{
		if(config.exists('style.themes.pool')
			&& typeof config.get('style.themes.pool') === 'object')
		{
			const configThemesPool = config.get('style.themes.pool');
			const configThemesKeys = Object.keys(configThemesPool);

			type TPoolItem = {
				value: string;
				text: string;
			};

			type TPoolCapsule = Array<TPoolItem>;

			const setTheme: string | null = config.get('style.themes.set');

			const themePool: TPoolCapsule = configThemesKeys.map(
				(key: string) =>
				{
					return {
						value: key,
						text: key
					};
				}
			);

			const selectTemplate: [TPoolCapsule, object, any] = [themePool, {
				'name': 'theme',
				'data-key': 'style'
			}, (option: { value: string; }, index: number) =>
				(setTheme === null
					&& index === 0)
					|| (option.value === setTheme)
			];

			section.append(create.option(
				create.select(...selectTemplate), 'Theme')
			);

			settings++;
		}

		if(config.exists('style.compact') && !config.get('mobile'))
		{
			const checkTemplate = [
				{
					'name' : 'compact',
					'data-key' : 'style'
				},
				() =>
				{
					if(checkNested(this.client, 'style', 'compact'))
					{
						return this.client.style.compact;
					} else {
						return config.get('style.compact');
					} 
				}
			];

			const checkElement = create.check(...checkTemplate);

			const option = create.option(
				checkElement,
				text.settingsLabels.stylingCompact.text
			);

			section.appendChild(option);

			settings++;
		}

		return {
			settings,
			section
		};
	};

	/**
	 * Show settings
	 */
	show = async (): Promise<void> =>
	{
		if(this.open || document.documentElement.hasAttribute('dialog-is-visible')) return;
		this.open = true;
		const selects: Array<() => void> = [];
		try
		{
			this.client = user.get();
			const sections = [this.getSectionMain()];
			if(config.get('gallery.enabled')) sections.push(this.getSectionGallery());
			const wrapper = DOM.new('div', { class: 'settingsOptions' });
			wrapper.append(...sections.filter(item => item.settings > 0).map(item => item.section));
			wrapper.querySelectorAll<HTMLSelectElement>('select').forEach(select => selects.push(enhanceSelect(select)));
			await createDialog().show({
				title: 'Settings',
				content: wrapper,
				confirmLabel: 'Apply',
				initialFocus: wrapper.querySelector<HTMLElement>(
					'button:not(:disabled), input:not(:disabled), select:not([hidden]):not(:disabled)'
				),
				onConfirm: () => this.apply(wrapper, this.client)
			});
		} finally {
			selects.forEach(remove => remove());
			this.open = false;
		}
	};
}
