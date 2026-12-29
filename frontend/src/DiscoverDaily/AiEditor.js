/* eslint-disable react/prop-types */
import React, { useCallback, useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';
import {
  Button, Feature, Field, Help, Tag, fmtDate,
} from '../components/ui';

const titleOf = (entry) => new Map((entry.pool || []).map((p) => [p.n, p.title]));

function Day({ entry }) {
  const title = titleOf(entry);
  const when = fmtDate(entry.at);
  if (entry.status !== 'ok') {
    return (
      <li className="dd-ai-day">
        <strong>{when}</strong> <Tag color="amber">normal list used</Tag>
        <div className="dd-help">{entry.error || 'No reason recorded'}</div>
      </li>
    );
  }
  const kept = (entry.keep || []).length;
  return (
    <li className="dd-ai-day">
      <details>
        <summary>
          <strong>{when}</strong> {entry.theme ? `“${entry.theme}”` : ''}{' '}
          <span className="dd-help">
            {kept} kept, {(entry.removed || []).length} removed, {entry.ms ? `${(entry.ms / 1000).toFixed(1)} s, ` : ''}{entry.model}
          </span>
        </summary>
        {entry.wishes ? <p className="dd-help">Wishes then: {entry.wishes}</p> : null}
        <h4 className="dd-ai-h">Removed</h4>
        {(entry.removed || []).length ? (
          <ul>
            {entry.removed.map((r) => (
              <li key={r.n}>{title.get(r.n) || `#${r.n}`}<span className="dd-help"> — {r.why || 'no reason given'}</span></li>
            ))}
          </ul>
        ) : <p className="dd-help">Nothing.</p>}
        <h4 className="dd-ai-h">Kept, in order</h4>
        <ol>
          {(entry.keep || []).map((n) => <li key={n}>{title.get(n) || `#${n}`}</li>)}
        </ol>
        <h4 className="dd-ai-h">Everything the editor saw ({(entry.pool || []).length})</h4>
        <p className="dd-help">{(entry.pool || []).map((p) => p.title).join(' · ')}</p>
      </details>
    </li>
  );
}

/** Last 10 days of editor runs (also used by the admin debug page). */
export function AiHistory({ history }) {
  if (!history || !history.length) {
    return <Help>No editor run yet. The first one happens with the next real update.</Help>;
  }
  return <ul className="dd-ai-days">{history.map((h) => <Day key={h.at} entry={h} />)}</ul>;
}

function Proposal({ p, busy, onAct }) {
  const done = { applied: 'Applied', declined: 'Dismissed', undone: 'Undone' }[p.status];
  return (
    <div className="dd-ai-prop">
      <strong>{p.label}</strong>
      <div className="dd-ai-change">
        {p.diff ? <span className="dd-ai-new">{p.diff}</span> : (
          <><span className="dd-ai-old">{p.oldText}</span> → <span className="dd-ai-new">{p.newText}</span></>
        )}
      </div>
      {p.why ? <div className="dd-help">{p.why}</div> : null}
      <div className="dd-btn-row">
        {p.status === 'pending' ? (
          <>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => onAct(p.id, 'apply')}>Apply</Button>
            <Button variant="link" size="sm" disabled={busy} onClick={() => onAct(p.id, 'decline')}>Dismiss</Button>
          </>
        ) : <Tag color={p.status === 'applied' ? 'green' : undefined}>{done}</Tag>}
        {p.status === 'applied' ? <Button variant="link" size="sm" disabled={busy} onClick={() => onAct(p.id, 'undo')}>Undo</Button> : null}
      </div>
    </div>
  );
}

