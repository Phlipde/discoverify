/* eslint-disable react/button-has-type */
import React, { useEffect, useState } from 'react';
import DiscoverDailyHelper from '../helpers/DiscoverDailyHelper';

const box = {
  background: '#181818',
  borderRadius: 8,
  padding: '16px 20px',
  marginBottom: 16,
  color: '#fff',
  textAlign: 'left',
};
const small = { color: '#b3b3b3', fontSize: 13 };
const input = {
  background: '#282828',
  border: '1px solid #3a3a3a',
  borderRadius: 4,
  color: '#fff',
  padding: '4px 8px',
  width: '100%',
};
const btn = {
  background: '#1db954',
  border: 'none',
  borderRadius: 14,
  color: '#fff',
  padding: '4px 16px',
  fontSize: 13,
  marginRight: 8,
  cursor: 'pointer',
};

const SOURCE_TEXT = { admin: 'hier gesetzt', env: 'aus Umgebungsvariable', unset: 'nicht gesetzt' };

export default function ServerSettings({ me, onMessage, onError }) {
  const [items, setItems] = useState(null);
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    DiscoverDailyHelper.admin('settings', me.userId, me.refreshToken)
      .then((res) => setItems(res.settings))
      .catch((e) => onError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!items) return null;

  const save = async () => {
    setBusy(true);
    try {
      const res = await DiscoverDailyHelper.admin('saveSettings', me.userId, me.refreshToken, { values: edits });
      setItems(res.settings);
      setEdits({});
      onMessage('Einstellungen gespeichert. Der Zeitplan gilt sofort, SMTP ab der nächsten Mail.');
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <div style={box}>
      <h4>Server-Einstellungen</h4>
      <p style={small}>
        Hier gesetzte Werte gelten vor den Umgebungsvariablen. Leer speichern entfernt den Wert (dann gilt wieder die
        Umgebungsvariable). Geheime Werte werden verschlüsselt gespeichert und nie angezeigt.
      </p>
      {groups.map((g) => (
        <div key={g} style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>{g}</div>
          {items
            .filter((i) => i.group === g)
            .map((i) => (
              <label key={i.key} style={{ display: 'block', marginBottom: 8 }}>
                <span style={{ fontSize: 13 }}>
                  {i.label} <span style={small}>({SOURCE_TEXT[i.source]})</span>
                </span>
                <input
                  style={input}
                  type={i.secret ? 'password' : 'text'}
                  autoComplete="off"
                  placeholder={i.secret ? (i.isSet ? '•••••• (gesetzt, zum Ändern neu eingeben)' : '') : i.placeholder}
                  value={edits[i.key] !== undefined ? edits[i.key] : i.value}
                  onChange={(e) => setEdits({ ...edits, [i.key]: e.target.value })}
                />
              </label>
            ))}
        </div>
      ))}
      <button style={btn} disabled={busy || !Object.keys(edits).length} onClick={save}>
        {busy ? 'Speichert…' : 'Speichern'}
      </button>
    </div>
  );
}
