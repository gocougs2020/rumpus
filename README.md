# Wobblebops

Motion games for the browser. A laptop's built-in camera, or any USB camera, watches how you move, and your body is the controller. One or two people can play every game side by side, and up to eight can take turns.

| Game | What you do |
|---|---|
| **Dash** | Run in place, jump, duck and sidestep down an endless path. Seven themes, plus your own |
| **Fruit Frenzy** | Slash flying fruit with your hands and leave the bombs alone |
| **Super Save** | Block shots with any part of you |
| **Touchdown** | Time a pass to your receiver's route (left, middle or right), juke and hurdle to the end zone, then kick the extra point. Or play Quarterback, Running Back or Kicker alone |
| **Strike Alley** | Step left or right to line up, then swing underarm. Where you stand is the aim, and a crooked arm sends the ball off line. A ball in the pocket, just beside the front pin, is what it takes for a strike |
| **Big Swing** | Baseball, with three outs to a side. Bat: swing as the ring closes. Early pulls the ball and late pushes it the other way, and your timing, the height and angle of your bat and the pitch decide how far it goes, up to 550 feet. The wall is 370 feet away down the lines and 400 in center. Run on the spot to beat the throw. Pitch: let go as the ring closes on the mitt. When the ball is hit you become the nearest fielder: get your glove to the ring to scoop up a grounder or catch a fly, step to pick a base, and throw the runner out. With two players you face each other and then swap. Play one to three innings, or only bat or pitch. **Derby** is a home run derby: 90 seconds to hit as many as you can over the wall, with gold balls worth double at the end. Or choose Catch: crouch behind the plate, move your glove hand to whichever of nine squares the ball is coming to, and throw out runners who try to steal second. **Big league** catching adds wild pitches, framing and marks for good hands |
| **Sky Rings** | Hold your arms out like wings and tilt them, or your whole body, to turn. Raise both arms to climb and lower both to dive, and lean or sway them to turn while they are up or down. The rings are spread over the whole sky |
| **Red Light, Green Light** | A 400 metre race: run in place on green, freeze on red. Every step you take is a step down the track |
| **Powder Run** | Ski down a winding mountain: lean well into the turns and between the gates, spring off the jumps and bend your knees to land |

Choose **More games** on the home screen for these:

| Game | What you do |
|---|---|
| **Squeeze** | Copy the shape cut in the wall before it reaches you |
| **Buckets** | Basketball, taking turns to attack and defend. Attack: catch the pass, dribble in with either hand, pass to a team-mate as their ring turns green for a give and go, or step one way and cut back the other to shake off the defender and drive to the basket. Jump with both hands up as the ring on the hoop turns green. Defend: stay in front, reach out to steal a pass, and jump to block the shot. Play the computer or each other. Or choose **Free throws**: ten shots each. Step or lean to aim, bend your knees, push both hands up as the ring closes, and keep them up |
| **Jump Rope Jam** | Jump the yellow rope as it sweeps your feet and stay low under the pink one. It goes from one to the other without stopping |
| **Beanstalk** | Reach up and pull down, one hand then the other, to climb past the clouds. Step aside when an acorn falls |
| **Paddle Rush** | Paddle a kayak down a river with one hand then the other. Lean to steer round the rocks and duck under the branches |
| **Monster Magic** | Copy the sign over each monster to cast its spell: hands up, arms out, punch, jump, duck, clap, or step left or right. A key at the side has the word for every sign |
| **Bullseye** | Archery: bring both hands together in front of you, pull one back, and aim with the front one. The arrow goes by itself when the ring closes. Shoot at a target at three distances, or choose Hunt and hit animals at different distances before the time runs out |
| **Tee Time** | Golf: stand half-turned with your front shoulder to the screen and both hands low, swing back until the gauge reaches the mark, then swing through. A longer backswing hits it further. Step to aim before you swing: you turn round the ball, so a step to the right sends it left, and a step to the left sends it right. Three holes or six |
| **Chain Reaction** | Disc golf: throw a backhand or a forehand down the fairway and into the chains. Step to aim before you throw, as in Tee Time: a step to the right sends it left. Three holes or six |
| **Match Point** | Tennis: step across to reach the ball and swing as the ring closes on it, forehand or backhand. Swing a little early or late to send it to one side. Play the computer, or each other. First to seven |
| **Beat Boxer** | Punch, duck and weave to the music |
| **Balloon Bop** | Keep the balloons off the floor with your hands and head |

