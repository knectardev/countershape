# Countershape

A drawing game in which the picture grows, for two or more or just you. You draw a line, give it a pattern, a texture and a color, and it swells into a territory. Or you tap an empty space and fill all of it. The next player answers with a territory that joins yours or stands apart as an island. Play with Auto, with up to four people on one screen, or with another person by link. Twelve turns finish a drawing, unless you agree on other house rules.

## Rules

A turn is one whole territory, and every choice in it changes the line you just drew. Or it is a smear, the one move that changes what others drew.

- **Draw a line and pick its pattern:** draw freehand, then pick how the line expands: swell, tendril, crag, fan, lattice or stair. It can start anywhere.
- **Or fill an empty space:** switch from Line to Fill and tap the page. The whole empty space around that spot, up to the shapes and the edges of the page, becomes your territory, with the texture and color rule you pick. It touches its neighbors without a gap. Spaces too small to aim at are left alone. Auto only draws lines.
- **Under or over:** you pick which. **Under** never covers the drawing: the shape grows beneath and around what is there. **Over** lies on top and covers what it crosses. Every turn starts on Under. While you draw, the wide band shows where the shape will lie, and tapping the other one moves the same line.
- **Join or stay apart:** under the drawing, a line that touches a shape anywhere on its way joins it, and the shapes it joins are outlined until you play. One that touches nothing is an island, with a narrow open channel around it. A line from one island to another joins the two.
- **Or smear what is there:** pick Smear and drag a finger across the drawing. Whatever is under it is pulled along, most in the middle and not at all at the rim. It moves the outlines of the shapes, and their textures stay where they are: what an outline takes in is filled in the same texture. The options can let it stretch the textures too. A smear adds no shape, so it has no pattern, texture or color, only a width. Auto never smears.
- **Pick its texture:** pick what expands inside it: contours, ribs, weave, cells, shatter, whorl or maze, or one of ten from a paper sketchbook: bones, tangle, mosaic, zebra, thorns, confetti, quilt, warp, geodes or canyon. The textures scroll. Auto uses the sketchbook ones once a player has used one in that drawing. Or draw a fill texture by hand, or have the machine invent one (both below).
- **Color it by a rule:** neighbors never match, flip at every line, drift from the rim to the heart, or stay sparse. The first player picks the box of markers, and a background from the same colors, the outline color or plain paper. A new drawing starts on the outline color, which is black in every box but Meadow, where it is navy. The background applies to the whole drawing. Shapes keep the plain paper color inside.
- **Repeating:** you can use any pattern and fill, including the ones from the turn just before yours. Auto never repeats those, to keep its answers varied.
- **The call:** an instruction taken from the last turn, such as "Keep it short. Make a bud." You may ignore it. The record shows who answered.
- **A crowded page:** no line is turned away. A line with too little room under the drawing goes over it, and the page says so. When no blank patch is left that is large enough to aim at, only Over is left. So there is always a move.

Unless the house rules say otherwise, twelve turns make twelve territories. "Finish drawing" ends it sooner. Either player who has drawn can use it, also while waiting for the other. That is a signed record of its own, and nothing can be added after it.

## House rules

The first turn fixes the rules of a drawing, and they are signed with it.

- **How you play:** back-and-forth, or open play, in which anyone draws whenever they like. Auto always plays back-and-forth.
- **Prompts:** on or off. Off means there are no calls.
- **Pen strokes a turn:** one, up to three, or no limit. Every stroke grows its own shape, all in one pattern, texture and color. Filling an empty space counts as a stroke, and lines and fills can be mixed in a turn. A smear counts as a stroke too, but a turn either draws or smears. No limit stops at 12 strokes a turn, and any drawing at 48 shapes.
- **Page:** tall or square. A tall page takes the shape of the phone it is started on, up to 2.2 times as high as it is wide, and 9:16 on a wide screen. Other screens show all of it. Phones start with tall, wide screens with square.
- **Ending:** after 6, 12 or 20 turns, or when everyone who has drawn agrees. Drawing on takes a request to finish back.

A drawing on one screen stays in that browser. The server refuses it, so it is never published.

