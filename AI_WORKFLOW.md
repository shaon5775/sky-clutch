# AI-Powered Workflow Story: building Sky Clutch with JetBrains Junie

Sky Clutch is a 60-second, one-button booth game for esports events (Cloud9 × JetBrains Hackathon 2026, Category 3).
This page explains how an AI coding agent, **JetBrains Junie**, did most of the build. It also covers what worked, what broke, and what I would do again.

- Play: https://sky-clutch.pages.dev
- Demo video: https://youtu.be/ZXo_j4SF_nw

## The setup: no laptop power needed

My laptop is old and slow, so the whole build ran online:

- **GitHub Codespace** (free tier, 2 cores) as the computer.
- **Junie CLI** installed in the Codespace (`curl -fsSL https://junie.jetbrains.com/install.sh | bash`), using the **Junie Lite** model.
- **Cloudflare Pages + Workers KV** (free tier) for hosting. Every push to `main` deploys live, and every branch gets its own preview URL.

## Step 1: write the rules before writing any code

Before giving Junie any task, I wrote [`.junie/AGENTS.md`](.junie/AGENTS.md). These are short rules Junie reads on every task:

- vanilla HTML/CSS/JS, no framework, no build step
- must stay playable offline, with a local fallback
- phones, big screens and a single arcade button
- small files and few dependencies
- accessible contrast and focus
- validate all input and never insert untrusted HTML

This file mattered more than any single prompt. Every change Junie made stayed inside these limits, so I never had to undo a framework, a build tool or an unsafe `innerHTML`.

## Step 2: one clear task at a time

| Task | What I asked | What Junie delivered | Time |
|---|---|---|---|
| 1. Leaderboard | A global top 10 that never blocks the booth | `functions/api/scores.js` (GET top 10; POST with tag A–Z/0–9 3–6 chars, score limits, 10 saves/min/IP), KV binding in `wrangler.toml`, global board in the game with a localStorage fallback, README, Node tests | ~6 min |
| 2. Event polish | Make it booth-ready and exciting | Attract mode (20 s idle → bot demo + rotating top 10), 3-2-1-GO countdown, WebAudio blips + mute (M), particles, floating scores, combo glow, shake, `prefers-reduced-motion` support, end-screen global rank + NEW BEST, focus/aria-live, `game-logic.js` + tests | ~6 min |
| 3. Bug fix | "A 0-point round shows global rank #2" | `rankForScore` returns no rank for 0, the end screen hides it, and the API rejects score 0 (400). Test added | minutes |

Each task was a short paragraph: the goal, the limits, and "run the tests, do not commit". Then I reviewed the diff myself.

## Step 3: review on a preview link, then go live

Junie's work went to a branch (`polish`), and Cloudflare built `polish.sky-clutch.pages.dev`. I played it there and checked the attract mode, countdown, a full round, the end screen and the console. Only then was the branch merged to `main`, which deploys live.

Playing on that preview link is how the zero-score bug was found. The written rules plus a real preview caught what a quick code read would have missed.

## Problems hit and how they were solved

- **Model blocked on my licence.** The default model said "Your license has been blocked". Switching with `/model` to **Junie Lite** fixed it, and Lite handled all three tasks.
- **Login from a cloud machine.** The normal sign-in redirects to `localhost`, which a Codespace can't receive. Pressing **m** on Junie's login screen gives a manual-code link instead, and that worked.
- **Eventual consistency.** Workers KV takes ~12 s to show a new score everywhere. The end screen computes your rank from the board already loaded, so the player never waits.

## Other AI tools used

To be fully open:

- **Claude** (Anthropic) wrote the very first quick prototype of the core loop before I had JetBrains access. Later it helped plan the Junie tasks, review diffs, test the preview links and edit the demo video.
- **Gemini text-to-speech** voiced the narration in the demo video.

All feature work after the prototype (the leaderboard, polish, tests and bug fix) was done by Junie.

## What I would tell another team

1. **Write `AGENTS.md` first.** Five or six hard rules beat a long prompt every time.
2. **Keep tasks small and testable.** Ask for tests in the same task.
3. **Never merge without playing the preview.** Agents are fast, but a human playing the game finds the bugs.
4. **A cloud Codespace + Junie CLI is enough.** No powerful laptop or paid hosting is needed.
