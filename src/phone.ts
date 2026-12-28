import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource-variable/onest/wght.css';
import './styles.css';
import './phone.css';
import { CodeError, unpack } from './link/code';
import { NoNetwork, Peer } from './link/peer';
import { drawCode } from './link/qr';
import { packReading } from './link/wire';
import { Camera, CameraError, PROBLEMS } from './motion/camera';
import { PoseEngine } from './motion/pose-engine';
import { biggest } from './motion/side-camera';
import type { RawLandmark } from './motion/types';
import { $, el, esc } from './ui/dom';
import { allInView, drawStick } from './ui/stick';

/**
 * The phone's side of a second camera. It finds the body in its own picture and sends the
 * computer the points, so the computer has no more to do. While the computer is showing this camera's view it also sends
 * small pictures, straight to the computer and to nowhere else.
 */
const ui = $('#ui'), camera = new Camera(), engine = new PoseEngine(), offer = location.hash.slice(1);
let peer: Peer | null = null, facing: 'user' | 'environment' = 'environment', bodies: RawLandmark[][] = [], awake: { release(): Promise<void> } | null = null, live = false, loaded = false;
/** How many players the computer has. */
let people = 1;
/** When the computer last asked to see the picture as well. */
let looked = -1e9;

function card(html: string) { live = false; const root = el(`<section class="phone-card">${html}</section>`); ui.replaceChildren(root); $('h1', root).tabIndex = -1; $('h1', root).focus({ preventScroll: true }); return root; }
function stop() { camera.stop(); engine.stop(); peer?.close(); peer = null; void awake?.release().catch(() => {}); awake = null; }
/** Ends here, with a way back when there is one. */
function end(title: string, text: string, retry?: () => void) {
  stop();
  const root = card(`<h1>${esc(title)}</h1><p role="alert">${esc(text)}</p>${retry ? '<button class="btn big" type="button">Try again</button>' : ''}`);
  if (retry) $('button', root).addEventListener('click', retry);
}

function welcome() {
  try { unpack('offer', offer); } catch (e) {
    if (e instanceof CodeError && e.problem === 'version') end('Out of date', 'Reload the computer’s page, then scan again.');
    else end('Start on the computer', 'Open Wobblebops there and choose Add camera. Then scan its code.');
    return;
  }
  const root = card(`<h1>Be the second camera</h1>
    <button class="btn big" type="button">Start camera</button>
    <p><small>Nothing is recorded. It all goes straight to your computer, over Wi-Fi.</small></p>`);
  $('button', root).addEventListener('click', () => void start());
}

async function start() {
  const root = card('<h1>Show this to the computer</h1><div class="phone-code"></div><p>Hold it up to the computer’s camera, a foot away.</p><p class="phone-news" role="status">Starting the camera…</p><div class="bar"><i></i></div>');
  const bar = $<HTMLElement>('.bar i', root), news = (text: string) => { $('.phone-news', root).textContent = text; };
  try { await camera.start('', facing, false, 640); } catch (e) {
    const why = PROBLEMS[e instanceof CameraError ? e.problem : 'unknown'];
    end(why.title, e instanceof CameraError && e.problem === 'denied' ? 'Allow the camera for this page. On iPhone: page menu by the address, Website Settings, Camera.' : why.fix, () => void start());
    return;
  }
  stayAwake();
  news('Loading…');
  // Load while the code is being shown, so it's ready by the time the phone is in place.
  const tracking = loaded ? Promise.resolve() : engine.init('lite', people, (f) => { bar.style.transform = `scaleX(${f})`; });
  tracking.then(() => {
    loaded = true; engine.setPeople(people); bar.style.transform = 'scaleX(1)'; news('Ready');
    if (camera.on) engine.start(camera.video);
  }, () => end('Body tracking didn’t load', 'Check your internet, then try again.', () => void start()));

  const answer = async () => {
    const mine = peer = new Peer();
    mine.onOpen = () => watch();
    mine.onLost = () => {
      if (peer !== mine) return;
      if (live) { end('Disconnected', 'Choose Add camera on the computer to scan again.'); return; }
      // It gave up waiting for the computer to read the code. Make a fresh one.
      void answer();
    };
    mine.onNote = (n) => {
      if (typeof n.ask === 'number') mine.send({ asked: n.ask, at: performance.now() });
      if ((n.people === 1 || n.people === 2) && n.people !== people) { people = n.people; bodies = []; if (loaded) engine.setPeople(people); }
      if (n.look) looked = performance.now();
    };
    try {
      const code = await mine.answer(offer);
      if (peer === mine && !live) $('.phone-code', root).innerHTML = drawCode(code, true);
    } catch (e) {
      if (peer !== mine) return;
      if (e instanceof NoNetwork) end('No Wi-Fi', 'Join the same Wi-Fi as the computer.', () => void start());
      else end('That code didn’t work', 'Get a new code on the computer.');
    }
  };
  await answer();
}

