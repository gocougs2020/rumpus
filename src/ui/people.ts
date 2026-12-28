import type { App } from '../app';
import { audio } from '../engine/audio';
import { speech } from '../engine/speech';
import { ageNow, cleanName, enhanced, newId, people, type MotionId, type Move } from '../motion/motion-id';
import { Scan, TIMES, type Step } from '../motion/scan';
import { settings } from '../settings';
import { Court } from './court';
import { DETAILS, readDetails, type Detail } from './dictate';
import { $, el, esc } from './dom';
import { readHeight, tellHeight } from './height';
import { moveIcon, type MoveIcon } from './icons';
import { onPress } from './press';
import { drawView } from './view';

const SAYS: Record<Step, { title: string; icon: MoveIcon; how: string }> = {
  stand: { title: 'Stand tall', icon: 'still', how: 'Face the screen with your arms by your sides, and hold still.' },
  wide: { title: 'Arms out wide', icon: 'wide', how: 'Hold both arms straight out to the sides.' },
  jump: { title: 'Jump', icon: 'jump', how: `Jump ${TIMES} times, the way you would in a game.` },
  duck: { title: 'Duck', icon: 'duck', how: `Duck down and stand up again, ${TIMES} times.` },
  step: { title: 'Step to the side', icon: 'side', how: `Step to one side and back, ${TIMES} times. Either side is fine.` },
  throw: { title: 'Throw', icon: 'throw', how: `Throw a pretend ball at the screen, ${TIMES} times.` },
};
const MOVE_NAMES: Record<Move, string> = { jump: 'jumping', duck: 'ducking', step: 'stepping', throw: 'throwing' };

/** Said wherever someone might speak their own name and age, since it isn't only this device that hears it. */
const HEARD = 'Chrome and Edge send what you say to their speech service to turn it into words.';
/** What the details page asks for, a thing at a time, when it is being filled in out loud. */
const ASKS: Record<Detail, { ask: string; such: string }> = {
  name: { ask: 'Say your name', such: '“Sam”, or spell it out' },
  age: { ask: 'How old are you?', such: '“seven”, or “skip”' },
  height: { ask: 'How tall are you?', such: '“four foot five”, “134 centimetres” or “skip”' },
  hand: { ask: 'Which hand do you throw with?', such: '“left”, “right” or “not sure”' },
};

/** The pages where people get a Motion ID, so the game knows them and their body the next time. */
export class PeoplePages {
  /** @param go how to leave, and how to have the camera on and voice commands listening. */
  constructor(private app: App, private go: { home: () => void; lab: () => void; voice: () => void; camera: () => Promise<boolean> }) {}

