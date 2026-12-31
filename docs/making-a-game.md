# Making a game

A game is one file in `src/games/` and one entry in a list in `src/games/index.ts`. The camera, body tracking, calibration, countdown, pause, score cards, results and two-player setup are already handled. Your file decides what appears and what each move does.

## A complete game

Save this as `src/games/stars.ts`. Stars fall, and you catch them with your hands.

```ts
import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, camera, gradient, lights, mesh, vinyl } from '../engine/stage';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 45;

class Stars implements Game {
  private fx: Particles;
  private people: { avatar: Avatar; home: number; score: number }[];
  private stars: THREE.Mesh[] = [];
  private next = 1;
  private over = false;
  private hand = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const scene = ctx.stage.scene, two = ctx.players.length > 1;
    scene.background = gradient('#1c1147', '#6d3fb8');
    lights(scene);
    const floor = mesh(new THREE.PlaneGeometry(60, 60), vinyl('#8f86b8'));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    this.fx = new Particles(scene);
    this.people = ctx.players.map((p, i) => ({
      avatar: new Avatar(scene, p.kit, -1, String(i + 1)), home: two ? (i ? 2.5 : -2.5) : 0, score: 0,
    }));
    ctx.stage.views = [{ camera: camera(50, [0, 3.4, 9], [0, 2.2, 0]) }];
    ctx.audio.music(SONGS.snow);
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, rand } = this.ctx;
    hud.time(LENGTH - t);

    this.next -= dt;
    if (this.next <= 0) {
      this.next = 0.8;
      const star = ball(0.3, vinyl('#ffd02e', { emissive: '#ffb300', emissiveIntensity: 0.5 }), [(rand() * 2 - 1) * 4, 7, 0]);
      stage.scene.add(star); this.stars.push(star);
    }
    for (const star of this.stars) star.position.y -= dt * 2.4;

    this.people.forEach((me, i) => {
      const { motion, kit } = players[i];
      me.avatar.group.position.x = me.home + motion.across(2, 3.5);
      me.avatar.update(motion.pose, dt, { x: 0 });
      for (const side of ['lHand', 'rHand'] as const) {
        me.avatar.at(side, this.hand);
        for (const star of this.stars) {
          if (star.position.distanceTo(this.hand) > 0.7) continue;
          me.score += motion.jumping ? 20 : 10;
          audio.play('coin'); hud.pop(motion.jumping ? 'Air catch! +20' : '+10', stage.toScreen(star.position), kit.css);
          this.fx.burst(star.position, { colors: ['#ffd02e', '#ffffff'] });
          star.position.y = -9;
        }
      }
      hud.score(i, me.score);
    });

    this.stars = this.stars.filter((s) => s.position.y > -1 || (stage.scene.remove(s), false));
    this.fx.update(dt);
    if (t >= LENGTH && !this.over) { this.over = true; this.ctx.finish(this.people.map((p) => p.score)); }
  }
}

export const stars: GameInfo = {
  id: 'stars', title: 'Star Catch', tagline: 'Catch falling stars with your hands', color: '#6f3fd9', ink: '#ffffff', length: '45 seconds',
  moves: [{ icon: 'reach', text: 'Reach for a star' }, { icon: 'jump', text: 'Jump to catch it for double points' }],
  create: (ctx) => new Stars(ctx),
};
```

Then add it to a list in `src/games/index.ts`. `MORE` is the page behind the **More games** card, and has room to grow. `HOME` is the home screen, which is full: to put a game there, move another one to `MORE`.

```ts
import { stars } from './stars';
export const MORE: GameInfo[] = [wall, buckets, rope, climb, kayak, spells, archery, golf, disc, tennis, boxer, bop, stars];
```

The card picture is `public/thumbs/<id>.webp`, 640 by 400. A screenshot of the game works well.

## What you can read from a player

`ctx.players[i].motion` is updated before every frame. Distances are measured in torso lengths (shoulders to hips), so a child near the camera and an adult further back play the same.

