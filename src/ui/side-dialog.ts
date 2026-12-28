import type { App } from '../app';
import { CodeError } from '../link/code';
import { NoNetwork } from '../link/peer';
import { phonePage } from '../link/phone-link';
import { drawCode, watchForCode } from '../link/qr';
import { Camera, CameraError, PROBLEMS } from '../motion/camera';
import { settings, updateSettings, type Settings } from '../settings';
import { $, el, esc } from './dom';
import { describeRig } from './rig-words';
import { drawSide } from './split-view';
import { allInView } from './stick';
import { drawView } from './view';

const SEES = {
  nobody: 'It can’t see anyone yet. Stand where you play.',
  close: 'It’s too close to see all of you. Move it back or tilt it.',
  far: 'It can see you, but it’s a long way off. Move it closer if you can.',
  good: 'It can see all of you.',
};
const SEES_TWO = {
  nobody: 'It can’t see anyone yet. Both stand where you play.',
  one: 'It can only see one of you. Turn the phone sideways or move it back, and stand so neither of you hides the other.',
  close: 'It’s too close to see all of you both. Move it back or tilt it.',
  far: 'It can see you both, but it’s a long way off. Move it closer if you can.',
  good: 'It can see you both.',
};

/**
 * Connects a phone or another camera out to one side, and helps to put it in the right place.
 * @param start turns the main camera on, which has to come first. It gives back what went wrong, or ''.
 */
