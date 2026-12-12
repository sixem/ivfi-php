/** Config */
import { selector } from '../../classes/selector';
/** Modules */
import { createIcon } from '../../icons';
/** Filter */
import { componentFilter } from './index';

/**
 * Adds the search icon and the collapse/close buttons to the filter field
 */
export const createFilterControls = (): void =>
{

	const filterInput = selector.use('FILTER_INPUT') as HTMLInputElement;
	filterInput.value = '';
	filterInput.setAttribute('aria-label', 'Search files and folders');
	const findModifier = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? 'Cmd' : 'Ctrl';
	document.querySelector('.filterShortcut').textContent = findModifier;
	const filterIcon = createIcon('search');
	filterIcon.classList.add('filterIcon');
	filterInput.before(filterIcon);

	const regex = document.querySelector<HTMLInputElement>('#directory-filter-regex');
	regex.checked = false;
	regex.addEventListener('change', () => componentFilter.apply(filterInput.value));

	const collapseFilter = document.createElement('button');
	collapseFilter.type = 'button';
	collapseFilter.className = 'filterCollapse';
	collapseFilter.setAttribute('aria-label', 'Hide search (keep filter)');
	collapseFilter.append(createIcon('chevron'));
	collapseFilter.addEventListener('click', () => componentFilter.toggle());

	const closeFilter = document.createElement('button');
	closeFilter.type = 'button';
	closeFilter.className = 'filterClose';
	closeFilter.setAttribute('aria-label', 'Clear and close search');
	closeFilter.append(createIcon('close'));
	closeFilter.addEventListener('click', () =>
	{
		filterInput.value = '';
		regex.checked = false;
		componentFilter.apply(null);
		componentFilter.toggle();
	});
	filterInput.parentElement.append(collapseFilter, closeFilter);
};
