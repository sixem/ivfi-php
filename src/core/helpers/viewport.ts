/** Viewports at or below this width use the mobile layout. */
const MOBILE_QUERY = '(max-width: 768px)';

/**
 * Checks whether the current viewport uses the mobile layout
 */
export const isMobileViewport = (): boolean =>
{
	return window.matchMedia(MOBILE_QUERY).matches;
};
