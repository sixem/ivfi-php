/** Helpers */
import { DOM, capitalize } from '../../helpers';

/** Types */
import { MComponentSettings } from '../../types';

/**
 * Structure functions (DOM)
 */
const create: MComponentSettings.TCreateCapsule = {};

/**
 * Creates a setting option
 */
create.option = (
	element: HTMLElement,
	text: string,
	options: {
		[key: string]: any;
	} = {}) =>
{
	if(Object.prototype.hasOwnProperty.call(options, 'class'))
	{
		options.class = ('option ' + options.class);
	}
	if(!element.id) element.id = `ivfi-setting-${element.getAttribute('name')}`;

	const wrapperAttributes = Object.assign({
		class : 'option'
	}, options);

	const textAttributes: {
		class: string;
		text: string;
		id: string;
	} = {
		class: 'option-text',
		text: text,
		id: `${element.id}-label`
	};

	/** Create wrapper */
	const wrapper = DOM.wrap(
		DOM.wrap(
			element, 'div', { class: 'option-control' }
		),
		'div', wrapperAttributes
	);
	if(element.tagName === 'SELECT') wrapper.classList.add('hasSelect');

	/** Add to wrapper */
	const label = DOM.new('span', textAttributes);
	wrapper.prepend(label);
	element.setAttribute('aria-labelledby', label.id);

	return wrapper;
};

/**
 * Creates a section
 */
create.section = (
	id: string,
	header: string = null) =>
{
	const headingId = `ivfi-settings-${id}-heading`;
	const container: HTMLElement = DOM.new('div', {
		'class': 'section',
		'data-key': id,
		role: 'group',
		'aria-labelledby': headingId
	});

	container.appendChild(DOM.new('h3', {
		id: headingId,
		class: 'header',
		text: header ? header : capitalize(id)
	}));

	return container;
};

/**
 * Creates a select option
 * 
 * Set options['data-key'] to override section key
 */
create.select = (
	values: Array<{
		value: string;
		text: string;
	}>,
	options: object = {},
	selected: any = null) =>
{
	const element = DOM.new(
		'select', options
	) as MComponentSettings.TIndexElement;

	values.map((value: {
		[key: string]: string;
	}, index: number) =>
	{
		value.text = capitalize(value.text);

		const option: HTMLOptionElement = DOM.new('option', value) as HTMLOptionElement;

		if(selected !== null)
		{
			if(selected(option, index, element) === true)
			{
				option.selected = true;
				element.selectedIndex = index;
			}
		}

		return option;
	}).forEach((value: HTMLElement) =>
	{
		element.appendChild(value);
	});

	return element;
};

/**
 * Creates a checkbox element
 */
create.check = (options, selected = null) =>
{
	const checked: boolean = (selected !== null) ? selected() : false;

	if(checked)
	{
		options.checked = '';
	}

	const checkbox = DOM.new('input', Object.assign(options, {
		type : 'checkbox'
	})) as HTMLInputElement;

	checkbox.checked = checked;

	return checkbox;
};

export { create };
