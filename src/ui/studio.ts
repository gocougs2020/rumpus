import type { App } from '../app';
import { drills, lasts, Script, type Drill, type Reader } from '../dev/drills';
import { packTake, Recorder, toFile, type PackedTake, type Result, type Take } from '../dev/recording';
import { judge } from '../dev/replay';
import { inWords, total } from '../dev/score';
import { isKid, isSize, sizeOf, SIZES, type Size } from '../dev/sizes';
import { TakeStore } from '../dev/store';
import { audio } from '../engine/audio';
import { speech } from '../engine/speech';
import type { Side } from '../motion/types';
import { load, save, settings } from '../settings';
import { $, el, esc } from './dom';
import { moveIcon } from './icons';
import { onPress } from './press';
import { sideNews } from './side-dialog';
import { drawSide } from './split-view';
import { drawView } from './view';

const GROUPS: [Drill['game'], string, string][] = [
  ['archery', 'Bullseye', 'Half-turned, bow hand to the screen'], ['bowling', 'Strike Alley', 'Facing the screen'], ['golf', 'Tee Time', 'Half-turned, front shoulder to the screen'],
  ['pass', 'Touchdown: passing', 'Half-turned, throwing arm at the back'], ['kick', 'Touchdown: kicking', 'Facing the screen, feet in view'], ['pitch', 'Big Swing: pitching', 'Half-turned, front shoulder to the screen'], ['bat', 'Big Swing: batting', 'Half-turned, front shoulder to the screen'],
  ['all', 'Not a shot', 'Moves that every game should ignore'],
];
const NAMES: Record<Reader, string> = { archery: 'Bullseye', bowling: 'Strike Alley', golf: 'Tee Time', pass: 'Passing', kick: 'Kicking', pitch: 'Pitching', bat: 'Batting' };
/** How long to stand still before a drill, so that it can be measured the same way a game measures it, in seconds. */
const STILL = 1.8;
/** Out of sight for this long and the take is no use, in seconds. */
const LOST = 2;

/** Whatever they typed last time, for the next one. */
interface About { hand: Side; size: Size; who: string; note: string }
const about = (): About => { const was = load<Partial<About>>('training', {}); return { hand: 'right', who: '', note: '', ...was, size: isSize(was.size) ? was.size : 'adult' }; };
const time = (s: number) => (s < 90 ? `${Math.round(s / 5) * 5} s` : `${Math.round(s / 60)} min`);
const size = (takes: PackedTake[]) => { const mb = takes.reduce((n, t) => n + t.main.data.length + t.side.data.length, 0) / 1e6; return mb < 0.1 ? 'under 0.1 MB' : `${mb.toFixed(1)} MB`; };
const said = ({ results }: Pick<PackedTake, 'results'>) => results.map((r) => { const s = summed(r, results.length > 1); return s[0].toUpperCase() + s.slice(1); }).join('. ');
/** What the games would have made of the same moves by someone bigger or smaller. */
const others = ({ results }: PackedTake) => (results[0]?.sizes ?? []).map(({ name }, i) => `${name}, ${inWords(total(results.flatMap((r) => r.sizes?.[i]?.score ?? [])))}`).join('. As ');
const summed = (r: Result, named: boolean) => (`${named ? `${NAMES[r.game as Reader]}: ` : ''}${inWords(r.one)}${r.two ? ` with one camera, ${inWords(r.two)} with two` : ''}`);

/**
 * Records real people making the moves that games read, a short drill at a time, and saves them as a file. Only
 * the points of the body are kept, with what was asked for and when, so that the games can be played back to
 * them later and tuned. `npm run replay` does that.
 */
export class StudioPages {
  private store = new TakeStore();

  /** @param go where to go next. `camera` turns the camera on and gives back what went wrong, or ''. `second` helps to add another. */
  constructor(private app: App, private go: { home: () => void; camera: () => Promise<string>; second: () => void }) {}