  /** Everyone it knows. */
  list() {
    const { input } = this.app, here = input.roster.at(input.lead), camera = input.mode === 'camera';
    const about = (p: MotionId) => [ageNow(p) === null ? '' : `Age ${ageNow(p)}`, p.height ? tellHeight(p.height) : '', p.hand ? `${p.hand}-handed` : ''].filter(Boolean).join(' · ');
    const knows = (p: MotionId) => (!p.readings ? 'Not scanned yet' : enhanced(p) ? `Enhanced: knows your body, and your ${(Object.keys(p.moves) as Move[]).map((m) => MOVE_NAMES[m]).join(', ')}` : 'Basic: knows your body');
    const card = (p: MotionId) => `<li class="person${here?.id === p.id ? ' here' : ''}"><div><b>${esc(p.name)}</b>${here?.id === p.id ? '<i>Playing now</i>' : ''}</div>${about(p) ? `<p>${esc(about(p))}</p>` : ''}<p>${esc(knows(p))}</p>
      <div class="row">${here?.id === p.id || !camera ? '' : `<button class="btn small" data-do="me" data-id="${p.id}" data-say="I am ${esc(p.name)}|this is ${esc(p.name)}" data-hand>This is me</button>`}
        <button class="btn small quiet" data-do="scan" data-id="${p.id}" data-say="scan ${esc(p.name)}|scan ${esc(p.name)} again" data-hand>${p.readings ? 'Scan again' : 'Scan'}</button>
        ${p.readings ? `<button class="btn small quiet" data-do="moves" data-id="${p.id}" data-say="record ${esc(p.name)}|record ${esc(p.name)}’s moves" data-hand>${enhanced(p) ? 'Record moves again' : 'Record moves'}</button>` : ''}
        <button class="btn small quiet" data-do="edit" data-id="${p.id}" data-say="change ${esc(p.name)}|${esc(p.name)}’s details|edit ${esc(p.name)}" aria-label="Change ${esc(p.name)}’s details">Details</button></div></li>`;
    const root = el(`<section class="people tri">
      <div class="col left"><header class="lead"><button class="btn quiet back" data-do="back" data-hand>Motion lab</button><h1>Motion ID</h1></header>
        <div class="panel"><p>A Motion ID is your body’s own measurements: how wide your shoulders are, and how long your arms and legs are for your size. With one, the games know you when you walk up, and fit themselves to the way you move.</p>
          <button class="btn" data-do="add" data-say="add a player|new player|add player" data-hand${people.list.length ? '' : ' autofocus'}>Add a player</button>
          <p class="note">It’s kept in this browser, on this device, and the games never send it anywhere. Only numbers and what you type are saved, not pictures. Two people of much the same build can look alike to it, so then it asks.</p></div></div>
      <div class="mid"></div>
      <div class="col right">${people.list.length ? `<ul class="persons">${[...people.list].sort((a, b) => b.last - a.last || b.made - a.made).map(card).join('')}</ul>` : '<div class="panel"><h2>Nobody yet</h2><p>Add the people who play here. A scan takes about ten seconds.</p></div>'}
        ${here ? `<button class="btn quiet" data-do="nobody" data-hand>I’m not ${esc(here.name)}</button>` : ''}</div></section>`);
    const court = new Court(this.app.stage, input, 0), who = (b: HTMLElement) => people.get(b.dataset.id ?? '');
    onPress(root, {
      back: () => this.go.lab(),
      add: () => this.details(null),
      edit: (b) => this.details(who(b)),
      me: (b) => { input.roster.say(input.lead, who(b)); this.list(); },
      nobody: () => { input.roster.say(input.lead, null); this.list(); },
      scan: (b) => { const p = who(b); if (p) void this.scan(p, true, false); },
      moves: (b) => { const p = who(b); if (p) void this.scan(p, false, true); },
    });
    let shown = here?.id;
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); const now = input.roster.at(input.lead)?.id; if (now !== shown) { shown = now; this.list(); } }, key: (e) => { if (e.code === 'Escape') this.go.lab(); } });
  }

  /** Name, age and the rest, for someone new or someone it knows. */
  details(p: MotionId | null) {
    const root = el(`<section class="editor"><form class="panel" novalidate><h1>${p ? 'Your details' : 'Who’s playing?'}</h1>
      <div class="tell" role="status"></div>
      <label class="field" for="id-name">Name<input id="id-name" name="name" maxlength="16" autocomplete="off" aria-describedby="id-wrong"${p ? '' : ' autofocus'}></label>
      <label class="field" for="id-age">Age (optional)<input id="id-age" name="age" type="number" inputmode="numeric" min="1" max="120" autocomplete="off" aria-describedby="id-age-note id-wrong"><small class="note" id="id-age-note">For age 7 and under, small moves count, as at the Kids level.</small></label>
      <label class="field" for="id-height">Height (optional)<input id="id-height" name="height" autocomplete="off" placeholder="134 cm or 4 ft 5" aria-describedby="id-height-note id-wrong"><small class="note" id="id-height-note">Makes the second camera’s distances exact.</small></label>
      <fieldset class="side-where"><legend>Which hand do you throw with?</legend>${([['left', 'Left'], ['right', 'Right'], ['', 'Not sure']] as const).map(([v, text]) => `<label><input type="radio" name="hand" value="${v}" data-say="${text}${v ? `|${v} hand|${v} handed` : ''}"${(p?.hand ?? '') === v ? ' checked' : ''}><span>${text}</span></label>`).join('')}</fieldset>
      <p class="wrong" id="id-wrong" role="alert"></p>
      <div class="row"><button class="btn" type="submit" data-say="save|save it|done|finished${p ? '' : '|scan me'}">${p ? 'Save' : 'Save and scan me'}</button><button class="btn quiet" type="button" data-do="cancel" data-say="cancel|go back">Cancel</button>${p ? '<button class="btn quiet danger" type="button" data-do="delete" data-say="delete|press again|yes delete">Delete</button>' : ''}</div>
      <p class="note saved"></p></form></section>`);
    const form = $<HTMLFormElement>('form', root), field = (n: string) => $<HTMLInputElement>(`[name=${n}]`, form), wrong = $('.wrong', form);
    if (p) { field('name').value = p.name; field('age').value = String(ageNow(p) ?? ''); field('height').value = p.height ? `${p.height} cm` : ''; }
    const court = new Court(this.app.stage, this.app.input, 0);
    const { voice } = this.app, tell = $('.tell', form), saved = $('.saved', form);
    // For someone new it asks for each thing in turn. Someone it knows says what to change.
    let asking: Detail | null = p ? null : 'name', told = '', spoke: Detail | null = null;
    const passed = new Set<Detail>();
    const empty = (d: Detail) => (d === 'hand' ? !form.querySelector<HTMLInputElement>('[name=hand]:checked')?.value : !field(d).value.trim());
    const next = () => { asking = p ? null : DETAILS.find((d) => empty(d) && !passed.has(d)) ?? null; };
    const ask = () => {
      const html = !voice.supported ? '' : !voice.listening ? `<button class="btn small quiet" type="button" data-do="voice" data-hand>Fill this in by voice</button><small class="note">${HEARD}</small>`
        : asking ? `<b>${ASKS[asking].ask}</b><span>Say ${ASKS[asking].such}</span>`
        : p ? '<b>Say what to change</b><span>Such as “age eight” or “I throw left-handed”, then “save”</span>' : '<b>All filled in</b><span>Say “save”, or say anything again to change it</span>';
      if (html !== told) { told = html; tell.innerHTML = html; saved.textContent = `Saved in this browser only.${voice.listening ? ` ${HEARD} To type instead, turn voice commands off in Settings.` : ''}`; }
      for (const d of DETAILS) (d === 'hand' ? $('fieldset', form) : field(d).closest('.field')!).classList.toggle('asked', voice.listening && asking === d);
      // Small children can't read the question.
      if (voice.listening && asking && asking !== spoke) { spoke = asking; if (settings.level === 'kids') speech.say(ASKS[asking].ask); }
    };
    const put = (d: Detail, value: string) => {
      const f = d === 'hand' ? $<HTMLInputElement>(`[name=hand][value="${value}"]`, form) : field(d);
      if (d === 'hand') f.checked = true; else f.value = value;
      f.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const dictate = (heard: string, bare: boolean) => {
      const said = readDetails(heard, asking, bare); if (!said) return false;
      if (said.skip) { if (!asking) return false; passed.add(asking); next(); ask(); return true; }
      const again = said.clear ?? said.go;
      if (said.clear) put(said.clear, '');
      if (again) { passed.delete(again); asking = again; spoke = null; ask(); return true; }
      if (said.name !== undefined) put('name', said.name);
      if (said.age !== undefined) put('age', String(said.age));
      if (said.height !== undefined) put('height', tellHeight(said.height).replace(/ \(.*/, ''));
      if (said.hand !== undefined) { put('hand', said.hand); passed.add('hand'); }
      next(); ask();
      return true;
    };
    ask();
    form.addEventListener('input', next);
    form.addEventListener('input', (e) => { if ((e.target as Element).hasAttribute('aria-invalid')) { (e.target as Element).removeAttribute('aria-invalid'); wrong.textContent = ''; } });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = (n: string, text: string) => { wrong.textContent = text; form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid')); field(n).setAttribute('aria-invalid', 'true'); field(n).focus(); };
      const name = cleanName(field('name').value), age = field('age').value.trim(), tall = field('height').value.trim(), height = readHeight(tall), years = Number(age);
      if (!name) return bad('name', 'Type a name, so the game knows what to call you.');
      if (people.list.some((q) => q !== p && q.name.toLowerCase() === name.toLowerCase())) return bad('name', `There’s already a ${name}. Add an initial to tell you apart.`);
      if (field('age').validity.badInput || (age && !(years >= 1 && years <= 120))) return bad('age', 'Type an age from 1 to 120, or leave it empty.');
      if (tall && height === null) return bad('height', 'Type a height such as 134 cm or 4 ft 5, or leave it empty.');
      const hand = (form.querySelector<HTMLInputElement>('[name=hand]:checked')?.value || null) as MotionId['hand'], said = { name, age: age ? Math.floor(years) : null, height, hand };
      if (p) {
        // Their birthday stays where it was unless they gave another age.
        const { aged } = p, same = said.age === ageNow(p);
        Object.assign(p, said, same ? { age: p.age, aged } : { aged: Date.now() }); people.put(p); this.app.input.roster.refresh(); this.list();
        return;
      }
      // The camera can take a moment to start, and a second "save" would find the name already taken.
      const go = $<HTMLButtonElement>('[type=submit]', form);
      go.disabled = true; go.textContent = 'Starting the camera…';
      const made = newId(said); people.put(made); void this.scan(made, true, false);
    });
    let sure = false;
    onPress(root, { voice: () => { this.go.voice(); ask(); }, cancel: () => this.list(), delete: (b) => { if (sure && p) { people.drop(p.id); this.app.input.roster.refresh(); this.list(); } else { sure = true; b.textContent = 'Press again to delete'; } } });
    this.app.show({ root, dictate, update: (dt, t) => { court.update(dt, t); ask(); }, key: (e) => { if (e.code === 'Escape') this.list(); } });
  }

  /** Measures someone while they do as they are asked in front of the camera. */
  async scan(p: MotionId, body: boolean, moves: boolean) {
    const { input } = this.app;
    if (input.mode !== 'camera' && !(await this.go.camera())) { this.go.home(); return; }
    // Nobody is anybody until this is over, and their moves are read as anyone's would be.
    input.holdLead = true;
    const seat = input.roster.seats[input.lead], tracker = input.trackers[input.lead], scan = new Scan(seat.meter, body, moves);
    input.recalibrate(); tracker.personal = null; tracker.lateralAutoRecenter = false;
    const root = el(`<section class="ready scan"><canvas class="view" aria-hidden="true"></canvas>
      <button class="btn quiet back" data-do="back" data-hand>Stop</button>
      <div class="scan-step" role="status"><i></i><div><b></b><p></p></div></div>
      <div class="cues"><div class="cue"><small>${esc(p.name)}</small><p role="status">Step into view</p><div class="bar"><i></i></div></div></div>
      ${moves ? '<button class="btn quiet scan-skip" data-do="skip" data-say="skip|skip this one" data-hand>Skip this one</button>' : ''}</section>`);
    const view = $<HTMLCanvasElement>('.view', root), step = $('.scan-step', root), cue = $('.cue', root), text = $('p', cue), bar = $<HTMLElement>('.bar i', cue);
    let shown: Step | null = null, over = false;
    const finish = () => {
      over = true; audio.play('win');
      if (body) { const { sizes, readings } = scan; if (Object.keys(sizes).length) { p.sizes = sizes; p.readings = Math.max(1, readings * 3); } }
      if (moves) p.moves = { ...p.moves, ...scan.moves };
      people.put(p); input.holdLead = false; input.roster.say(input.lead, p);
      this.done(p, body ? scan.missing.length : 0, moves);
    };
    onPress(root, { back: () => this.list(), skip: () => { if (scan.step) scan.skip(); } });
    this.app.show({
      root, pointing: true,
      leave: () => { input.holdLead = false; tracker.lateralAutoRecenter = true; if (!over) { seat.meter.reset(); input.roster.refresh(); } },
      update: (dt) => {
        if (over) return;
        drawView(view, input, body);
        if (!scan.step) { finish(); return; }
        if (scan.step !== shown) {
          shown = scan.step; const s = SAYS[shown];
          $('i', step).innerHTML = moveIcon(s.icon); $('b', step).textContent = s.title; $('p', step).textContent = s.how;
          if (settings.level === 'kids') speech.say(s.how);
          // Every move starts from where they are standing now.
          if (shown !== 'stand' && shown !== 'wide') input.recenterNow();
        }
        const advice = scan.advice(tracker), counting = shown !== 'stand' && shown !== 'wide', got = tracker.status === 'ready' ? scan.update(tracker, dt) : null;
        if (got) audio.play(got === 'next' ? 'good' : 'tick');
        const say = advice || (tracker.status !== 'ready' ? 'Hold still…' : counting ? `${Math.round(scan.progress * TIMES)} of ${TIMES}` : 'Hold it there…');
        if (text.textContent !== say) text.textContent = say;
        bar.style.transform = `scaleX(${scan.progress})`; cue.classList.toggle('ok', !advice && scan.progress > 0);
      },
      key: (e) => { if (e.code === 'Escape') this.list(); },
    });
  }

  /** What the scan found, and what there is to do next. */
  private done(p: MotionId, missing: number, moves: boolean) {
    const { input } = this.app, { sizes } = p, poor = missing > 2;
    const cm = (part: keyof typeof sizes) => { const s = sizes[part], legs = (sizes.thigh ?? 0) + (sizes.shin ?? 0); return s === undefined || !p.height || !legs ? '' : `${Math.round((s * p.height) / (legs + 1 + (sizes.neck ?? 0.42) + 0.35))} cm`; };
    const rows = ([['Shoulders', 'shoulders'], ['Upper arm', 'upper'], ['Forearm', 'fore'], ['Thigh', 'thigh'], ['Lower leg', 'shin']] as const).filter(([, k]) => sizes[k] !== undefined).map(([name, k]) => `<div><dt>${name}</dt><dd>${cm(k) ? `about ${cm(k)}` : `${Math.round(sizes[k]! * 100)}% of your trunk`}</dd></div>`).join('');
    const root = el(`<section class="results tri"><div class="col left"><div class="panel"><h1>${poor ? 'Not quite' : moves ? `Got it, ${esc(p.name)}!` : `Hello, ${esc(p.name)}!`}</h1>
        <p>${poor ? 'It couldn’t see enough of you to know you next time. Stand further back, so your feet are in the picture, and scan again.' : moves ? 'Jumps, ducks, steps and throws now count at the size you make them.' : 'Your Motion ID is ready. The games will know you when you walk up.'}</p>${poor || moves ? '' : `<dl class="measured">${rows}</dl>`}</div></div>
      <div class="mid"></div>
      <div class="col right"><div class="panel choose">${poor ? '<button class="btn big" data-do="again" data-hand autofocus>Scan again</button>' : moves ? '' : '<button class="btn big" data-do="moves" data-say="record my moves" data-hand autofocus>Record my moves</button><p>Optional, and takes under a minute. Jump, duck, step and throw a few times, so the games fit how you move.</p>'}
        <button class="btn big${moves && !poor ? '' : ' quiet'}" data-do="home" data-hand${moves && !poor ? ' autofocus' : ''}>Play games</button></div></div></section>`);
    const court = new Court(this.app.stage, input, 0, 9.4, poor ? -1 : 0);
    onPress(root, { again: () => void this.scan(p, true, false), moves: () => void this.scan(p, false, true), home: () => this.go.home() });
    this.app.show({ root, pointing: true, update: (dt, t) => court.update(dt, t), key: (e) => { if (e.code === 'Escape') this.go.home(); } });
  }
}