| Read this | For |
|---|---|
| `did('jump')`, `did('duck')`, `did('clap')`, `did('handsUp')`, `did('armsOut')`, `did('step')` | True for the one frame when the move happens |
| `events` | The same moments with detail: the direction of a jump, the hand and aim of a `throw` and how many seconds `ago` the camera saw it, the new `lane` |
| a `swing` in `events` | A full arm swing in detail, for bowling, pitching or batting. See below |
| `jumping`, `ducking`, `handsUp`, `armsOut` | True for as long as the move is held |
| `lane` | -1 left, 0 middle, 1 right |
| `offset`, `lift`, `crouch` | How far sideways, how high and how low, as smooth numbers |
| `running`, `cadence` | Running in place: strength from 0 to 1, and steps a second |
| `hands.left`, `hands.right` | Position, speed, reach, and whether the hand is raised or visible. `fromX` and `fromY` are measured from where the shoulders are now, so they stay the same when the player crouches. With a second camera, `ahead` is how fast a hand is coming towards the screen and `out` is how far in front of the shoulder it is. Both are null without one. `room` is the wrist as both cameras measure it, for games with `second: 'hands'`, and null whenever the second one can't see it |
| `feet` | Where each foot is from the hips, and whether it is `down` on the floor, or null when the camera can't see them. `z` needs a second camera |
| `stepped` | How far they have stepped towards the screen, in torso lengths. Back is negative |
| `now` | The time on the clock that every `ago` counts back from |
| `across(gain, most)` | Where they stand across the game: `pose.x * gain`, and never past `most`. Use it for anything steered by stepping sideways. Once their play area has been measured, its edges are `most`, whatever size the room is |
| `late`, `then()`, `wasJumpingAt()` and the rest | What they did at the moment that matters. See the next section |
| `pose` | The whole body. Hand it to `avatar.update()` and the toy copies the player. Feet on the floor stay planted while you move the toy; set `avatar.riding = true` if it stands on something that carries it, such as skis |
| `framing` | How much of the body the camera sees, from `shoulders` to `full` |
| `stats` | Totals for the round |

Left and right are always the player's own, as in a mirror.

### Judging the right moment

What a game hears is always a little old: the camera, the tracking and sometimes the screen each add to it. `motion.late` is how old, in seconds. To be fair to someone who moved just in time, ask what they were doing *then*, and wait `late` seconds before you decide that they missed:

```ts
// The rope reached their feet at `pass`, and `t` is the game's time now.
if (t >= pass + 0.1 + motion.late) {
  const then = motion.then(t - pass); // the same moment on the tracker's clock
  const clear = motion.wasJumpingAt(then - 0.1, then + 0.1);
}
```

| Ask | For |
|---|---|
| `then(ago)` | The time to ask the others about, for something your game drew `ago` seconds ago |
| `wasJumpingAt(from, to)`, `wasDuckingAt(from, to)` | Whether they were, at any time between the two. Leave `to` out for one moment |
| `handPositionAt(side, time)` | Where a hand was, as in `hands` |
| `bodyPositionAt(time)` | `x`, `lift`, `crouch` and `lane` |
| `velocityAt(time)` | How fast they went sideways and upwards |

It remembers the last 0.8 seconds. The positions are null for a time when nobody was seen.

Every entry in `events` is dated as well. `occurredAt` is when they did it, such as when their feet left the floor, `capturedAt` is when the picture was taken, `detectedAt` is when your game heard, and `confidence` runs from 0 to 1.

Cap how long you wait, at about 0.2 seconds, so a very slow camera doesn't hold the game up. And leave alone whatever the player steers by watching it, such as a plane through a ring. There the picture on the screen is what they are answering to.

### Things that touch

A fast hand can pass right through a ball between two frames. The helpers in `src/games/sweep.ts` follow both of them along the way: `sweepHandAgainstSphere` for one hand and one ball, and `sweepBodyAgainstTarget` for a whole body blocking something. `wasAt` says where something thrown was a moment ago.

### Telling the tracker what's due