export function openSideCamera(app: App, start?: () => Promise<string>) {
  const { input } = app, { side } = input;
  const d = el<HTMLDialogElement>('<dialog class="side" aria-labelledby="side-title"><div class="side-body"></div></dialog>'), body = $('.side-body', d);
  const changed = side.onChange;
  let stopLooking = () => {}, timer = 0, frame = 0, draw = () => {};

  const say = (text: string, alert = false) => { const p = d.querySelector('.side-news'); if (p) { p.textContent = text; p.classList.toggle('bad', alert); } };
  const quit = () => { stopLooking(); clearTimeout(timer); draw = () => {}; };
  const on = (what: string, fn: () => void) => d.querySelector(`[data-do=${what}]`)?.addEventListener('click', fn);

  /** The main camera reads the phone's code, so it has to be on. */
  const first = () => {
    quit();
    body.innerHTML = `<h2 id="side-title" tabindex="-1">Add a second camera</h2>
      <p>A phone standing off to one side sees the arm that this computer’s camera loses when you turn to throw, pitch or bat.${input.players > 1 ? ' With two players it follows you both.' : ''}</p>
      <ol class="side-list"><li><b>Turn this computer’s camera on.</b> It reads the phone’s code, and stays your main camera.</li><li><b>Scan a code with your phone</b> and tap Start camera. Both need to be on the same Wi-Fi.</li><li><b>Hold the phone up</b> to this computer’s camera, so it can read the phone’s code.</li>${input.players > 1 ? '<li><b>Stand the phone halfway between the screen and your side</b>, 3 to 4 metres (10 to 13 feet) away, level with your waist or chest and pointing between you.</li>' : '<li><b>Stand the phone to one side of you</b>, 2 to 3 metres (7 to 10 feet) away, level with your waist or chest.</li>'}</ol>
      <p class="side-news" role="status"></p>
      <div class="row"><button class="btn" type="button" data-do="start" data-say="turn on this camera|turn on the camera|turn on camera|start camera">Turn on this camera</button><button class="btn quiet" type="button" data-do="close">Close</button></div>`;
    const go = $<HTMLButtonElement>('[data-do=start]', d);
    on('close', () => d.close());
    on('start', async () => {
      go.disabled = true; say('Starting the camera. This takes a few seconds the first time.');
      const wrong = await start?.();
      if (input.mode === 'camera') return;
      go.disabled = false; say(wrong || 'The camera didn’t start. Try again.', true);
    });
    // However it came on, there is a code to show now.
    draw = () => { if (input.mode === 'camera') show(); };
  };

  const pair = () => {
    quit();
    body.innerHTML = `<h2 id="side-title" tabindex="-1">Add a second camera</h2>
      <p>A phone standing off to one side sees the arm that this camera loses when you turn to throw, pitch or bat.${input.players > 1 ? ' With two players it follows you both.' : ''}</p>
      <ol class="side-steps">
        <li><h3>Scan this with your phone</h3><div class="side-code" role="img" aria-label="QR code that opens the camera page on your phone"></div><p>Both need to be on the same Wi-Fi. Tap <b>Start camera</b> on the phone.</p></li>
        <li><h3>Show the phone to this camera</h3><canvas class="side-view" aria-hidden="true"></canvas><p>The phone shows a code of its own. Hold it up in this picture, about 30 cm (a foot) away.</p></li>
      </ol>
      <p class="side-news" role="status">Getting a code…</p>
      <div class="field side-local"><label for="side-cam">Or use a camera connected to this computer</label><select id="side-cam" data-say="use another camera|choose a camera"><option value="">Choose a camera</option></select></div>
      <div class="row"><button class="btn quiet" type="button" data-do="again" data-say="get a new code|new code|try again" hidden>Get a new code</button><button class="btn quiet" type="button" data-do="close">Close</button></div>`;
    on('close', () => d.close()); on('again', pair);
    const again = $('[data-do=again]', d), view = $<HTMLCanvasElement>('.side-view', d), cam = $<HTMLSelectElement>('#side-cam', d);
    const failed = (text: string) => { stopLooking(); clearTimeout(timer); say(text, true); again.hidden = false; };
    draw = () => drawView(view, input);

    void Camera.list().then((all) => {
      for (const c of all) if (c.deviceId && c.deviceId !== input.camera.id) cam.add(new Option(c.label || 'Another camera', c.deviceId));
      $('.side-local', d).hidden = cam.options.length < 2;
    });
    cam.addEventListener('change', async () => {
      if (!cam.value) return;
      const id = cam.value;
      stopLooking(); clearTimeout(timer); side.uninvite(); say('Starting that camera…');
      try { if (await side.useLocal(id, settings.detail, (f) => say(`Loading ${Math.round(f * 100)}%`))) updateSettings({ sideCameraId: id }); }
      catch (e) { cam.value = ''; failed(e instanceof CameraError ? `${PROBLEMS[e.problem].title}. ${PROBLEMS[e.problem].fix}` : 'Body tracking didn’t load for that camera. Try again.'); }
    });

    side.invite().then((code) => {
      if (!d.isConnected || side.on) return;
      $('.side-code', d).innerHTML = drawCode(phonePage(code));
      say(side.lost ? 'The second camera disconnected. Scan again to bring it back.' : 'Waiting for the phone’s code…', side.lost);
      let tried = '';
      stopLooking = watchForCode(input.camera.video, settings.flip, (text) => {
        if (text === tried) return;
        tried = text;
        side.accept(text).then(() => {
          stopLooking(); say('Got it. Connecting…');
          timer = window.setTimeout(() => { side.uninvite(); failed('The phone and this computer can’t reach each other. Put both on the same Wi-Fi (not a guest network), turn off any VPN, and allow local network access if you’re asked.'); }, 15_000);
        }, (e: unknown) => {
          if (e instanceof CodeError && e.problem === 'version') failed('The phone opened a different version of Wobblebops. Reload this page, then scan again.');
          // Any other code in the room isn't for us.
          else if (!(e instanceof CodeError)) failed('That code didn’t work. Get a new one and scan it again.');
        });
      }, () => failed('The code reader didn’t load. Check your internet connection, then get a new code.'));
    }, (e: unknown) => {
      if (!d.isConnected) return;
      failed(e instanceof NoNetwork ? 'This computer isn’t on Wi-Fi or a home network. Connect it, then get a new code.' : 'This browser couldn’t make a code. Try Chrome, Edge or Safari.');
    });
  };

  const place = () => {
    quit();
    const phone = side.kind === 'phone', it = phone ? 'phone' : 'camera', who = input.roster.at(0);
    const tip = who?.hand ? `<li>You throw ${who.hand}-handed, so put it on your ${who.hand}. Then your chest faces it when you turn.</li>` : '<li>If you throw or bat right-handed, put it on your right. Left-handed, on your left. Then your chest faces it when you turn.</li>', two = input.players > 1;
    body.innerHTML = `<h2 id="side-title" tabindex="-1">${phone ? 'Phone connected' : 'Second camera on'}</h2>
      <div class="side-place"><canvas aria-hidden="true"></canvas><div>
        <label class="check"><input type="checkbox" id="side-measure" data-say="work it out|find it|work out where it is"${settings.sideMeasure ? ' checked' : ''}>Work out where it is by itself</label>
        <div class="side-found" role="status"></div>
        <div class="side-self"><fieldset class="side-where"><legend>As you face the screen, which side is the ${it} on?</legend>
          ${([[-1, 'On my left'], [1, 'On my right']] as const).map(([v, text]) => `<label><input type="radio" name="side-where" value="${v}" data-say="${text}|${v < 0 ? 'left|my left|left side' : 'right|my right|right side'}"${settings.sidePlace === v ? ' checked' : ''}><span>${text}</span></label>`).join('')}</fieldset>
        <fieldset class="side-where side-round"><legend>How far round is it?</legend>
          ${([[90, 'Straight out to the side', 'Best for Touchdown, Big Swing, Strike Alley, Bullseye and Tee Time'], [45, 'Halfway to the screen', 'Best for all the other games, and for two players']] as const).map(([v, text, games]) => `<label><input type="radio" name="side-round" value="${v}" data-say="${text}|${v === 90 ? 'to the side|the side|straight out' : 'halfway|half way|half way to the screen'}"${settings.sideAngle === v ? ' checked' : ''}><span>${plan(v)}${text}<small>${games}</small></span></label>`).join('')}</fieldset><p class="note">If you move it, come back and change this.</p></div>
        <ul>${two ? `<li>Put it halfway between the screen and straight out to the side, so it looks at you from the corner. From there neither of you hides the other.</li><li>Stand it 3 to 4 metres (10 to 13 feet) away, level with your waist or chest, pointing between you.${phone ? ' Turn the phone sideways if you don’t both fit.' : ''}</li><li>Stand an arm’s length apart, and side by side.</li>` : `<li>Stand it 2 to 3 metres (7 to 10 feet) from where you play, level with your waist or chest, pointing straight at you.</li>
          ${tip}`}
          ${phone ? '<li>Keep the phone’s screen on and Wobblebops open. Plug it in for a long session.</li>' : ''}</ul></div></div>
      <p class="side-news" role="status"></p>
      <div class="row"><button class="btn" type="button" data-do="close" data-say="done|close|ok|okay">Done</button><button class="btn quiet" type="button" data-do="off" data-say="disconnect|turn it off|turn off">${phone ? 'Disconnect phone' : 'Turn it off'}</button></div>`;
    on('close', () => d.close());
    on('off', () => { side.off(); updateSettings({ sideCameraId: '' }); changed(); d.close(); });
    d.querySelectorAll<HTMLInputElement>('[name=side-where]').forEach((r) => r.addEventListener('change', () => { input.placeSide({ sidePlace: Number(r.value) as -1 | 1 }); mark(); }));
    d.querySelectorAll<HTMLInputElement>('[name=side-round]').forEach((r) => r.addEventListener('change', () => input.placeSide({ sideAngle: Number(r.value) as Settings['sideAngle'] })));
    // The little plans show the side they chose.
    const mark = () => { $('.side-round', d).classList.toggle('left', settings.sidePlace < 0); $('.side-self', d).hidden = settings.sideMeasure; $('.side-found', d).hidden = !settings.sideMeasure; };
    mark();
    $<HTMLInputElement>('#side-measure', d).addEventListener('change', (e) => { input.placeSide({ sideMeasure: (e.target as HTMLInputElement).checked }); mark(); });
    const found = $('.side-found', d);
    let drawn = '', wrote = 0;
    const view = $<HTMLCanvasElement>('canvas', d);
    let shown = '', since = 0;
    draw = () => {
      drawSide(view, input, 'contain');
      // It keeps improving, but numbers that never settle are no use to anyone.
      const now = performance.now(), html = settings.sideMeasure ? foundHtml(app) : '';
      if (html !== drawn && (now - wrote > 1500 || !drawn)) { drawn = html; wrote = now; found.innerHTML = html; }
      const text = !side.live ? (phone ? 'Waiting for the phone to start tracking…' : 'Waiting for the camera…') : !settings.sideMeasure && !input.views.side ? 'Choose which side it’s on to start using it.' : sees(app);
      // Someone walking about crosses these lines often. Only read out what stays true.
      if (text !== shown) { if (!since) since = performance.now(); if (performance.now() - since > 400) { shown = text; since = 0; say(text); } } else since = 0;
    };
  };

  const show = () => { if (side.on) place(); else if (input.mode === 'camera') pair(); else first(); $('h2', d).focus({ preventScroll: true }); };
  side.onChange = () => { changed(); show(); };
  const loop = () => { frame = requestAnimationFrame(loop); draw(); };
  d.addEventListener('close', () => { quit(); cancelAnimationFrame(frame); side.uninvite(); side.onChange = changed; d.remove(); });
  document.body.append(d);
  d.showModal(); show(); loop();
}