  /** The list of drills, with what has been recorded of each. */
  async open(news = '') {
    const from = this.app.current;
    await this.store.open();
    if (this.app.current !== from) return;
    const { input } = this.app, { takes } = this.store, { hand, size: tall, who, note } = about(), all = drills(hand, tall);
    input.holdLead = false; input.setPlayers(1);
    const of = (d: Drill) => takes.filter((t) => t.drill === d.id && sizeOf(t) === tall), left = (g: Drill['game']) => all.filter((d) => d.game === g && !of(d).length);
    const row = (d: Drill) => {
      const mine = of(d), last = mine.at(-1);
      return `<li${last ? ' class="got"' : ''}>${moveIcon(d.icon)}<div><b>${esc(d.title)}</b><small>${last ? `${mine.length > 1 ? `${mine.length} takes. Last: ` : ''}${esc(said(last))}` : `${d.reps.length} times, ${time(lasts(d))}${d.people > 1 ? ', needs two people' : ''}`}</small></div>
        <button class="btn small quiet" data-do="one" data-id="${d.id}" aria-label="${last ? 'Record again' : 'Record'}: ${esc(d.title)}">${last ? 'Again' : 'Record'}</button></li>`;
    };
    const group = ([game, name, how]: (typeof GROUPS)[number]) => {
      const mine = all.filter((d) => d.game === game), rest = left(game), solo = rest.filter((d) => d.people === 1);
      return `<section class="panel"><header><div><h2>${name}</h2><small>${how}</small></div>${solo.length > 1 || (solo.length && mine.length > 1) ? `<button class="btn small" data-do="group" data-id="${game}" aria-label="${solo.length < mine.filter((d) => d.people === 1).length ? 'Record the rest' : 'Record all'}: ${name}">${solo.length < mine.filter((d) => d.people === 1).length ? 'Record the rest' : 'Record all'}, ${time(solo.reduce((n, d) => n + lasts(d) + 15, 0))}</button>` : ''}</header><ul>${mine.map(row).join('')}</ul></section>`;
    };
    const root = el(`<section class="studio"><header class="studio-head"><button class="btn small quiet" data-do="back">All games</button><h1>Training studio</h1>
        <p>Record real moves, so the games can learn them. It keeps the points of your body and never the video, and nothing leaves this browser until you download it.</p></header>
      <p class="studio-news" role="status">${esc(news)}</p>
      <div class="studio-set">
        <section class="panel"><h2>1. Cameras</h2><p class="studio-cam" role="status"></p><p class="studio-rate"></p><p class="studio-side"></p>
          <div class="row"><button class="btn small" data-do="camera">Turn on camera</button><button class="btn small quiet" data-do="second">Second camera</button></div>
          <small>Record with two if you can. Every take can then be played back with one camera and with both, and the side view shows what one camera missed.</small></section>
        <section class="panel"><h2>2. Who and where</h2>
          <div class="studio-about"><label class="field">Throwing hand<select name="hand"><option value="right">Right</option><option value="left">Left</option></select></label>
          <label class="field">Height<select name="size">${Object.entries(SIZES).map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
          <label class="field wide">Who <input name="who" maxlength="24" autocomplete="off" placeholder="Adult 1"></label>
          <label class="field wide">Room and light<input name="note" maxlength="60" autocomplete="off" placeholder="2.5 m back, evening, lamp behind me"></label></div>
          ${isKid(tall) ? '<p class="studio-kid">A shorter list for a child, with more time for each move. It takes about 8 minutes, and you can stop after any of them.</p>' : ''}<small>All of this goes in the file, so a nickname is best.</small></section>
      </div>
      <h2 class="studio-title">3. Record</h2>
      <div class="studio-groups">${GROUPS.map(group).join('')}</div>
      <section class="panel studio-save"><div><h2>4. Download</h2><p>${takes.length ? `${takes.length} ${takes.length === 1 ? 'take' : 'takes'}, ${time(takes.reduce((n, t) => n + t.seconds, 0))}, ${size(takes)}.` : 'Nothing recorded yet.'}${this.store.fleeting ? ' <b>This browser can’t keep them, so download before you close the page.</b>' : ''}</p></div>
        <div class="row"><button class="btn" data-do="download"${takes.length ? '' : ' disabled'}>Download file</button><button class="btn quiet danger" data-do="clear"${takes.length ? '' : ' disabled'}>Delete all</button></div></section></section>`);
    const field = (n: string) => $<HTMLInputElement>(`[name=${n}]`, root), status = $('.studio-cam', root), side = $('.studio-side', root), rate = $('.studio-rate', root), on = $<HTMLButtonElement>('[data-do=camera]', root);
    // Set here, not in the page's text, since anyone can type anything.
    field('hand').value = hand; field('size').value = tall; field('who').value = who; field('note').value = note;
    const keep = () => save('training', { hand: field('hand').value, size: field('size').value, who: field('who').value.trim(), note: field('note').value.trim() });
    for (const n of ['who', 'note']) field(n).addEventListener('input', keep);
    // The instructions say which hand does what.
    field('hand').addEventListener('change', keep);
    // A child has drills of their own, and nobody's list is ticked off by someone of another size.
    field('size').addEventListener('change', () => { keep(); void this.open().then(() => document.querySelector<HTMLElement>('.studio [name=size]')?.focus()); });
    let sure = false, trouble = '';
    const camera = async () => { on.disabled = true; trouble = ''; status.textContent = 'Starting…'; trouble = await this.go.camera(); on.disabled = false; return !trouble && input.mode === 'camera'; };
    const start = async (ids: string[]) => {
      keep();
      const here = this.app.current, { hand, size: tall } = about();
      if (input.mode !== 'camera' && !(await camera())) { status.scrollIntoView({ block: 'center' }); return; }
      if (this.app.current === here) this.record(drills(hand, tall).filter((d) => ids.includes(d.id)));
    };
    onPress(root, {
      back: () => this.go.home(), camera: () => void camera(), second: () => this.go.second(),
      one: (b) => void start([b.dataset.id!]),
      group: (b) => void start(left(b.dataset.id as Drill['game']).filter((d) => d.people === 1).map((d) => d.id)),
      download: () => { const n = this.download(); $('.studio-news', root).textContent = `Saved ${n} to your downloads.`; },
      clear: (b) => {
        if (!sure) { sure = true; b.textContent = 'Press again to delete all'; return; }
        void this.store.remove(this.store.takes.map((t) => t.id)).then(() => this.open('All recordings deleted.'), () => this.open('This browser wouldn’t delete them.'));
      },
    });
    this.app.stage.clear();
    this.app.show({
      root, key: (e) => { if (e.code === 'Escape') this.go.home(); },
      update: () => {
        const cam = input.mode === 'camera'; on.hidden = cam;
        const text = on.disabled ? 'Starting…' : trouble || (cam ? 'Main camera on.' : 'The camera is off.'), more = cam ? sideNews(this.app) || 'No second camera yet.' : '';
        if (status.textContent !== text) status.textContent = text;
        // Kept apart from the line above, or a screen reader would read out every change.
        const speed = cam ? `${Math.round(input.engine.cameraFps)} pictures a second, ${Math.round(input.engine.fps)} read` : ''; if (rate.textContent !== speed) rate.textContent = speed;
        if (side.textContent !== more) side.textContent = more;
      },
    });
  }

