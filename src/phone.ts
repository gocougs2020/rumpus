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
    if (e instanceof CodeError && e.problem === 'version') end('Out of date', 'Reload Wobblebops on the computer, then scan its new code.');
    else end('Start on the computer', 'Open Wobblebops there, turn its camera on and choose Add a second camera. Then scan the code it shows with this phone.');
    return;
  }
  const root = card(`<h1>Be the second camera</h1><p>This phone will watch from the side, so Wobblebops can follow your arms when you turn. It follows one or two players.</p>
    <button class="btn big" type="button">Start camera</button>
    <p><small>Nothing is recorded or uploaded. This phone sends the positions of 33 points on each player’s body to the computer, and small pictures while the computer shows this view. Both go straight over your Wi-Fi and nowhere else.</small></p>`);
  $('button', root).addEventListener('click', () => void start());
}

async function start() {
  const root = card('<h1>Show this to the computer</h1><div class="phone-code"></div><p>Hold the screen up to the computer’s camera, about 30 cm (a foot) away, until this page changes.</p><p class="phone-news" role="status">Starting the camera…</p><div class="bar"><i></i></div>');
  const bar = $<HTMLElement>('.bar i', root), news = (text: string) => { $('.phone-news', root).textContent = text; };
  try { await camera.start('', facing, false, 640); } catch (e) {
    const why = PROBLEMS[e instanceof CameraError ? e.problem : 'unknown'];
    end(why.title, e instanceof CameraError && e.problem === 'denied' ? 'Allow the camera for this page. On an iPhone, tap the page menu beside the address, then Website Settings, Camera, Allow.' : why.fix, () => void start());
    return;
  }
  stayAwake();
  news('Loading body tracking…');
  // Load while the code is being shown, so it's ready by the time the phone is in place.
  const tracking = loaded ? Promise.resolve() : engine.init('lite', people, (f) => { bar.style.transform = `scaleX(${f})`; });
  tracking.then(() => {
    loaded = true; engine.setPeople(people); bar.style.transform = 'scaleX(1)'; news('Ready when the computer is.');
    if (camera.on) engine.start(camera.video);
  }, () => end('Body tracking didn’t load', 'Check this phone’s connection, then try again.', () => void start()));

  const answer = async () => {
    const mine = peer = new Peer();
    mine.onOpen = () => watch();
    mine.onLost = () => {
      if (peer !== mine) return;
      if (live) { end('Disconnected', 'To use this phone again, choose Add a second camera on the computer and scan its new code.'); return; }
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
      if (e instanceof NoNetwork) end('No Wi-Fi', 'Connect this phone to the same Wi-Fi as the computer, then try again.', () => void start());
      else end('That code didn’t work', 'Get a new code on the computer and scan it again.');
    }
  };
  await answer();
}

function watch() {
  live = true;
  const root = el(`<section class="phone-live" aria-label="Second camera"><div class="phone-picture"><canvas aria-hidden="true"></canvas></div><p class="phone-says" role="status">Connected</p>
    <div class="phone-foot"><p>Stand this phone to one side of where you play, 2 to 3 metres (7 to 10 feet) away, at waist to chest height and pointing at you. With two players, stand it 3 to 4 metres (10 to 13 feet) away, halfway between the side and the screen. Leave it on this screen.</p><button class="btn quiet" type="button">Use the other camera</button></div></section>`);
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
    const view = allInView(bodies, people), text = !loaded ? 'Loading…' : { nobody: people > 1 ? 'Point me at both players' : 'Point me at the player', one: 'I only see one of you. Move me back or turn me sideways', close: 'Move me back so I see all of you', far: 'Move me a bit closer', good: people > 1 ? 'I can see you both' : 'I can see you' }[view];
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
  catch { end('The camera stopped', 'Scan the computer’s code again to restart it.'); }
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