function Chat({ ai, user, setAi, onError, onState }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const left = ai.usage.chat.limit > 0 ? ai.usage.chat.limit - ai.usage.chat.used : 99;

  const send = async () => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    try {
      const r = await DiscoverDailyHelper.aiEditor(user.userId, user.refreshToken, 'ask', q);
      setAi(r.ai);
      setText('');
    } catch (e) {
      onError(e.message);
    }
    setBusy(false);
  };
  const act = async (id, action) => {
    setBusy(true);
    try {
      const r = await DiscoverDailyHelper.aiEditor(user.userId, user.refreshToken, action, '', id);
      setAi(r.ai);
      if (r.state && onState) onState(r.state);
    } catch (e) {
      onError(e.message);
    }
    setBusy(false);
  };
  const clear = async () => {
    setBusy(true);
    try {
      setAi((await DiscoverDailyHelper.aiEditor(user.userId, user.refreshToken, 'reset')).ai);
    } catch (e) {
      onError(e.message);
    }
    setBusy(false);
  };

  return (
    <>
      <h3 className="dd-ai-h">Ask the editor</h3>
      <Help>
        Ask why it kept or removed songs, or tell it what to change (“less pop, no salsa”). It knows the
        last 10 days of its decisions, your playlist settings and the earlier questions of this chat. It
        can suggest changes to those settings; nothing changes until you tap Apply, and you can undo it.
        It never sees API keys, e-mail settings or other server settings. Every question is one Gemini
        request and is only sent when you press Ask.
      </Help>
      <div className="dd-ai-chat">
        {ai.chat.map((m) => (
          <div key={m.at + m.role} className={`dd-ai-msg ${m.role}`}>
            <p>{m.text}</p>
            {(m.proposals || []).map((p) => <Proposal key={p.id} p={p} busy={busy} onAct={act} />)}
          </div>
        ))}
      </div>
      <textarea
        className="dd-input"
        rows={2}
        maxLength={600}
        placeholder="Why did you remove the Spanish songs on Monday?"
        value={text}
        disabled={busy || left <= 0}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="dd-card-foot">
        <span className="dd-help">
          {ai.usage.chat.used} of {ai.usage.chat.limit || '∞'} questions used today
        </span>
        <span className="dd-help">
          Gemini today: {ai.usage.gemini.used} of {ai.usage.gemini.budget || '∞'} requests for the whole app.
          The last {ai.usage.gemini.reserve} are kept for the daily update. Resets at midnight Pacific time (09:00 in Germany).
        </span>
        <Button variant="primary" disabled={busy || !text.trim() || left <= 0} onClick={send}>
          {busy ? 'Asking…' : 'Ask'}
        </Button>
        {ai.chat.length ? <Button variant="link" disabled={busy} onClick={clear}>Clear chat</Button> : null}
      </div>
    </>
  );
}

// AI editor: switch, wishes and a chat with the editor. Its day-by-day history is in the admin debug area.
export default function AiEditor({ state, user, busy, setFeature, onError, onState }) {
  const cur = (state.features && state.features.aiEditor) || { enabled: false, wishes: '' };
  const [wishes, setWishes] = useState(cur.wishes);
  const [ai, setAi] = useState(null);
  useEffect(() => setWishes(cur.wishes), [cur.wishes]);

  const load = useCallback(() => {
    if (!state.geminiConfigured || !user) return;
    DiscoverDailyHelper.aiEditor(user.userId, user.refreshToken)
      .then((r) => setAi(r.ai))
      .catch((e) => onError(e.message));
  }, [state.geminiConfigured, user, onError]);
  useEffect(load, [load]);

  if (!state.geminiConfigured) return null;
  const commit = () => {
    if (wishes.trim() !== cur.wishes) setFeature({ aiEditor: { ...cur, wishes } });
  };
  const last = ai && ai.history[0] && ai.history[0].status === 'ok' ? ai.history[0] : null;

  return (
    <Feature
      title="AI editor"
      desc="After all filters, Gemini picks and orders the 30 songs of the day, drops songs that do not fit and names a theme."
      on={!!cur.enabled}
      disabled={busy}
      onToggle={(v) => setFeature({ aiEditor: { ...cur, enabled: v } })}
      status={last ? `Last theme: “${last.theme}”` : null}
    >
      <Help>
        Gemini sees the best ~60 candidates (language, genre, mood). One request per daily update; if it fails,
        the normal list is used. What is sent to Google: song titles and artists of the candidates, your wishes,
        and the songs you liked or disliked. No account details or Spotify tokens. Previews do not use the
        editor, only real updates do. What it kept or removed each day is in Admin → Debug.
      </Help>
      <Field label="Your wishes (optional)" hint="Free text, e.g. “Calm indie and folk, no schlager, mostly English or German, a few older songs”.">
        <textarea
          className="dd-input"
          rows={3}
          maxLength={500}
          value={wishes}
          disabled={busy}
          onChange={(e) => setWishes(e.target.value)}
          onBlur={commit}
        />
      </Field>
      {ai ? <Chat ai={ai} user={user} setAi={setAi} onError={onError} onState={onState} /> : null}
    </Feature>
  );
}