  /** @returns the name of the file. */
  private download() {
    const file = toFile(this.store.takes), name = `wobblebops-training-${file.made.slice(0, 16).replace(/[:T]/g, '-')}.json`, url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
    // It has to be on the page, or pressing it does nothing.
    const a = el<HTMLAnchorElement>(`<a href="${url}" download="${name}" hidden></a>`); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return name;
  }

  /** Goes through some drills one after another, from across the room. */
  private record(list: Drill[], at = 0, news = '') {
    const drill = list[at], { input } = this.app;
    if (!drill) { void this.open('All done. Download the file when you’re ready.'); return; }
    input.setPlayers(drill.people); input.holdLead = false; input.recalibrate();
    const root = el(`<section class="ready take"><canvas class="view" aria-hidden="true"></canvas>
      <button class="btn quiet back" data-do="stop" data-hand data-say="stop|go back">Stop</button>
      <div class="side-inset" hidden><canvas aria-hidden="true"></canvas><b>Second camera</b></div>
      <i class="take-dot" hidden></i>
      <div class="scan-step take-card"><i>${moveIcon(drill.icon)}</i><div><small>${at + 1} of ${list.length} · ${drill.reps.length} times, ${time(lasts(drill))}</small><b tabindex="-1">${esc(drill.title)}</b><ul>${drill.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ul><p class="take-news" role="status">${esc(news)}</p></div></div>
      <div class="take-go"><button class="btn big" data-do="start" data-hand data-say="start|ready|record|go">Start</button><button class="btn quiet" data-do="skip" data-hand>Skip</button></div>
      <div class="take-cue" hidden><small></small><b aria-live="assertive"></b><div class="bar"><i></i></div></div></section>`);
    const view = $<HTMLCanvasElement>('.view', root), inset = $('.side-inset', root), dot = $('.take-dot', root), card = $('.take-card', root), go = $('.take-go', root), box = $('.take-cue', root), big = $('b', box), small = $('small', box), bar = $<HTMLElement>('.bar i', box), told = $('.take-news', root);
    const now = () => performance.now() / 1000, next = () => this.record(list, at + 1), again = (why: string) => this.record(list, at, why);
    let phase: 'intro' | 'still' | 'drill' | 'over' = 'intro', spent = 0, lost = 0, recorder: Recorder | null = null, script = new Script(drill);
    const show = (text: string, count: string) => { if (big.textContent !== text) big.textContent = text; small.textContent = count; };
    const begin = () => {
      if (phase !== 'intro') return;
      phase = 'still'; spent = lost = 0; script = new Script(drill); card.hidden = go.hidden = true; box.hidden = false; screen.pointing = false; this.app.cursor.rest();
      input.holdLead = true;
      // Recorded from here, where the trackers start afresh, so that they do just the same when it is played back.
      input.recalibrate(); const r = recorder = new Recorder(now());
      input.onReading = (from, bodies, aspect, t) => r.see(from, bodies, aspect, t, now());
      show('Stand still', 'Get ready'); speech.say('Stand still');
    };
    const give = () => {
      const { cue, now: rep } = script;
      if (!cue || !rep) return;
      recorder!.mark(script.rep, cue.say, !!cue.go, now());
      show(cue.say, `${script.rep + 1} of ${drill.reps.length}`); box.classList.toggle('go', !!cue.go); speech.say(cue.say); audio.play(cue.go ? 'go' : 'tick');
      const spot = rep.want?.aim; dot.hidden = !spot;
      if (spot) { dot.style.left = `${50 + spot.x * 100}%`; dot.style.top = `${50 - spot.y * 100}%`; }
    };
    const finish = async () => {
      phase = 'over'; input.onReading = null; dot.hidden = true; box.classList.remove('go'); show('Checking…', 'Got it');
      const take = this.taken(drill, recorder!, now());
      // Let that be drawn first, since playing it all back takes a moment.
      await new Promise((r) => setTimeout(r, 60));
      let results: Result[] = [];
      try { results = judge(take); } catch (e) { console.error(e); }
      const packed = await packTake(take, results); await this.store.add(packed);
      if (this.app.current !== screen) return;
      audio.play('win'); this.review(list, at, packed);
    };
    onPress(root, { stop: () => void this.open(), start: begin, skip: next });
    const hidden = () => { if (document.hidden && (phase === 'still' || phase === 'drill')) again('The page was hidden, so that one was dropped.'); };
    document.addEventListener('visibilitychange', hidden);
    const screen = {
      root, pointing: true,
      /** Talk in the room, or the page's own voice, mustn't press anything while it records. */
      get spoken() { return phase === 'intro'; },
      command: () => (phase === 'intro' ? undefined : false),
      leave: () => { input.onReading = null; input.holdLead = false; document.removeEventListener('visibilitychange', hidden); },
      update: (dt: number, t: number) => {
        drawView(view, input); inset.hidden = !input.side.on; if (input.side.on) drawSide($<HTMLCanvasElement>('canvas', inset), input, 'cover');
        if (phase === 'over') return;
        const here = input.trackers.every((m) => m.present), ready = here && input.trackers.every((m) => m.status === 'ready');
        if (phase === 'intro') {
          const say = news || (!here ? (drill.people > 1 ? 'Both step into view.' : 'Step into view.') : !input.side.on || input.views.rig ? 'Raise both hands to start.' : `${sideNews(this.app)} Then raise both hands to start.`);
          if (told.textContent !== say) told.textContent = say;
          if (t > 1.5 && ready && input.trackers.some((m) => m.did('handsUp'))) begin();
          return;
        }
        lost = here ? 0 : lost + dt;
        if (phase === 'still') {
          spent = ready ? spent + dt : 0; bar.style.transform = `scaleX(${Math.min(1, spent / STILL)})`;
          if (!here && lost > 0.5) show(drill.people > 1 ? 'Both step into view' : 'Step into view', 'Get ready'); else if (here) show('Stand still', 'Get ready');
          if (spent > STILL) { phase = 'drill'; give(); }
          return;
        }
        if (lost > LOST) { again('I lost sight of you, so let’s do that one again. Stand where the whole of you is in the picture.'); return; }
        if (script.step(dt)) { if (script.done) { void finish(); return; } give(); }
        bar.style.transform = `scaleX(${script.progress})`;
      },
      key: (e: KeyboardEvent) => { if (e.code === 'Escape') void this.open(); if (e.code === 'Enter' && !(e.target as Element).closest?.('button')) begin(); },
    };
    this.app.stage.clear(); this.app.show(screen);
    if (!news) speech.say(`${drill.title}. ${drill.how.join(' ')}`);
  }

