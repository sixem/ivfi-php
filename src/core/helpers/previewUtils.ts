import { isAutoplayMuted, playVideo } from './media';

type PreviewVolumeIndicator = {
	video: HTMLVideoElement;
	element: HTMLDivElement;
	badge: HTMLDivElement;
	icon: SVGSVGElement;
	value: HTMLSpanElement;
	prompt: HTMLDivElement;
	audible: boolean;
};

let indicator: PreviewVolumeIndicator = null;
let blockedVideo: HTMLVideoElement = null;
let scrollHintShown = false;
let hideTimer: number = null;

const speaker = 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z';
const waves = ['M16 9a5 5 0 0 1 0 6', 'M19.364 18.364a9 9 0 0 0 0-12.728'];

function setIndicatorIcon(item: PreviewVolumeIndicator, state: 'volume' | 'muted' | 'blocked' | 'no-audio'): void
{
	const paths = [speaker];
	if(state === 'no-audio') paths.push('M2 2l20 20');
	else if(state === 'muted' || state === 'blocked') paths.push('M16 9l6 6M16 15l6-6');
	else
	{
		if(item.video.volume > 0) paths.push(waves[0]);
		if(item.video.volume >= 0.1) paths.push(waves[1]);
	}
	item.icon.replaceChildren(...paths.map(path =>
	{
		const element = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		element.setAttribute('d', path);
		return element;
	}));
	item.element.dataset.state = state;
}

function showIndicator(item: PreviewVolumeIndicator, duration: number): void
{
	clearTimeout(hideTimer);
	item.element.classList.remove('is-hidden');
	hideTimer = window.setTimeout(() =>
	{
		item.element.classList.add('is-hidden');
		if(blockedVideo === item.video) blockedVideo = null;
	}, duration);
}

/** Create the brief sound cue inside the active video preview. */
export function createPreviewVolumeIndicator(video: HTMLVideoElement, audible: boolean): void
{
	if(indicator) clearPreviewVolumeIndicator(indicator.video);
	const container = video.parentElement;
	if(!container?.classList.contains('preview-container')) return;

	const element = document.createElement('div');
	element.id = 'indicatorPreviewVolume';
	element.className = 'previewVolumeHint';
	element.setAttribute('role', 'status');
	element.setAttribute('aria-atomic', 'true');
	const badge = document.createElement('div');
	badge.className = 'previewVolumeBadge';
	const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	icon.setAttribute('fill', 'none');
	icon.setAttribute('stroke', 'currentColor');
	icon.setAttribute('stroke-width', '2');
	icon.setAttribute('stroke-linecap', 'round');
	icon.setAttribute('stroke-linejoin', 'round');
	icon.setAttribute('aria-hidden', 'true');
	const value = document.createElement('span');
	value.className = 'previewVolumeValue';
	value.hidden = audible;
	if(!audible) value.textContent = 'No audio';
	badge.append(icon, value);
	const prompt = document.createElement('div');
	prompt.id = 'indicatorPreviewSound';
	prompt.className = 'previewSoundPrompt';
	prompt.hidden = true;
	element.append(badge, prompt);
	container.append(element);

	indicator = { video, element, badge, icon, value, prompt, audible };
	setIndicatorIcon(indicator, !audible ? 'no-audio' : video.volume === 0 ? 'muted' : 'volume');
	showIndicator(indicator, 1600);
}

/** Remove the indicator with its preview, including any pending sound prompt. */
export function clearPreviewVolumeIndicator(video: HTMLVideoElement): void
{
	if(!indicator || indicator.video !== video) return;
	clearTimeout(hideTimer);
	indicator.element.remove();
	indicator = null;
	if(blockedVideo === video) blockedVideo = null;
}

/** Keep the indicator readable when a small preview is near the viewport edge. */
export function fitPreviewVolumeIndicator(container: HTMLElement): void
{
	const item = indicator;
	if(!item || item.element.parentElement !== container || item.element.classList.contains('is-hidden')) return;
	for(const element of [item.badge, item.prompt])
	{
		if(element.hidden) continue;
		element.style.transform = '';
		const bounds = element.getBoundingClientRect();
		const overflow = Math.max(0, bounds.right - window.innerWidth + 8);
		if(overflow)
		{
			const shift = Math.min(overflow, Math.max(0, bounds.left - 8));
			element.style.transform = `translateX(-${shift}px)`;
		}
	}
}

function showVolumeIndicator(video: HTMLVideoElement, blocked = false): void
{
	const item = indicator;
	if(!item || item.video !== video || !item.audible || !video.isConnected) return;

	const volume = Math.round(video.volume * 100);
	blockedVideo = blocked && volume > 0 ? video : null;
	item.value.hidden = false;
	item.value.textContent = volume === 0 ? 'Muted' : `${volume}%`;
	item.prompt.hidden = !blockedVideo;
	item.prompt.textContent = blockedVideo ? 'Click filename to enable sound' : '';
	setIndicatorIcon(item, blockedVideo ? 'blocked' : volume === 0 ? 'muted' : 'volume');
	showIndicator(item, blockedVideo ? 2500 : 1800);
	fitPreviewVolumeIndicator(item.element.parentElement);
}

function showScrollHint(video: HTMLVideoElement): void
{
	const item = indicator;
	if(scrollHintShown || item?.video !== video || !item.audible || !video.isConnected
		|| video.paused || video.muted || video.volume === 0
		|| !window.matchMedia('(any-hover: hover) and (any-pointer: fine)').matches) return;

	scrollHintShown = true;
	showVolumeIndicator(video);
	item.prompt.textContent = 'Scroll to adjust volume';
	item.prompt.hidden = false;
	showIndicator(item, 2500);
	fitPreviewVolumeIndicator(item.element.parentElement);
}

export async function playPreviewVideo(video: HTMLVideoElement, isCurrent: () => boolean): Promise<void>
{
	await playVideo(video, true, isCurrent);
	if(isCurrent()) showScrollHint(video);
}

/** Sets the volume of a video preview. */
export const setVideoVolume = (
	video: HTMLVideoElement,
	volume: number,
	show = true
): void =>
{
	if(!video) return;

	video.volume = Math.max(0, Math.min(1, volume));
	// Wheel events do not grant user activation. Keep muted playback moving until a real gesture.
	const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
	const blocked = isAutoplayMuted(video) && activation?.hasBeenActive === false;
	video.muted = video.volume === 0 || blocked;
	if(show) showVolumeIndicator(video, blocked);
};

export function hasPreviewSoundPrompt(video: HTMLVideoElement): boolean
{
	return !!video && blockedVideo === video && video.isConnected;
}

/** Consume only an ordinary click on the filename whose sound prompt is active. */
export function enablePreviewSound(event: MouseEvent, video: HTMLVideoElement): boolean
{
	if(!hasPreviewSoundPrompt(video) || event.button !== 0
		|| event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
	event.preventDefault();
	event.stopImmediatePropagation();
	video.muted = false;
	void video.play().then(() =>
	{
		if(blockedVideo === video) showVolumeIndicator(video);
		showScrollHint(video);
	}).catch(() =>
	{
		if(!hasPreviewSoundPrompt(video)) return;
		video.muted = true;
		if(blockedVideo === video) showVolumeIndicator(video, true);
		void video.play().catch(() => {});
	});
	return true;
}
