/** Classes */
import optimizeClass from '../../classes/optimize';
import galleryClass from '../../classes/gallery';

/** Types */
import { TPageObject } from '../class-optimize';
import type { AudioCard } from '../../components/audio/card';

type TDataComponents = {
	filter?: any;
	main?: any;
	gallery?: any;
	settings?: any;
	bind?: {
		load?: () => void;
		unbind?: () => void;
	};
};

type TDataLayer = {
	main?: TPageObject;
};

type TDataSets = {
	defaults: {
		topValues?: {
			size: string;
			files: string;
			directories: string;
		}
	};
	refresh?: boolean;
};

type TDataPreview = {
	audio?: AudioCard;
	takeAudio?: (src: string, parent: HTMLElement) => AudioCard;
	hasAudio?: (src: string) => boolean;
	takeVideo?: (src: string, parent: HTMLElement) => HTMLVideoElement;
	volume?: number;
	isLoadable?: boolean;
	data?: any;
};

type TDataInstances = {
	gallery?: galleryClass;
	optimize?: {
		main?: {
			[key: string]: any;
		} | optimizeClass;
		gallery?: {
			[key: string]: any;
		} | optimizeClass;
	}
};

export type TDataCapsule = {
	components?: TDataComponents;
	layer?: TDataLayer;
	sets?: TDataSets;
	preview?: TDataPreview;
	instances?: TDataInstances;
	scrollLock?: boolean;
};