### How many players

Choose **1 player**, **2 players** or **3+ players**, on the home screen or on a game's page. **3+ players** opens a page to set how many with − and +, or by saying “minus” and “plus”, and to add names if you like.

Two people can play every game at the same time, and each gets a score.

| On the screen | Games |
| --- | --- |
| **Split screen:** each player has half of it | Dash, Touchdown, Strike Alley, Big Swing, Red Light, Green Light, Buckets, Beanstalk, Paddle Rush, Bullseye, Tee Time, Chain Reaction, Match Point |
| **One view:** both players are in it together | Fruit Frenzy, Super Save, Beat Boxer, Balloon Bop, Sky Rings, Powder Run, Squeeze, Jump Rope Jam, Monster Magic |

In Match Point, in Buckets, and in Big Swing with **Full game** chosen, the two halves show the same court or ballpark from each end, as you play against each other. In Tee Time and Chain Reaction you play the same hole at the same time, and wait for each other before the next.

Every game has three levels. Choose one on the home screen, on any game's page or in Settings:

- **Kids** is gentler, with more time, wider timing and moves called out loud.
- **Standard** is the ordinary game.
- **Pro** is much faster and gives very little away. Super Save doesn't show where the ball will land, Big Swing hides the ring, the height of your bat and where to hold your glove, Touchdown has no light to throw by, and Monster Magic's signs have a picture and no word, though the key at the side still has them all. Expect it to get chaotic.

Best scores are kept separately for each level.

**Motion lab**, on the home screen, shows every move the camera can read and lights each one up as you do it. Start there if a move isn't registering. Two things there are worth doing once in each room:

