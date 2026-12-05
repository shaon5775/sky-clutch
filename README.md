# Sky Clutch

Sky Clutch is a 60-second, one-tap timing game made for the Cloud9 esports event booth. Tap each orb when its closing ring reaches it, build a combo, and compete for a place on the global top ten.

## How to play

- Press **Tap to Play**, then tap or click an orb when its ring closes.
- At an arcade booth, press **Space** or **Enter** to hit the oldest orb.
- Perfect hits are worth 100 points and grow your combo; good hits are worth 50. Missing breaks the combo.
- After the round, enter a 3–6 character A–Z/0–9 tag and save your score.

## Run locally

The game is plain HTML, CSS, and JavaScript with no build step. To test the Pages Function and local KV binding as well as the game, use Wrangler:

```sh
npx wrangler pages dev .
```

Open the local URL printed by Wrangler. The online leaderboard uses the `SCORES` KV binding; if the API is unavailable, the game displays the browser's saved local top ten instead. You can also open `index.html` directly to play offline, without the shared leaderboard.

## Deploy to Cloudflare Pages

1. Create a KV namespace in Cloudflare and copy its namespace ID.
2. Replace `replace-with-your-kv-namespace-id` in `wrangler.toml` with that ID.
3. Deploy the project root with `npx wrangler pages deploy .` (or connect the repository to a Pages project and set the output directory to `.`).
4. Ensure the deployed Pages project uses the `SCORES` KV binding from `wrangler.toml`.

## License

MIT. See [LICENSE](LICENSE).

Built with JetBrains Junie.