If your game knows which move comes next, say so every frame:

```ts
motion.expect('jump', secondsUntilTheHurdle); // or 'duck', or 'throw'
motion.expect(null);                          // nothing is due
```

A jump, duck or throw that is due counts at 80% of its usual size, easing in over the last second. Outside Kids mode, a jump or duck that isn't due needs 10% more than usual, so a wobble is less likely to count. While a jump is due, bent knees have to stay bent for a quarter of a second before they count as a duck, since they are most likely the start of the jump. Someone running in place gets no help with a jump, because their bobbing could pass for one. A game that never calls `expect` gets the ordinary sizes. Don't use it where a mistaken move costs the player something, such as a timed shot.

### Aiming with a swing

`throw` tells you that someone threw. `swing` tells you exactly how, which is what a bowling ball or a bat needs:

```ts
for (const e of motion.events) {
  if (e.type === 'swing' && e.style === 'under') roll({ aim: e.angle, spin: e.bend, power: e.speed });
}
```

| Field | Meaning |
|---|---|
| `style` | `under` (a bowling roll), `over` (a pitch) or `side` (a bat or racket) |
| `angle` | Degrees off straight. Right is positive for `under` and `over`. Rising is positive for `side` |
| `bend` | How much the path curves, from -1 to 1. Use it for spin |
| `to` | Which way a `side` swing goes: -1 left, 1 right |
| `speed` | Torso lengths a second at the fastest point. About 4 is gentle and 10 is hard |
| `forward` | Only with a second camera: the arm's fastest speed towards the screen, in torso lengths a second. Prefer it to `speed` for how hard something was thrown. A swing that went backwards isn't sent at all when both cameras saw it |
| `release` | Only with a second camera, for `under` and `over`: the arm's true direction as it let go. `yaw` is degrees to the right of the screen, `up` is degrees above level, and `speed` is torso lengths a second. Prefer it to `angle` when it's there |
| `x`, `y`, `ago` | Where the hand was at its fastest, and how many seconds ago. Use `ago` to judge the timing of a hit |
| `both` | Both hands swung together. This arrives as one swing |
| `bat` | Only with a second camera, for both hands: how fast the `hands` and the `barrel` of a bat went, and the `reach` of the hands from the body |
| `sure` | Only with a second camera: how far to believe its `position`, `depth`, `direction`, `velocity` and `timing`, from 0 to 1. `weight()` in `src/motion/confidence.ts` turns one into how much it should count |

It arrives just after the fastest point of the swing. Differences of a few degrees are real, so let them matter, but forgive the last degree or two. Real arms rarely swing dead straight, and `src/games/aim.ts` has tools for that:

- `Groove` learns one habit, such as an arm that always drifts left, so you can take it out.
- `ThrowingArm` does that for a whole throw. It tells you how far off line, how curved and how hard this one was *for this player*.
- `ThrowReader` pairs a `throw` with the `swing` that follows. Let the ball go on `started`, then adjust it on `detailed`.
- If your game ever slows something down, as Big Swing does with the ball at the plate, judge the player against what was on the screen. `BallTrail` in `src/games/baseball/trail.ts` remembers it.
- `Flight` moves a thrown ball and lets you adjust its path on the way without it jumping.

Call `ctx.keySwing(i, 'under')` to make the keyboard and mouse do your game's swing, `'catch'` to crouch with one glove up, `'wings'` to hold both arms out and tilt them, `'shot'` to bend and shoot a ball with both hands, or `'bow'`, `'club'`, `'disc'` or `'kick'` for those. Call it when a shot is ready to be played, and again on the first `update()`, because the stand-in body settles for a moment each time. Set `swinging: 'Bowl'` in the game's details to show that word when the camera sees one.

### Strokes one camera can read

One camera can't see how far a hand moves towards it, so ask it for what it does see well:

- `Strokes`, in `src/games/stroke.ts`: tells you that an arm swept across, which one, how fast, and how many seconds ago it was at its fastest. The moment is right to about a tenth of a second. The direction isn't reliable once someone has turned, so let the timing decide where the ball goes, as Match Point does.
- `Bow`, `Club` and `Flinger`, next to the games that use them, each read one movement from the hands alone.
- `ctx.stand(i, 'Stand half-turned…')` shows a player how to stand. It says nothing on the keyboard or with a second camera. Put the same advice in the game's details as `stance`, and set `second` if the game needs a second camera's measurements. `'full'` gives it everything both cameras see, for throws and swings at the screen. `'hands'` plays from the main camera and only fills in `hands.left.room` and `hands.right.room`: where each wrist is in the room, and `vz`, how fast it goes towards the screen. Leave it out for everything else, and the game never hears from the second camera, so its delays and gaps can't shake anything. Prefer a step to the side for aiming: every camera sees that well. `Footing` in `src/games/footing.ts` holds the aim still while the arm swings.

`tests/one-camera.ts` has a made-up person who throws, swings and shoots at any angle to the camera, with the shake a real one adds. Test a new movement with it before you build a game on it.

## Taking turns

Add `turns: true` to the game's details, and three to eight people can share it with one in the picture at a time. A game without it still works for that many: each of them plays a whole round, one after another, and the scores are compared at the end. `ctx.players` then has everybody in it, and `ctx.turns` is there: `up` is whose turn it is, and `call(i)` stops the game, asks that person to step up, measures them, and counts them in. `ctx.turns` is null when nobody is taking turns. `src/games/links/round.ts` is a whole round built this way, shared by golf and disc golf. It also has two people play at once, each on their own half of the screen.

Keep a state for each player, show only the view of whoever is up, and start their throwing and swinging readers again when they are called. `tests/two-players.test.ts` plays every game with two people, and lists which ones split the screen and which take turns, so add yours there.

## Names for a voice

People ask for a game by its title. Add `called: ['golf']` for what else they might say.

## Tools for building the scene

- `Pump`, in `src/games/moves.ts`: tells you when a hand is pushed down, for a dribble or a paddle stroke.
- `ctx.stage`: the Three.js `scene`, the camera `views`, and `toScreen()` to place text over a 3D point. Every game is for two people at once. Either put both in one view, or set two views to split the screen and add `split: true` to the game's details. With a split screen, say what is only for one of them with `pop` or `prompt`, since `say` is in the middle of the screen and belongs to both. If two really can't, `solo: true` has them play one after the other instead. None does so now. `ctx.players` are in the order people stand in, left then right; `player.kit` has Player 1's or Player 2's name, number and colours.
- `ctx.hud`: `score`, `lives`, `time`, `note`, `say` for a big message, `pop` for a small one at a point, and `prompt` for what a player should do now, which stays up until you change it (pass `'go'` to turn it green).
- `ctx.audio`: `play('coin')` and other effects, and `music(SONGS.run)`. The sounds are made in code, so there are no files to add.
- `src/engine/stage.ts`: short helpers for shapes, materials, gradients and lights.
- `ctx.kids` and `ctx.pro`: the level, and never both at once. `tier(ctx, forKids, standard, forPro)` in `src/games/level.ts` picks a value for it. Pro should be a lot faster and take the help away: `hud.prompt` already shows nothing there, so don't rely on it for something people can't do without.
- `ctx.rand()`: use it in place of `Math.random()` so tests can repeat a round.

Everything in the scene is cleared when the round ends. If you add your own elements to the page, remove them in `dispose()`.

## Making it feel good

- **Judge generously.** The camera and the tracking add roughly a tenth of a second, which `late` measures. Accept a move that started a little early, and count a hand that is near enough.
- **Show what's next early.** Give people at least a second to react with their whole body.
- **Don't rely on feet.** Many laptops only see people from the hips up. Check `framing` before asking for legs, and set `needs: 'knees'` or `'full'` in the game's details to have the page before it ask people to step back. It never holds them up.
- **Test without the camera first.** The keyboard drives the same tracking code, so a game that works there reads the same signals from a person.