- **My space:** stand in the middle, then step as far left and right as is comfortable. The edges of your space become the edges of the games you steer by stepping, such as Powder Run, Super Save and Balloon Bop, so a small room and a large one play the same. Do it again if you move the camera.
- **Screen delay:** clap, press the space bar or tap along with a ring on the screen. It works out how late your screen shows things, as it feels to you, and the games allow for it. If it finds a long delay on a television, turning on its Game Mode helps more. You can change the result with a slider, and it is saved on this computer.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run play
```

The first run downloads the body-tracking model (about 15 MB). Chrome or Edge on a laptop is the best choice.

Use `npm run dev` while changing code. Tracking is a little less smooth there because it shares a thread with the game.

## Set up the room

- Stand about 2 metres (6 to 7 feet) back, so the camera sees you from head to at least your hips. Seeing your feet makes jumping and Squeeze better.
- Put light in front of you, not behind. If the room is too dark, a light behind you is washing out the picture, or the camera has slowed down, a yellow tip says what to change. It never stops you playing.
- For two players, stand side by side with a little space between you. Each player is tracked separately, so a parent and a small child can play together. Player 1 is whoever is taller in the picture, wherever they stand, and a P1 or P2 tag sits over each head in the camera picture. Only Player 1 can point at buttons on the menus. Player 2 takes over if Player 1 walks off, or if someone clearly taller steps in and stays. Nobody changes in the middle of a round.
- **Three or more:** one person is in the picture at a time. Touchdown, Big Swing, Strike Alley, Bullseye, Tee Time and Chain Reaction swap between everyone as they go. In every other game each person plays a whole round, and the scores are compared at the end. When it calls you, step in, type or say your name if you like (“I'm Sam”), and raise both hands. It measures you and counts you in. Everyone else should keep out of the picture.
- **Pausing and finishing:** both have buttons to play again with the same settings, to go to that game's menu to change the players, level or mode, and to go to all the games.
- **Which way to stand:** one camera sees an arm swing best from an angle, so games with a throw, a swing or a bow tell you how to stand, on their page and as you start. Two people playing Bullseye side by side should both face the screen instead.
- **Bullseye:** a bent bow is hard to hold steady. The further you draw it and the longer you hold it, the more a move of your front wrist shifts the aim: by up to a tenth more in Kids, a third more in Standard and well over half more in Pro, and half of that in Hunt. A hand that keeps still stays on target.
- **Tee Time:** swing on through the ball. A full or half swing that stops at the ball is taken for a change of mind. A putt goes as soon as it gets there.
- **Passing and pitching:** bring your hand up by your shoulder or higher first, or it isn't a throw. For a field goal, kick with your leg. An arm swung instead only counts when the camera can't see your legs, though a hop always does.
- Every game works with one camera. Six are marked **2 cameras help**, and [use a second one](#add-a-second-camera) for the part of a throw or a swing that goes towards the screen. With one camera, stand half-turned for Tee Time: fully side-on, a long backswing can read as a shorter one.
- Swinging, throwing and kicking games need more room with two: stand an arm's length further apart than usual, with nobody behind you.
- As soon as the camera is on, the home screen offers voice commands. Choose **Voice on** there, or later in Settings. With them on, say the words on any button to press it: “Motion lab”, “Settings”, “Dash”, “two players”, “kids”, “pro”. This works in every pop-up too, such as adding a second camera, Settings and Motion ID. If two buttons could be meant, it asks which. “Go back” goes back a screen, “game menu” goes to the game's own page and “home” goes to the home screen. In Settings, say a setting’s name to switch it, or “music down” and “sensitivity up” for the sliders. During a round it only listens for “pause” and “re-centre”.
- The page asks the browser to keep the screen on while it is showing, so a laptop plugged into a television doesn’t go to sleep when nobody touches it.
- For a small child, tilt the camera down so it sees their feet. Seeing their feet is the surest way to tell standing from ducking.
- Once you have used the camera, it comes on by itself every time you open the page, and so do voice commands if you turned them on. That needs the browser to remember your answer: choose **Allow while visiting the site** in Chrome or Edge, or tick **Remember this decision** in Firefox. In Safari, open **Settings for this Website** and set the camera and microphone to **Allow**. Browsers keep the answer for each web address, and private windows forget it. Turning the camera off with its button keeps it off next time.
- To use an external camera, plug it in, turn the camera on, and choose it in **Settings**.
- When the menus are up, raise a hand to point and hold it still to choose. No need to walk back to the laptop.
- If someone walks out of view, the game pauses, then carries on when they return.

## Add a second camera

One camera loses an arm when you turn side-on, as a pitcher or a batter does. A phone standing off to one side sees it, and Wobblebops joins the two views into one body in three dimensions. Nothing needs installing on the phone.

Only six games use it, each for what one camera can't see:

| Game | What the second camera is for |
| --- | --- |
| **Touchdown**, **Big Swing**, **Strike Alley** | The whole throw or swing |
| **Bullseye** | How far apart your wrists are, which is how far the bow is drawn. You aim with the front wrist, in the main camera |
| **Tee Time** | How far back the club goes |
| **Match Point** | When the racket comes forward, and not being fooled by it going back. Forehand, backhand and stepping are read by the main camera |

Every other game plays from the main camera alone, just as it does without a second one, so a slow or badly placed phone can't disturb it. A webcam on the same computer rests during those games. The menus and Motion lab use both.

1. Choose **Add camera** at the top of the home screen or in Motion lab, or say “add a second camera” with voice commands on. Resting the mouse or your hand on the button shows where to stand it.
2. Scan the code with the phone and tap **Start camera**. The phone and the computer must be on the same Wi-Fi.
3. The phone shows a code of its own. Hold it up to the computer's camera until the page changes.
4. Stand where both cameras see you from head to feet and move about, waving your arms, for about ten seconds. It works out where the phone is by itself.

Stand the phone 2 to 3 metres (7 to 10 feet) from where you play, at waist to chest height, pointing straight at you. If you throw or bat right-handed, put it on your right, so your chest faces it when you turn.

With two players, stand it halfway to the screen (45 degrees) and 3 to 4 metres (10 to 13 feet) away, pointing between you, whichever game it is. From there neither of you hides the other. Turn a phone sideways if you don't both fit.

With one player, or when you take turns, stand it **straight out to the side** (90 degrees). It sees your arm best from there, so it judges speed and aim best.

### Working out where it is

By watching the same body from both sides, Wobblebops measures the second camera's angle, distance, height and tilt, the main camera's height and tilt, how wide each lens sees, where the floor is and how far away you stand. **Second camera** shows what it found and how good the measurement is. If you knock or move a camera, it notices within a couple of seconds and measures again.

Distances are in proportion to your body. With your height in your [Motion ID](#motion-id) they are in centimetres.

If it can't get a good measurement, or you'd rather set it, turn off **Find where it is by itself** and choose the side and angle.

In 12 made-up rooms, with cameras placed roughly the way people do it, 108 throws were read both ways:

| | Usual error in aim, sideways | Usual error in aim, up and down |
| --- | --- | --- |
| Told only the side, and 45 or 90 degrees | 5.3 degrees | 16.9 degrees |
| Measured by itself | 2.3 degrees | 4.4 degrees |

The measured setup reads throwing speed about 9% low, compared with 3% before.

### When a hand or foot is hidden

The second camera also keeps a whole skeleton going. It knows how long your bones are, which ways elbows and knees bend, how suddenly a limb can change speed, that a hand can't pass through your chest, and that a standing foot stays on the floor. It works out the last few moments together, so when a joint disappears it carries on from where it was going, for up to 0.3 seconds.

| Average error in the first 0.3 seconds, in torso lengths | Cameras' guesses | Skeleton |
| --- | --- | --- |
| Hand that neither camera sees | 0.51 | 0.24 |
| Foot that neither camera sees | 0.67 | 0.22 |
| Foot that one camera sees | 0.31 to 0.42 | 0.12 to 0.13 |

These are from a made-up person too. With one camera left on a hand, the skeleton is no better than that camera, so it leaves it alone. A guess never starts a throw or a raised hand, but a throw that loses sight of the hand for 0.2 seconds is now usually read (24 of 36, and none before). Now and then a hand that keeps vanishing makes a false swing.

The tables below were made with the angle set by hand.

| Second camera | Forward strokes read | Backward ones counted | Usual error in aim | Speed read, as a share of the true speed |
| --- | --- | --- | --- | --- |
| Straight out to the side (90 degrees) | 60 of 60 | 0 of 36 | 2.8 degrees | 91% |
| Halfway to the screen (45 degrees) | 60 of 60 | 0 of 36 | 3.4 degrees | 85% |

Those are for a made-up person throwing, bowling and batting, not a real one.

The real tracker was run on film of two computer-made people pitching, passing, batting and bowling, 20 clips in all, each replayed ten ways with small camera noise and delay:

| | Strokes read correctly | Side-on pitches read | False swings a minute | Usual error in the hand's position |
| --- | --- | --- | --- | --- |
| Main camera only | 58% | 73% | 12 | 1.22 torso lengths |
| Second camera at 45 degrees | 84% | 87% | 15 | 0.36 |
| Second camera at 90 degrees | 92% | 100% | 13 | 0.29 |

These compare the positions. The same clips were used to find and fix faults, and real people and rooms will differ.

- An iPhone that a Mac offers as a camera, or a second USB camera, works too. Pick it in the same window. The computer then does the tracking for both, so a phone that scans the code is easier on it.
- It helps two players as well, in the same six games. It works out which of you is which from how you move, which order you stand in and, once it knows where the cameras are, whether both cameras' lines of sight to a body cross. When it isn't sure, or one of you hides the other, that player is followed by the main camera alone until it is. In made-up rooms with two people an arm's length apart, it never took one for the other, and put their wrists within about 5 cm (2 inches). Real people haven't been measured yet.
- With **Show my camera in the corner while playing** on, both views are shown side by side.
- It tells an arm going back from one coming forward, which one camera can't do well. Only a forward swing counts as a throw, a pitch, a bowl or a swing of the bat. Winding up, reaching back and bringing the bat round again don't.
- How fast the arm comes forward sets the speed of a pass in **Touchdown**, a pitch or a hit in **Big Swing** and the ball in **Strike Alley**. A hard pass gets there sooner, which makes up for throwing a little late.
- The height of your hands on your body is the height of the bat. Hands by your head or chest swing high, and hands by your waist swing low. A bar across the strike zone shows where the bat would go.
- In **Touchdown**, **Big Swing** and **Strike Alley**, if you turn side-on or the main camera loses you, the second one carries on following you for up to 20 seconds, so the game doesn't stop.
- In **Touchdown** and **Big Swing** it measures the arm's real direction and height as the ball leaves. A pitch crosses the plate where the arm sent it. A bat passes the top, middle or bottom of the strike zone as your hands did. Motion lab shows the measurements for each throw, and how sure the cameras were.
- A pass in **Touchdown** comes down exactly where the arm sent it, 10 degrees for each half of a third, so you can lead a receiver, throw behind them or drop it over their back shoulder. Throwing higher than you usually do makes a lob that hangs and carries, and throwing down makes it die short. Stop your arm short for a pump fake. A kick hooks, slices or is pushed the way your foot went through the ball.
- In **Big Swing** the bat has a sweet spot, a handle and an end. Reaching further, or stepping towards the plate, gets the sweet spot to an outside pitch. Both hands are followed as one grip, so the swing carries on when one hides the other.
- The second camera's pictures usually arrive a little later than the main one's. What you see on screen doesn't wait for them, but the score for a stroke does, by up to 0.08 seconds, and is worked out from what both cameras saw. The less sure the cameras are, the more a game forgives. With pictures more than about a tenth of a second behind, aim gets noticeably worse.

A made-up person throwing in known directions, facing the screen, side-on and turning into it, checks those measurements in `tests/throwing.test.ts`. The direction to the side is within 4 degrees on average and the height within 7. `tests/late-camera.test.ts` checks the same with the second camera up to 0.067 seconds behind. A real person and camera will add to that.
- If the phone won't connect, check that neither device is on a guest network or a VPN, and allow local network access if the browser or the Mac asks.
- When Wobblebops runs on `localhost`, the code opens the phone page on the public site (`PUBLIC` in `src/link/phone-link.ts`), because phones only lend their camera to a secure address. Change it if you host your own copy.

## Motion ID

Choose **Motion ID** in **Motion lab** to teach Wobblebops who plays here. Type a name and, if you like, an age, a height and a throwing hand, or choose **Fill this in by voice** and say them: “Sam”, “eight”, “four foot two”, “left”. Then follow the scan. The throwing hand decides which arm Touchdown listens to and which hand wears the glove in Big Swing.

- **Basic** takes about ten seconds. Stand tall, then hold your arms out wide. It measures how wide your shoulders and hips are and how long your arms and legs are, for your size. After that the games greet you by name when you walk up, use your real arm and leg lengths, and know which hand you throw with.
- **Enhanced** adds three jumps, ducks, side steps and throws, so those count at the size you make them. That helps small children most.
- An age of 7 or under reads that player's moves as the Kids level does. An older age stops the game from ever taking them for a [small child](#small-children).
- It keeps learning a little each time you play, so it follows a child as they grow.

It goes by proportions, not faces, so it can't tell everyone apart. When two people are alike it asks which one you are, and you can always say with **This is me** or **I'm not…**. In 16 made-up families of two adults and a child it never used the wrong name, but it asked about a quarter of the time, and now and then took a guest for one of the family. It's a convenience, not a lock.

Everything is saved in this browser only. **Details** has a button to delete a player. Clearing the browser's site data deletes them all.

## Small children

A child of about five or younger moves in their own way: they bounce the string of a bow before they hold it, swing a club without following through, and wrap their arm round themselves after a roll. So the Kids level reads those moves more kindly.

The camera spots a small child on any level too. How big someone looks depends on how near they stand, so it goes by proportions instead: a young child has a bigger head and shorter legs for their body. It needs to see all of them, feet included, facing the screen for a second or two. It changes how that player's moves are read and nothing else: the targets, the bumpers and the scores still go by the level. A parent beside them is read as an adult, and an age in their [Motion ID](#motion-id) settles it either way.

These rules were tuned on recordings of one adult and one small child, so they are a start. The [training studio](#training-studio) can record more.

## Keyboard

Every game can be played without a camera, which is also the quickest way to test one. The controls appear before each game.

## Make it yours

- **Themes:** open Dash and choose **Make your own theme** to set the colours, scenery, obstacles and an emoji to collect. Themes are saved in that browser. Built-in ones are in `src/games/runner/themes.ts`.
- **New games:** follow [docs/making-a-game.md](docs/making-a-game.md). A game is one file.
- **Sensitivity:** use Settings, where **Sensitivity for each move** has a slider each for jumping, ducking, stepping, throwing and running. The thresholds for every move are in `src/motion/tracker.ts`.

## Training studio

The games read some moves by rules that were tuned on made-up people. The training studio records real ones, so the rules can be tuned on those instead.

1. In **Settings**, turn on **Developer mode**, then press **Open training studio**.
2. Turn on the camera, and add a second one if you can, straight out to one side. Both are recorded, so each take can be played back with one camera and with two, and the side view shows what one camera got wrong. Step about and wave until it says where the second camera is.
3. Fill in the throwing hand, the height, and a few words about who and where. For someone under 5 ft it gives a shorter list, with more time for each move, which takes about 8 minutes. Show them the move and then step out of the picture. Then press **Record all** for Bullseye, Strike Alley, Tee Time, or the passing, kicking, pitching or batting in Touchdown and Big Swing, and **Record** for the everyday moves that no game should count and for the drills that need two people. It says and shows what to do and when, a drill of about a minute at a time. Raise both hands to start each one.
4. After each drill it says how many of the shots the game read. A bad score is worth keeping: it is what needs fixing. Record it again only if you did something other than what it asked.
5. Press **Download file**.

Put the file in `recordings/`, which git ignores, and run `npm run replay`. It plays every take through the games' own code as it is now and says what was read, missed, counted twice or counted when it shouldn't have been, with one camera and with two. Change a rule, run it again, and see whether it got better. Nothing learns by itself: what is learned becomes a change to the code, and goes out with the next deploy.

Moves are measured against the player's own trunk, so most of what is learned from one person holds for another. Each adult's take is also resized, to a 3 ft child with a child's proportions and to a 6 ft 2 adult, and played back with one camera. That is a warning light and not something to tune by: a change that makes a resized score worse is probably wrong for someone, but a good one doesn't prove that children are read well, since it is still an adult moving. Only recordings of children show that, so record one if you can. The two kinds are never added together.

Passes, kicks, pitches and swings of the bat only count from the moment the studio says to go, since those games only listen once a play or a pitch has begun. The everyday moves are the exception: they are played to passing, kicking and pitching the whole time, so a few false ones there matter less than they look.

The file holds 33 body points for each reading, when it was made, a rough height, what was asked for, the camera's speed and the notes you typed. It has no pictures or sound. It is still a record of how someone moves, and this repository is public, so don't commit one.

The drills are in `src/dev/drills.ts`, and the sizes in `src/dev/sizes.ts`.

## Put it on Vercel

Import the repository and deploy. `vercel.json` has the settings: it runs lint, type checks and tests before each build, allows the camera and the microphone, and stops pages from loading anything from other sites. No environment variables, database or paid services are needed. The camera only works over `https`, which Vercel provides, or on `localhost`.

## Privacy

Video is read in memory on the device, turned into 33 body points, and thrown away. Nothing is recorded or uploaded. The one exception is the [training studio](#training-studio), which a developer has to turn on: it keeps the body points of the moves you ask it to record in this browser, never the video, until you download or delete them. A phone used as a second camera does the same with its own video and sends the points straight to the computer over your Wi-Fi. While the computer is showing the phone's view it also sends small pictures the same way, which are drawn and thrown away. No server is involved. The tracking library, Google's MediaPipe, tries to send usage statistics to Google. Wobblebops blocks that in `src/motion/pose-core.ts`. Settings, best scores and themes are saved in the browser. So are Motion IDs: the name, age, height and throwing hand you type, body proportions, and the size of a few moves. They are numbers, not pictures, and are never sent anywhere. Players can read a short version of this in **Settings**, under **Privacy**: keep the two in step.

Voice commands are the one exception, and they are off until you turn them on. They use the speech recognition built into the browser, and Chrome and Edge send what the microphone hears to their own speech service to turn it into words. Wobblebops only ever sees the words. That goes for a name or an age too, if you fill in a Motion ID by voice, so type it if you would rather it stayed on this device. The instructions spoken in Kids mode use the browser's built-in voice and send nothing anywhere.

## How it works

```
camera → a worker for each player (MediaPipe) → 33 body points → MotionTracker → moves and a pose → game
```

Other people in the picture are kept out by `Follow`, which checks each reading against where the player was, paints bystanders out of what the tracker sees, and prefers whoever is nearest the middle and the camera.

`Roster` compares each player's proportions, from `Meter`, with the Motion IDs saved in the browser, and hands the tracker whatever is known about them.

With a second camera, `SideViews` shares its picture out. `Pairing` tells which of two people in it is which player. `Calibrator` works out where both cameras are. `TwoViews`, one for each player, joins its points with the main camera's before they reach the tracker, and works out again any moment the second camera was late for. `Limb` follows each arm and leg through what the cameras miss. `DeepSwingReader` reads swings from the result, and `BatTracker` makes one grip of two hands.

- `src/motion/`: camera, tracking and move detection. Standing still for a second sets each player's own baseline.
- `src/engine/`: 3D scene, the toy player, particles, and sound made in code.
- `src/games/`: one file or folder for each game.
- `src/link/`: the connection to a phone. Each side shows a QR code in place of a server passing messages.
- `src/phone.ts`: the page the phone opens.
- `src/ui/`: menus, the hand pointer, and scores.
- `tests/`: a pretend player performs each move, in front of one camera or two, and the tracker has to recognise it.

`npm run check` runs lint, type checks and tests.
