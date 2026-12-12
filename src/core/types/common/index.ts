import {
	EventTargetEventHooks
} from '../module-event-hooks';

/**
 * Extension for media indexing
 */
export interface ITableRowMI extends HTMLElement {
	_mediaIndex?: number;
}

/**
 * On preview load types
 */
export type TOnPreviewLoad = {
	loaded: boolean;
	type: string;
	audible: boolean;
	element: HTMLVideoElement | HTMLImageElement;
	src: string;
	timestamp?: number;
};

/**
 * Preview options
 */
export type TPreviewOptions = {
	selector?: string;
	resolve?: (element: HTMLElement) => TPreviewOptions['force'];
	available?: () => boolean;
	delay?: number;
	cursor?: boolean;
	encodeAll?: boolean;
	force?: {
		extension?: string | number;
		type?: string | number;
	};
	on?: {
		onLoaded: (data: TOnPreviewLoad) => void;
	};
};

export type TExtensionArray = {
	image: Array<string>;
	video: Array<string>;
	audio?: Array<string>;
};

/**
 * `galleryItemChanged` event data
 */
export type TPayloadgalleryItemChanged = {
	source: string;
	index: number;
	image: HTMLElement | undefined;
	video: HTMLElement | undefined;
};

/**
 * Global `window` extensions
 */
export interface IWindowGlobals extends Window {
	eventHooks?: EventTargetEventHooks['eventHooks'];
}

/**
 * Global `document` extensions
 */
/**
 * DOM events by name, for typed `addEventListener` wrappers
 */
export type TDomEventMap = WindowEventMap & DocumentEventMap & HTMLElementEventMap & MediaQueryListEventMap;

export interface IDocumentGlobals extends Document {
	eventHooks?: EventTargetEventHooks['eventHooks'];
}