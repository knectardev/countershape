# Countershape

A call-and-response drawing game. Each turn is one shape plus one function (repeat, rotate, color or loop). The turn before yours sets the call. Play against Auto or another person. Twelve turns finish a drawing.

## Rules

- **One shape:** line, arc, wave, circle, triangle, square, hexagon or star.
- **One function:** the function used in the turn just before yours rests, so you cannot answer in kind.
- **The call:** an instruction taken from the last turn, such as "Cross the hexagon." You may ignore it. The record shows who answered.

## Who drew what

Every turn is its own git commit, with the player as the commit author.

- `games/<game>/turns/004.json` holds the turn. `git log games/<game>` shows its history.
- `games/<game>/drawing.svg` is the drawing so far. Each layer is labeled with its author.
- A player's browser signs each turn with a private key that it cannot export. The player ID is a fingerprint of the public key.
- Each turn includes the hash of the one before it, so an edited turn breaks the chain.
- Auto has no hidden state. Its move is computed from the previous hash, so anyone can replay it.

`npm run verify` replays every game and checks all of this. The build runs it first, so a tampered record never goes live. Names are self-chosen: an ID proves that the same browser drew the turns, not who the person is.

If you change `lib/auto.js`, `lib/geometry.js` or the rules, older games may stop verifying. Raise `VERSION` in `lib/rules.js` and keep the old logic for old games.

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
