// "Ask the editor": a chat about the AI editor's choices. Every question is one
// Gemini request, sent only when the user presses send, counted per day in its
// own counter (usage 'aiChat'), so chatting can never use up the runs the daily
// editor needs. The model sees the editor log of the last days as context and
// the earlier messages of the conversation.
const { getDb } = require('./db');
const gemini = require('./gemini');
const usage = require('./usage');
const aiEditor = require('./aiEditor');

const MAX_MESSAGES = 16; // kept and sent (8 exchanges)
const MAX_QUESTION = 600;
const MAX_ANSWER = 3000;
const DETAIL_DAYS = 3; // days listed song by song; older days only with theme and removals

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec('CREATE TABLE IF NOT EXISTS ai_chat (user_key TEXT PRIMARY KEY, data TEXT NOT NULL)');
    ready = true;
  }
  return conn;
}

function messages(userKey) {
  const row = db().prepare('SELECT data FROM ai_chat WHERE user_key = ?').get(userKey);
  return row ? JSON.parse(row.data) : [];
}

function save(userKey, list) {
  db().prepare('INSERT OR REPLACE INTO ai_chat (user_key, data) VALUES (?, ?)').run(userKey, JSON.stringify(list.slice(-MAX_MESSAGES)));
}

function reset(userKey) {
  db().prepare('DELETE FROM ai_chat WHERE user_key = ?').run(userKey);
}

/** Compact text of the editor log, newest day first. Pure. */
function describeHistory(entries) {
  if (!entries.length) return 'The editor has not run yet.';
  return entries
    .map((e, i) => {
      const when = new Date(e.at).toISOString().slice(0, 16).replace('T', ' ');
      if (e.status !== 'ok') return `${when} UTC: editor did not run (${e.error || 'unknown reason'}), normal list used.`;
      const title = new Map((e.pool || []).map((p) => [p.n, p.title]));
      const removed = (e.removed || []).map((r) => `${title.get(r.n) || `#${r.n}`} (${r.why || 'no reason'})`);
      const lines = [`${when} UTC, theme "${e.theme || '-'}", wishes at that time: "${e.wishes || 'none'}"`];
      if (i < DETAIL_DAYS) lines.push(`  kept, in order: ${(e.keep || []).map((n) => title.get(n) || `#${n}`).join('; ')}`);
      lines.push(`  removed: ${removed.join('; ') || 'nothing'}`);
      return lines.join('\n');
    })
    .join('\n');
}

function systemText(user, userKey) {
  const cfg = aiEditor.config(user);
  return [
    'You are the AI editor of a personal daily music playlist, and the listener now asks you about your choices.',
    'Answer in the language of the question, briefly and honestly. You may say that a choice was a mistake. You only know what is in the log below; if something is not there, say so instead of guessing.',
    'You cannot change settings or the playlist from here. If a wish should change, tell the listener what to write in the "Wishes" field of the AI editor settings.',
    `Current wishes: ${cfg.wishes || 'none'}`,
    'Editor log (newest first):',
    describeHistory(aiEditor.history(userKey)),
  ].join('\n');
}

/**
 * One question. Counts one chat request; throws (limitReached) when today's chat limit is used.
 * @returns {Promise<{messages: object[], usage: {used: number, limit: number}}>}
 */
async function ask(user, userKey, question) {
  const q = String(question || '').trim().slice(0, MAX_QUESTION);
  if (!q) throw new Error('Write a question first');
  if (!gemini.configured()) throw new Error('Gemini is not configured (key missing in the server settings)');
  const u = usage.consume(userKey, 'aiChat');
  const past = messages(userKey);
  const contents = [...past, { role: 'user', text: q }].map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));
  let text;
  try {
    text = gemini.responseText(await gemini.chat(systemText(user, userKey), contents));
  } catch (e) {
    usage.refund(userKey, 'aiChat');
    throw e;
  }
  const next = [...past, { role: 'user', text: q, at: Date.now() }, { role: 'model', text: text.slice(0, MAX_ANSWER), at: Date.now() }];
  save(userKey, next);
  return { messages: messages(userKey), usage: u };
}

module.exports = { ask, messages, reset, describeHistory, MAX_MESSAGES };
