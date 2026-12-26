# Countershape

A call-and-response drawing game in which the picture grows. You draw a line and it swells into a territory. The next player fills your territory, then grows one of their own. Play against Auto or another person. Twelve turns finish a drawing.

## Rules

Every territory is grown twice, by two different players.

- **Grow a line:** draw freehand, then pick how the line expands: swell, tendril, crag, fan, lattice or stair. A new line starts on the drawing and must reach open paper. A stair climbs over whatever is under it; the others grow around it.
- **Fill the last territory:** pick what expands inside it: contours, ribs, weave, cells, shatter, whorl or maze.
- **Color it by a rule:** neighbors never match, flip at every line, drift from the rim to the heart, or stay sparse. The first player picks the box of markers.
- **Resting:** the growth and the filling used in the turn just before yours rest, so you cannot answer in kind.
- **The call:** an instruction taken from the last turn, such as "Keep it short. Make a bud." You may ignore it. The record shows who answered.

Turn 1 only grows and turn 12 only fills, so twelve turns make eleven territories.

The four functions of the first edition live on in the fillings: ribs, weave and cells repeat, a whorl rotates, contours loop, and the color rule colors.

## Who drew what

Every turn is its own git commit, with the player as the commit author.

- `games/<game>/turns/004.json` holds the turn. `git log games/<game>` shows its history.
- `games/<game>/drawing.svg` is the drawing so far. Each piece is labeled with its turn and author.
- A player's browser signs each turn with a private key that it cannot export. The player ID is a fingerprint of the public key.
- Each turn includes the hash of the one before it, so an edited turn breaks the chain.
- Auto has no hidden state. Its move is computed from the previous hash, so anyone can replay it.

`npm run verify` replays every game and checks all of this. The build runs it first, so a tampered record never goes live. Names are self-chosen: an ID proves that the same browser drew the turns, not who the person is.

Shapes are computed from the saved line and the previous hash, not stored. If you change the rules or anything in `lib` that grows, fills or colors, older games may look different or stop verifying. Raise `VERSION` in `lib/rules.js` and keep the old logic for old games, as `lib/v1` does for the first edition. Those drawings stay viewable but take no new turns.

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