const sees = ({ input: { side, players } }: App) => { const v = allInView(side.bodies, players); return players > 1 ? SEES_TWO[v] : SEES[v === 'one' ? 'nobody' : v]; };

/** Where the second camera turned out to be, or how far off knowing that is. */
function foundHtml({ input }: App) {
  const { rig, progress } = input.views;
  if (!rig) return `<b>Working out where it is</b><p>Stand where both cameras see all of you${input.players > 1 ? ' both' : ''}. Then step from side to side, turn a little and move your arms about.</p><div class="bar"><i style="transform:scaleX(${(0.05 + 0.95 * Math.round(progress * 10) / 10).toFixed(2)})"></i></div>`;
  const { where, rows, advice } = describeRig(rig, input.roster.at(input.views.owner)?.height ?? 0, input.players);
  return `${plan(rig.yaw)}<div><b>${where}</b><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>${advice ? `<p class="bad">${advice}</p>` : ''}<p>If you move it, keep playing. It finds the new place in a few seconds.</p>`;
}

/** The room from above: the screen, the player and the second camera `angle` degrees round. */
export function plan(angle: number) {
  const a = (angle * Math.PI) / 180, x = 60 + 40 * Math.sin(a), y = 52 - 40 * Math.cos(a);
  return `<svg viewBox="0 0 120 68" aria-hidden="true"><rect x="38" y="3" width="44" height="6" rx="3"/><path d="M60 52 60 13M60 52 ${x} ${y}"/><circle cx="60" cy="52" r="9"/><rect class="it" x="${x - 5}" y="${y - 8}" width="10" height="16" rx="3" transform="rotate(${angle} ${x} ${y})"/></svg>`;
}

/** A sentence about the second camera for the camera panel. */
export function sideNews(app: App): string {
  const { side, views, players } = app.input;
  if (side.lost) return 'The second camera disconnected.';
  if (side.state === 'off') return '';
  if (side.state === 'checking') return 'Checking the second camera…';
  if (side.state === 'quiet') return side.kind === 'phone' ? 'The second camera isn’t answering. Check that the phone is awake and still showing its camera page.' : 'The second camera isn’t sending pictures. Check that it’s plugged in and nothing else is using it.';
  if (players > 1 && side.bodies.length < 2) return 'The second camera only sees one of you. It helps whoever it sees.';
  if (views.rig) return `Second camera: ${describeRig(views.rig).where.replace(/^O/, 'o')}.`;
  if (views.auto) return 'Working out where the second camera is. Step about and move your arms.';
  return views.side ? esc(`Second camera on your ${views.side > 0 ? 'right' : 'left'}.`) : 'Say which side the second camera is on.';
}
