/* Config */
import { config } from './config';

/** Constants */
import { StorageKey } from '../constant';

/** Types */
import {
	TDataCapsule
} from '../types';

/* Create main data object */
const data: TDataCapsule = {};

/** Set data scrolllock object */
data.scrollLock = false;

/** Create data sets object */
data.sets = {
	defaults: {},
	refresh: false
};

/** Create data components object */
data.components = {};

/** Create data layer object */
data.layer = {};

/** Create data instances object */
data.instances = {};

/** Create data optimize instances object */
data.instances.optimize = {
	main: {
		enabled: false
	},
	gallery: {
		enabled: false
	}
};

/* Create preview data */
data.preview = {
	volume: 0,
	isLoadable: true,
	data: null
};

/* Create preview volume */
if(config.get('mobile') === false &&
	config.get('preview.enabled') === true)
{
	const storedVolume: string = localStorage.getItem(`${StorageKey}.previewVolume`);

	const volume = Number(storedVolume);
	const valid = storedVolume !== null && Number.isFinite(volume) && volume >= 0 && volume <= 100;
	data.preview.volume = valid ? volume : 10;
	if(!valid) localStorage.setItem(`${StorageKey}.previewVolume`, '10');
}

/* Export data */
export default data;