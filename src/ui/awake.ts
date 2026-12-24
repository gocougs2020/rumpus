/**
 * Keeps the screen on while the page is showing. Someone playing across the room from a
 * laptop that is plugged into a television never touches it, and it would dim and go to sleep.
 * The browser lets the lock go whenever the page is hidden, so it is asked for again each time
 * the page comes back.
 */
export function stayAwake() {
  if (!('wakeLock' in navigator)) return;
  let lock: WakeLockSentinel | null = null, asking = false;
  const ask = async () => {
    if (asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    asking = true;
    // Refused on battery saver, or before the page has been touched. The next click asks again.
    try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
    asking = false;
  };
  document.addEventListener('visibilitychange', () => void ask());
  addEventListener('pointerdown', () => void ask());
  addEventListener('keydown', () => void ask());
  void ask();
}