function watch() {
  live = true;
  const root = el(`<section class="phone-live" aria-label="Second camera"><div class="phone-picture"><canvas aria-hidden="true"></canvas></div><p class="phone-says" role="status">Connected</p>
    <div class="phone-foot"><p>${people > 1 ? 'Stand me in the corner, 3–4 m (10–13 ft) away' : 'Stand me to your side, 2–3 m (7–10 ft) away'}</p><button class="btn quiet" type="button">Flip camera</button></div></section>`);
  const picture = $('.phone-picture', root), canvas = $<HTMLCanvasElement>('canvas', root), says = $('.phone-says', root), turn = $<HTMLButtonElement>('button', root);
  picture.prepend(camera.video);
  void camera.video.play().catch(() => {});
  turn.addEventListener('click', async () => {
    turn.disabled = true;
    facing = facing === 'user' ? 'environment' : 'user';
    await restart();
    picture.classList.toggle('mirrored', facing === 'user');
    turn.disabled = false;
  });
  ui.replaceChildren(root);
  let shown = '', since = 0;
  const draw = () => {
    if (!live || !root.isConnected) return;
    requestAnimationFrame(draw);
    void sendPicture();
    drawStick(canvas, bodies, camera.aspect, 'cover');
    const view = allInView(bodies, people), text = !loaded ? 'Loading…' : { nobody: people > 1 ? 'Point me at both of you' : 'Point me at you', one: 'I only see one of you. Move me back', close: 'Move me back', far: 'Move me closer', good: people > 1 ? 'I see you both' : 'I see you' }[view];
    if (text === shown) { since = 0; return; }
    since ||= performance.now();
    if (performance.now() - since > 400) { shown = text; since = 0; says.textContent = text; says.classList.toggle('good', view === 'good'); }
  };
  draw();
}

engine.onPoses = (poses, t) => {
  bodies = biggest(poses, people);
  if (live) peer?.send(packReading({ t: t * 1000, aspect: camera.aspect, bodies }));
};

const small = document.createElement('canvas');
let sentAt = 0, sending = false;
/** Sends a small picture about ten times a second, for as long as the computer keeps asking. */
async function sendPicture() {
  const now = performance.now(), { video } = camera, to = peer;
  if (sending || !to?.clear || now - looked > 1500 || now - sentAt < 95 || video.readyState < 2) return;
  sending = true; sentAt = now;
  const k = 320 / Math.max(video.videoWidth, video.videoHeight);
  small.width = Math.round(video.videoWidth * k); small.height = Math.round(video.videoHeight * k);
  small.getContext('2d')!.drawImage(video, 0, 0, small.width, small.height);
  try {
    const picture = await new Promise<Blob | null>((done) => small.toBlob(done, 'image/jpeg', 0.55));
    if (picture) to.show(await picture.arrayBuffer());
  } finally { sending = false; }
}

async function restart() {
  engine.stop(); bodies = [];
  try { await camera.start('', facing, false, 640); if (loaded) engine.start(camera.video); }
  catch { end('The camera stopped', 'Scan the computer’s code again.'); }
}
function stayAwake() {
  const { wakeLock } = navigator as { wakeLock?: { request(what: 'screen'): Promise<{ release(): Promise<void> }> } };
  wakeLock?.request('screen').then((lock) => { awake = lock; }, () => { /* Low Power Mode says no */ });
}

// Phones switch the camera and the wake lock off when the page is hidden.
let gone = false;
camera.onEnded = () => { gone = true; if (live && !document.hidden) { gone = false; void restart(); } };
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !peer) return;
  stayAwake();
  if (gone) { gone = false; void restart(); } else void camera.video.play().catch(() => {});
});
addEventListener('pagehide', () => peer?.send({ bye: 1 }));
// Scanning again with this page already open only changes the end of the address.
addEventListener('hashchange', () => location.reload());
welcome();
