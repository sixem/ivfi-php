/** Config */
import { config } from '../config/config';
import data from '../config/data';
import { selector } from '../classes/selector';
/** Modules */
import { onPageReplace } from '../modules/lifecycle';
/** Classes */
import optimizeClass from '../classes/optimize';

/** Types */
import { ITableRowMI } from '../types';

/**
 * Enables performance mode (row virtualization) on the main table
 */
export const setupTableOptimizer = (): void =>
{
	if(!config.get('performance')) return;


	/* Called on row change, updates index properties (for media indexing) */
	const onRowChange = (rows: ArrayLike<ITableRowMI>): void | boolean =>
	{
		let mediaIndex = 0;

		for(let index = 0; index < rows.length; index++)
		{
			if(rows[index].children[0].children[0].classList.contains('preview'))
			{
				rows[index]._mediaIndex = mediaIndex;
				mediaIndex++;
			}
		}
	};

	const table = selector.use('TABLE') as HTMLElement;
	setTimeout(() =>
	{
		requestAnimationFrame((): void =>
		{
			if(!table.isConnected) return;
			const optimizer = new optimizeClass({
				page: data.layer.main,
				table,
				scope: [window, 'scrollY'],
				padding: 0, /* Top padding offset */
				on: {
					rowChange: onRowChange
				}
			});
			data.instances.optimize.main = optimizer;
			onPageReplace(() => optimizer.destroy());
			/* Font swaps can change row heights after the initial measurement. */
			if(document.fonts && document.fonts.status === 'loading')
			{
				void document.fonts.ready.then(() =>
				{
					if(table.isConnected && optimizer.enabled) optimizer.remeasure();
				});
			}
		});
	}, 1);
};
