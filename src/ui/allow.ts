/** What the browser says about a permission. `unknown` is a browser that won't tell. */
export type Allowed = 'granted' | 'prompt' | 'denied' | 'unknown';

export async function allowed(what: 'camera' | 'microphone'): Promise<Allowed> {
  try { return (await navigator.permissions.query({ name: what as PermissionName })).state; } catch { return 'unknown'; }
}

/**
 * Whether to turn the camera on as the page opens. Someone who chose it before gets it again, even when
 * the browser has to ask them first: its own question is one press, and finding our button as well is two.
 * One that is blocked can only be put right in the browser.
 * @param chosen they had it on the last time they were here, and didn't turn it off.
 */
export const startsItself = (chosen: boolean, state: Allowed) => chosen && state !== 'denied';

/**
 * How to stop this browser asking every time. No page can do that for them. All the browsers have a way,
 * and each puts it somewhere else.
 */
export function stopAsking(agent = navigator.userAgent, what = 'camera') {
  if (/Firefox|FxiOS/.test(agent)) return `Tick “Remember this decision” to keep the ${what} on next time.`;
  // Everything else says it is Safari too.
  if (/Safari/.test(agent) && !/Chrome|Chromium|CriOS|EdgiOS|Android/.test(agent)) return `To stop Safari asking, set the ${what} to Allow in its settings for this website.`;
  return `Choose “Allow while visiting the site” to keep the ${what} on next time.`;
}