  /** What came of a take, and what to do next. */
  private review(list: Drill[], at: number, take: PackedTake) {
    const { input } = this.app, more = at + 1 < list.length, seen = take.main.count / take.seconds, next = () => this.record(list, at + 1);
    const root = el(`<section class="ready take"><canvas class="view" aria-hidden="true"></canvas>
      <div class="scan-step take-card"><div><small>Saved</small><b tabindex="-1">${esc(take.title)}</b><p>${esc(said(take))}.</p>${others(take) ? `<p class="take-sizes">The same moves as ${esc(others(take))}.</p>` : ''}${seen < 20 ? `<p>Only ${Math.round(seen)} readings a second. More light helps, and so does closing other tabs.</p>` : ''}<p>${take.results.some((r) => r.one.asked > r.one.read || r.one.wrong) ? 'Misreadings are useful: they show what to fix. Record it again only if you did something else.' : ''}</p></div></div>
      <div class="take-go"><button class="btn big" data-do="next" data-hand data-say="next|carry on|done" autofocus>${more ? 'Next' : 'Done'}</button><button class="btn quiet" data-do="redo" data-hand data-say="do it again|again|redo">Do it again</button>${more ? '<button class="btn quiet" data-do="stop" data-hand>Stop here</button>' : ''}</div></section>`);
    const view = $<HTMLCanvasElement>('.view', root);
    onPress(root, {
      next, stop: () => void this.open(),
      // The one it replaces was a mistake, so it isn't kept.
      redo: () => void this.store.remove([take.id]).then(() => this.record(list, at), () => this.record(list, at)),
    });
    this.app.show({
      root, pointing: true, key: (e) => { if (e.code === 'Escape') void this.open(); },
      update: (_, t) => { drawView(view, input); if (t > 1.5 && input.trackers.some((m) => m.did('handsUp'))) next(); },
    });
  }

  private taken(drill: Drill, r: Recorder, now: number): Take {
    const { input } = this.app, { engine, side, views } = input, { hand, size: tall, who, note } = about(), { level, sensitivity, moves, flip, detail } = settings;
    return {
      id: crypto.randomUUID(), made: new Date().toISOString(), drill: drill.id, game: drill.game, title: drill.title, people: drill.people, ...(drill.putter && { putter: true }), who, note, hand, size: tall,
      seconds: r.seconds(now), reps: drill.reps.map(({ shot, what, want }) => ({ shot, what, ...(want && { want }) })), marks: r.marks, main: r.main, side: r.side,
      rig: views.rig, told: { side: views.auto ? 0 : views.side, angle: views.first.angle },
      setup: { cameraFps: engine.cameraFps, readsPerSecond: engine.fps, readMs: engine.ms, detail, delegate: engine.delegate, second: side.kind },
      // Children play in Kids mode, so that is how theirs is read.
      tune: { level: isKid(tall) ? 'kids' : level, sensitivity, moves: { ...moves }, flip },
    };
  }
}
