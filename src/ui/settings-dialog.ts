import type { App } from '../app';
import { audio } from '../engine/audio';
import { Camera } from '../motion/camera';
import type { Moves } from '../motion/tracker';
import { LEVELS, settings, updateSettings, type Level } from '../settings';
import { $, el, esc } from './dom';

const MOVES: [keyof Moves, string, string][] = [['jump', 'Jumping', 'jumping'], ['duck', 'Ducking', 'ducking'], ['step', 'Stepping', 'stepping sideways|stepping'], ['throw', 'Throwing', 'throwing|punching'], ['run', 'Running', 'running in place|running']];

/** @param go what its buttons open: the second camera's instructions, and the training studio. */
export function openSettings(app: App, onClose: () => void, go: { second: () => void; studio: () => void }) {
  const slider = (id: string, label: string, say: string, min: number, max: number, value: number, low: string, high: string) => `<div class="field"><label for="${id}">${label}</label><input type="range" id="${id}" data-say="${say}" min="${min}" max="${max}" step="0.1" value="${value}"><span class="ends"><small>${low}</small><small>${high}</small></span></div>`;
  const d = el<HTMLDialogElement>(`<dialog aria-labelledby="set-title"><form method="dialog"><h2 id="set-title">Settings</h2>
    <div class="field"><label for="set-cam">Camera</label><select id="set-cam" data-say="change camera|next camera"><option value="" data-say="automatic|automatic camera">Automatic</option></select><small class="note"></small></div>
    <div class="field"><b>Second camera</b><button class="btn small quiet" type="button" id="set-side" data-say="second camera|add a second camera|add second camera|add camera" >${app.input.side.on ? 'Change' : 'Add phone or webcam'}</button></div>
    <div class="field"><label for="set-level">Level</label><select id="set-level" data-say="level|game level|difficulty">${LEVELS.map((l) => `<option value="${l.id}" data-say="${l.name}|${l.name} mode">${l.name}: ${l.about}</option>`).join('')}</select></div>
    <div class="field"><label for="set-detail">Tracking</label><select id="set-detail"><option value="lite" data-say="fast|fast tracking">Fast</option><option value="full" data-say="detailed|detailed tracking">Detailed, for quick computers</option></select></div>
    ${slider('set-sense', 'Sensitivity', 'sensitivity|move sensitivity', 0.6, 1.6, settings.sensitivity, 'Big moves', 'Small moves')}
    <details class="more-set"><summary>For each move</summary><div>
      ${MOVES.map(([id, label, say]) => slider(`set-m-${id}`, label, say, 0.6, 1.6, settings.moves[id], 'Bigger', 'Smaller')).join('')}</div></details>
    ${slider('set-sound', 'Sounds', 'sound|sounds|sound effects|volume', 0, 1, settings.sound, 'Off', 'Loud')}
    ${slider('set-music', 'Music', 'music', 0, 1, settings.music, 'Off', 'Loud')}
    <label class="check"><input type="checkbox" id="set-voice" data-say="voice commands|voice" aria-describedby="set-voice-note"${settings.voice && app.voice.supported ? ' checked' : ''}${app.voice.supported ? '' : ' disabled'}>Voice commands: say any button</label>
    <small class="note" id="set-voice-note">${app.voice.supported ? 'Chrome and Edge send what they hear to their speech service.' : 'Not in this browser. Try Chrome, Edge or Safari.'}</small>
    <label class="check"><input type="checkbox" id="set-pip" data-say="show my camera|camera preview|my camera in the corner"${settings.preview ? ' checked' : ''}>Show my camera while playing</label>
    <label class="check"><input type="checkbox" id="set-flip" data-say="mirrored|mirror my camera|flip my camera"${settings.flip ? ' checked' : ''}>Swap left and right</label>
    <label class="check"><input type="checkbox" id="set-dev" data-say="developer mode|developer" aria-describedby="set-dev-note"${settings.developer ? ' checked' : ''}>Developer mode</label>
    <div class="dev-tools" id="set-dev-note"${settings.developer ? '' : ' hidden'}><small class="note">Record your own moves, to teach the games what they look like.</small><button class="btn small quiet" type="button" id="set-studio" data-say="open training studio|training studio">Open training studio</button></div>
    <details class="more-set"><summary>Privacy</summary><div class="privacy">
      <p><b>Your video stays with you.</b> It is read on this device, turned into points that follow your body, and thrown away. It is never recorded or uploaded.</p>
      <p><b>What you save stays in this browser.</b> That is your settings, scores and themes, any name, age, height and body measurements in a Motion ID, and any moves recorded in the training studio. Clearing this site’s data deletes it all.</p>
      <p><b>A phone used as a second camera</b> sends body points and small live pictures straight to this computer over your Wi-Fi, and nowhere else.</p>
      <p><b>Voice commands are the exception.</b> They are off until you turn them on. Then your browser may send what it hears to its own speech service, as Chrome and Edge do.</p>
      <p><b>No accounts, ads or tracking.</b> As with any website, the company that hosts this page sees your IP address when it loads.</p></div></details>
    <button class="btn" value="ok" data-say="done|close|save|ok|okay">Done</button></form></dialog>`);
  document.body.append(d);
  const cam = $<HTMLSelectElement>('#set-cam', d), note = $('.note', d), detail = $<HTMLSelectElement>('#set-detail', d);
  detail.value = settings.detail;
  $<HTMLSelectElement>('#set-level', d).value = settings.level;

  const fill = async () => {
    const list = await Camera.list(), named = list.filter((c) => c.deviceId);
    cam.innerHTML = `<option value="">Automatic</option>${named.map((c, i) => `<option value="${esc(c.deviceId)}">${esc(c.label || `Camera ${i + 1}`)}</option>`).join('')}`;
    cam.value = named.some((c) => c.deviceId === settings.cameraId) ? settings.cameraId : '';
    note.textContent = named.length ? '' : 'Turn the camera on to see them all.';
  };
  void fill();
  navigator.mediaDevices?.addEventListener?.('devicechange', fill);

  const restart = async () => {
    if (app.input.mode !== 'camera') return;
    note.textContent = 'Switching…';
    try { if (!(await app.input.useCamera((f) => { note.textContent = `Loading ${Math.round(f * 100)}%`; }))) return; note.textContent = 'Camera on'; }
    catch { note.textContent = 'That camera didn’t start. Is another app using it?'; }
  };
  // Another camera sees the room from somewhere else, so what was measured with this one is no use.
  cam.addEventListener('change', () => { updateSettings({ cameraId: cam.value, rooms: { 1: [], 2: [] } }); app.input.tune(); void restart(); });
  detail.addEventListener('change', () => { updateSettings({ detail: detail.value as 'lite' | 'full' }); void restart(); });
  const addSide = $<HTMLButtonElement>('#set-side', d);
  addSide.addEventListener('click', () => { d.close(); go.second(); });
  const range = (id: string, fn: (n: number) => void) => $<HTMLInputElement>(id, d).addEventListener('input', (e) => fn(Number((e.target as HTMLInputElement).value)));
  range('#set-sense', (n) => { updateSettings({ sensitivity: n }); app.input.tune(); });
  for (const [id] of MOVES) range(`#set-m-${id}`, (n) => { updateSettings({ moves: { ...settings.moves, [id]: n } }); app.input.tune(); });
  range('#set-sound', (n) => { updateSettings({ sound: n }); audio.volume(); audio.play('coin'); });
  range('#set-music', (n) => { updateSettings({ music: n }); audio.volume(); });
  $<HTMLSelectElement>('#set-level', d).addEventListener('change', (e) => { updateSettings({ level: (e.target as HTMLSelectElement).value as Level }); app.input.tune(); });
  $<HTMLInputElement>('#set-voice', d).addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked, about = $('#set-voice-note', d), usual = about.textContent;
    updateSettings({ voice: on, voiceDeclined: !on }); app.voice.set(on);
    // The browser asks for the microphone now, and says no a moment later if it is blocked.
    if (on) setTimeout(() => { about.textContent = app.voice.problem || usual; }, 1500);
  });
  $<HTMLInputElement>('#set-pip', d).addEventListener('change', (e) => updateSettings({ preview: (e.target as HTMLInputElement).checked }));
  $<HTMLInputElement>('#set-flip', d).addEventListener('change', (e) => { updateSettings({ flip: (e.target as HTMLInputElement).checked, rooms: { 1: [], 2: [] } }); app.input.tune(); app.input.recalibrate(); app.input.views.forgetRig(); });
  $<HTMLInputElement>('#set-dev', d).addEventListener('change', (e) => { const on = (e.target as HTMLInputElement).checked; updateSettings({ developer: on }); $('.dev-tools', d).hidden = !on; });
  // It opens once this has closed, which draws the page behind it again.
  $('#set-studio', d).addEventListener('click', () => { d.addEventListener('close', () => go.studio(), { once: true }); d.close(); });
  d.addEventListener('close', () => { navigator.mediaDevices?.removeEventListener?.('devicechange', fill); d.remove(); onClose(); });
  d.showModal();
}