**Just me** is a drawing on one screen for one person, without turns or a Play button. The last stroke stays open to change until the next one begins, Undo goes back as far as the first, and everything is saved in that browser a moment after it is drawn. Every stroke is still a signed turn on the record, so replay, motion and video work as they do elsewhere. It can hold 96 shapes instead of 48.

## The front page

The front page is the first move. A real drawing grows on a black screen until you draw a line of your own. The line swells in place, and only then the page asks who is drawing: just you, Auto, someone here, or someone far away. The line goes along into the game, where its pattern, texture and color can still change before you press Play. "Start blank" skips it.

The thin lines are contours: they show the distance to the nearest shape or letter, measured again whenever something grows (`web/contours.js`). Collection holds every drawing. "Continue" leads back to the last drawing you were in.

## The play screen

While you play, the whole screen is the page. The turn, undo and clear float on it as small round buttons, and Play appears once there is a line or a fill. The prompt and the hints fade after a few seconds, and everything fades while you draw. Tap the turn to see the prompt again.

The switch at the bottom picks what your finger does: **Under** and **Over** draw a line, **Fill** fills the empty space you tap. **Smear** drags what is already drawn, and shows it at once under your finger. What you drew before you picked Smear waits until you leave it. **Loop** draws a line that stays a line, and only what it closes in takes the texture you picked. A loop inside a loop stays empty, and one inside that is filled again. It lies on top, a small gap at the end closes by itself, and the slider sets how thick it is (`lib/pen.js`). On an empty page there is just **Line**, **Loop** and **Fill**. Fill is greyed out when no empty space is left. With a mouse, the space under the pointer lights up first.

The round button next to it opens the options: a drawer with a tab each for pattern, texture, color and more, or a card at the side on a wide screen. Tap the arrow or swipe the tabs down to close it. You can keep drawing while it is open. The controls are black on any page. "More" holds finishing, replay, motion, saving and who drew what.

The four functions of the first edition live on in the fillings: ribs, weave and cells repeat, a whorl rotates, contours loop, and the color rule colors.

## Textures drawn by hand

"Draw your own texture" opens a small square to draw in, by finger, pen, mouse or arrow keys. A line stays a line, a loop that closes becomes a shape that takes color, and a tap makes a dot. The pen (fine, medium or bold) sets the thickness of lines and outlines, and the size of dots. The sketch is a seed, not a tile: it is planted at the heart of the territory and spreads from there, bent, turned and resized each time. The space left over ripples inward from every stroke and from the rim until the ripples meet. A preview shows it as a fill.

- **Sharing:** playing a turn with your texture adds it to the fills of that drawing, for both players. It is named after the turn that drew it. Until then it waits in your browser.
- **Copies:** an exact copy of a texture already in the drawing is refused. Pick it from the fills instead.
- **Auto** never draws a texture, but it often borrows the players' ones.
- **Shuffle** changes how the sketch spreads: a colony (one large, then smaller wherever there is room), sprouts (its loose ends grow smaller sketches), a sunflower, or an echo (few and large, the rest ripples). "Finer" changes the scale, and the color rule colors shapes, dots and ripples.

The strokes are saved in the turn that first uses them, so they are signed and replayed with it. `lib/texture.js` holds the limits and `lib/seedling.js` grows them.

## Textures the machine invents

The "Machine" tile shows a texture that nobody drew and no list holds. Tap it to use it, and tap again for another. It is played, shared, reused and borrowed by Auto just like one drawn by hand.

Each is a number from 0 to 999,999, and only the number is saved in the turn. The number picks one of six ways of building (crossing waves, knots, a loom where each row decides the next, sums on graph paper, a sheet folded again and again, broken orbits) and everything about it: how it bends, whether it runs in rings or mirrors, and what is drawn inside each piece. "Shuffle" lays the same texture out another way. `lib/machine.js` holds the recipes; changing one changes the drawings that used it.

## Who drew what

Every turn is its own git commit, with the player as the commit author.

