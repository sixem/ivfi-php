/**
 * Scans the table for available extensions, then
 * generates a `wget` command to download them specifically
 */
export const generateWget = (table: HTMLElement): string =>
{
	const url: string = window.location.href;
	const extensions: Array<string> = [];

	table.querySelectorAll<HTMLElement>('tr.file:not(.filtered) > td:first-child > a').forEach((element): void =>
	{
		const extension = element.textContent.split('.').pop().toLowerCase().trim();
		if(!extensions.includes(extension)) extensions.push(extension);
	});

	const quote = (value: string) => '"' + value.replace(/["\\$`]/g, '\\$&') + '"';
	return `wget -r -np -nH -nd -e robots=off --accept ${quote(extensions.join(','))} ${quote(url)}`;
};