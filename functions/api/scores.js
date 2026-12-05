const MAX_SCORES = 10;
const MAX_SUBMISSIONS_PER_WINDOW = 10;
const RATE_WINDOW_SECONDS = 60;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function getTopScores(kv) {
  const scores = [];
  let cursor;

  do {
    const page = await kv.list({ prefix: 'score:', limit: 1000, ...(cursor ? { cursor } : {}) });
    const entries = await Promise.all(page.keys.map(async ({ name }) => {
      try { return JSON.parse(await kv.get(name)); } catch (_) { return null; }
    }));
    scores.push(...entries.filter((entry) => entry
      && /^[A-Z0-9]{3,6}$/.test(entry.tag)
      && Number.isInteger(entry.score)
      && entry.score >= 0
      && entry.score <= 20000));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  scores.sort((a, b) => b.score - a.score || a.at - b.at);
  return scores.slice(0, MAX_SCORES).map(({ tag, score }) => ({ tag, score }));
}

async function rateLimitKey(ip) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `rate:${hash}`;
}

export async function onRequestGet({ env }) {
  try {
    return jsonResponse({ scores: await getTopScores(env.SCORES) });
  } catch (_) {
    return jsonResponse({ error: 'Leaderboard is unavailable.' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  let entry;
  try { entry = await request.json(); } catch (_) {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
  }

  if (!entry || typeof entry.tag !== 'string' || !/^[A-Z0-9]{3,6}$/.test(entry.tag)) {
    return jsonResponse({ error: 'Tag must be 3–6 uppercase letters or numbers.' }, 400);
  }
  if (!Number.isInteger(entry.score) || entry.score <= 0 || entry.score > 20000) {
    return jsonResponse({ error: 'Score must be an integer from 1 to 20000.' }, 400);
  }

  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const key = await rateLimitKey(ip);
    const count = Number(await env.SCORES.get(key) || 0);
    if (count >= MAX_SUBMISSIONS_PER_WINDOW) {
      return jsonResponse({ error: 'Too many submissions. Try again in a minute.' }, 429);
    }

    await env.SCORES.put(key, String(count + 1), { expirationTtl: RATE_WINDOW_SECONDS });
    const score = { tag: entry.tag, score: entry.score, at: Date.now() };
    await env.SCORES.put(`score:${Date.now().toString(36)}:${crypto.randomUUID()}`, JSON.stringify(score));
    return jsonResponse({ score: { tag: score.tag, score: score.score } }, 201);
  } catch (_) {
    return jsonResponse({ error: 'Score could not be saved.' }, 503);
  }
}