- `games/<game>/turns/004.json` holds the turn. `git log games/<game>` shows its history.
- `games/<game>/drawing.svg` is the drawing so far. Each piece is labeled with its turn and author.
- A player's browser signs each turn with a private key that it cannot export. The player ID is a fingerprint of the public key.
- Each turn includes the hash of the one before it, so an edited turn breaks the chain.
- Auto has no hidden state. Its move is computed from the previous hash, so anyone can replay it.

Any drawing can be set in motion. Its turns flow around each other as very thick fluids, each keeping its area, then rewind exactly. `lib/flow.js` holds the physics and `lib/scene.js` reads the shapes from the turns. Nothing about the motion is saved.

The hand button puts the motion under your fingers. They carry the shapes along, and several can pull at once. While "Shapes remember" is on, the drawing flows back when you let go. Off, it stays where you leave it until you rewind. The arrow keys work too.

"Creatures" lets the shapes go. Each one crawls about on its own, bends where it bumps into another or into the frame, and keeps its size closely but not exactly. `lib/crowd.js` holds the physics and `lib/portrait.js` draws a picture of each shape. A background that a player filled in stays still unless you untick "Background stays still". With "Only outlines bend", a texture travels and turns with its shape but is never stretched.

"Save video" makes an MP4 that Instagram takes: H.264, 30 frames a second, 1080 by 1920 for a Reel or 1080 by 1350 for a post. It shows how the drawing grew, its shapes in motion, or both, in about 30 seconds at most, and has no sound. The browser makes it on the device (WebCodecs), so nothing is uploaded. `web/film.js` draws the frames, `lib/mp4.js` writes the file and `web/video.js` is the window.

`npm run verify` replays every game and checks all of this. The build runs it first, so a tampered record never goes live. Names are self-chosen: an ID proves that the same browser drew the turns, not who the person is.

Shapes are computed from the saved line and the previous hash, not stored. A smear is saved as the way the finger went, and `lib/smear.js` moves the shapes along it. One marked `edge` moves only the outlines; smears from before that choice have no mark and still stretch the textures. If you change the rules or anything in `lib` that grows, fills or colors, older games may look different or stop verifying. Raise `VERSION` in `lib/rules.js` and keep the old logic for old games, as `lib/v1` does for the first edition. In edition 2 a turn filled the previous player's territory; the few places that differ check the turn's `v`. Edition 4 added drawn textures. A line marked `over` starts a new layer; turns from before that rule have no mark and still squeeze into what was left, so older drawings keep their look. Edition 5 lets a line start anywhere and marks an island `apart`; its first turn also holds the `background`. Edition 7 signs the height of the `page` with the first turn; every page before it is square. A stroke marked `void` holds a single point and fills the empty space around it (`lib/voids.js`); it came later, but no older turn has the mark, so the edition stayed the same. Edition 8 lets the player choose: a line goes under the whole drawing unless it is marked `over`, in every pattern, and each line over it gets a layer of its own. In editions 5 to 7 the rules chose, a stair always climbed over, and later lines grew around the newest layer only; those drawings go on that way. An edition 4 drawing goes on under its own rules, connected and on plain paper. An edition 3 drawing can still be continued, without them; drawings from editions 1 and 2 stay viewable but take no new turns.

## How a turn is published

1. The browser signs the turn and sends it to `api/turn`.
2. The function checks it, computes Auto's answer if needed, and pushes one commit per turn to `main`.
3. Vercel rebuilds the site from that push.

If two people draw at once, git accepts the first push and the other player sees the newer drawing. When you play Auto, your turn and its answer are two commits in one push, so they share one deployment. When turns arrive faster than Vercel can build, it may cancel a build and go straight to a newer one. That build holds every turn so far, and the commits are never skipped.

## Run it

```sh
npm install
npm run dev    # http://127.0.0.1:4173, saves to .local/ and publishes nothing
npm test
```

The hosted app needs two settings:

| Setting | Value |
| --- | --- |
| `GAME_REPO` | `owner/name` |
| `GAME_DEPLOY_KEY` | A write-enabled deploy key for that repo only, base64 encoded |

`DAILY_TURNS` is optional (default 90). Vercel's free plan allows 100 deployments a day, so the game stops accepting turns before that.
