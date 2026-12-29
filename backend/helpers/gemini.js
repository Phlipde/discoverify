// "Why does this song fit me?" explanations from Gemini. Opt-in: only runs
// when the user presses the button, and sends just song titles, artist names
// and a short taste summary (liked / disliked songs, blocked artists) to
// Google. The key comes from /admin (encrypted) or GEMINI_API_KEY.
const fetch = require('node-fetch');
const settings = require('./settings');
const logger = require('./logger');
const budget = require('./geminiBudget');

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const CACHE_MS = 6 * 3600 * 1000;
const cache = new Map(); // `${user}:${ids}` -> { at, value }

function configured() {
  return !!settings.get('GEMINI_API_KEY');
}

const names = (t) => (t.artists || []).map((a) => a.name).filter(Boolean).join(', ');
const line = (t) => `${t.name} - ${names(t)}`;

/** Short taste summary from what the user rated, no ids or tokens. */
function tasteSummary(user) {
  const rated = Object.values(user.ratings || {});
  const pick = (r) =>
    rated
      .filter((x) => x.r === r && x.name)
      .sort((a, b) => b.at - a.at)
      .slice(0, 15)
      .map((x) => line({ name: x.name, artists: x.artists }));
  return {
    liked: pick(1),
    disliked: pick(-1),
    blockedArtists: ((user.filters && user.filters.blockedArtists) || []).slice(0, 15).map((a) => a.name),
  };
}

function buildPrompt(summary, tracks) {
  return [
    'You explain, in one short sentence each (max 18 words, English), why a song suggested by a daily discovery playlist could fit this listener.',
    'Use only what you know about the songs and artists plus the taste summary. If you are unsure, say what the song sounds like rather than inventing facts.',
    `Songs the listener liked: ${summary.liked.join('; ') || 'none yet'}`,
    `Songs the listener disliked: ${summary.disliked.join('; ') || 'none yet'}`,
    `Blocked artists: ${summary.blockedArtists.join('; ') || 'none'}`,
    'Songs to explain (id | title - artists):',
    ...tracks.map((t) => `${t.id} | ${line(t)}`),
    'Answer with JSON only: an object mapping each song id to its sentence.',
  ].join('\n');
}

/** Pure: pull {id: text} out of a generateContent response. */
function parseResponse(body, ids) {
  const text =
    body &&
    body.candidates &&
    body.candidates[0] &&
    body.candidates[0].content &&
    body.candidates[0].content.parts &&
    body.candidates[0].content.parts.map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini returned no text');
  let obj;
  try {
    obj = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch (e) {
    throw new Error('Gemini answer was not valid JSON');
  }
  const out = {};
  ids.forEach((id) => {
    if (typeof obj[id] === 'string' && obj[id].trim()) out[id] = obj[id].trim().slice(0, 240);
  });
  return out;
}

/** One generateContent call asking for JSON; returns the raw response body. Throws on HTTP errors. */
async function generate(prompt, temperature = 0.4, kind = 'run') {
  budget.spend(kind);
  const model = settings.get('GEMINI_MODEL') || DEFAULT_MODEL;
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.get('GEMINI_API_KEY') },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature },
    }),
    timeout: 45000,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (body && body.error && body.error.message) || `HTTP ${res.status}`;
    logger.warn({ event: 'gemini_failed', status: res.status }, 'Gemini request failed');
    throw new Error(`Gemini: ${msg}`);
  }
  return body;
}

/**
 * One chat turn: `contents` is [{role: 'user'|'model', parts: [{text}]}], the
 * system text goes in systemInstruction. Plain text answer. Throws on HTTP errors.
 */
async function chat(system, contents, temperature = 0.6, kind = 'extra', json = false) {
  budget.spend(kind);
  const model = settings.get('GEMINI_MODEL') || DEFAULT_MODEL;
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.get('GEMINI_API_KEY') },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: json ? { temperature, responseMimeType: 'application/json' } : { temperature },
    }),
    timeout: 45000,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (body && body.error && body.error.message) || `HTTP ${res.status}`;
    logger.warn({ event: 'gemini_failed', status: res.status }, 'Gemini request failed');
    throw new Error(`Gemini: ${msg}`);
  }
  return body;
}

/** Pure: the text of the first candidate, code fences removed. */
function responseText(body) {
  const text =
    body &&
    body.candidates &&
    body.candidates[0] &&
    body.candidates[0].content &&
    body.candidates[0].content.parts &&
    body.candidates[0].content.parts.map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini returned no text');
  return text.replace(/^```(?:json)?\s*|\s*```$/g, '');
}

async function explainTracks(user, tracks) {
  if (!configured()) throw new Error('Gemini is not configured (key missing in the server settings)');
  const list = (tracks || []).filter((t) => t && t.id).slice(0, 40);
  if (!list.length) return {};
  const ids = list.map((t) => t.id);
  const key = `${user.userId}:${ids.join(',')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const body = await generate(buildPrompt(tasteSummary(user), list), 0.4, 'extra');
  const value = parseResponse(body, ids);
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

module.exports = { configured, generate, chat, responseText, line, explainTracks, parseResponse, buildPrompt, tasteSummary, DEFAULT_MODEL };
