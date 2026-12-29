/* eslint-disable no-restricted-syntax, no-await-in-loop */
// Best-effort language detection for tracks. Spotify has no language field,
// so this combines three weak signals, strongest first:
//   1. lyrics from LRCLIB, language guessed with a stop-word scorer
//   2. words in the artist's genre tags ("german hip hop", "schlager")
//   3. the artist's home country from MusicBrainz (country != language, so
//      this is the weakest signal)
// Everything is cached; per run only a limited number of lookups is made.
const fetch = require('node-fetch');
const TrackLanguage = require('../models/trackLanguageSchema');
const ArtistCache = require('../models/artistCacheSchema');
const logger = require('./logger');
const { mbThrottle } = require('./artistGenres');

const UA = 'Discoverify (self-hosted; github.com/Phlipde/discoverify)';
const DAY_MS = 24 * 3600 * 1000;
const RETRY_UNKNOWN_DAYS = 14;

const LANGUAGES = {
  de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano',
  pt: 'Português', nl: 'Nederlands', sv: 'Svenska', tr: 'Türkçe', pl: 'Polski',
};

// Frequent function words, deliberately short and distinctive.
const STOPWORDS = {
  de: 'der die das und ist nicht ich du wir ihr sie mit für auf ein eine einen mein dein sein mir dich mich auch wie was wenn aber oder nur noch schon immer wieder von zu im den dem des bei nach über um aus es hab hast bin bist war',
  en: 'the and you your that this with for are was have not but all just like when what know love baby got can will they them their there from one now say way out about into over don',
  fr: 'le la les des une est pas que qui dans pour sur avec tout mais comme moi toi nous vous mon ton son ses elle ils cette aux sans même très plus je tu il et au du en ne',
  es: 'el la los las que una por con para pero como mas más del soy eres esta estoy tengo todo cuando yo tú mi tu su sus nos muy sin sobre también porque quiero',
  it: 'il lo gli che una per con non sono come più della del nel mio tuo suo ma anche questo quella tutto quando io tu lei noi voi ho hai di da in un e è la le',
  pt: 'que uma para com não mais como mas dos das nos nas meu minha seu sua você eu ele ela nós está estou tenho todo quando também muito sem sobre porque os as do da em um',
  nl: 'de het een van en ik je jij we ze niet dat die met voor op aan zijn mijn dit maar ook nog als wat dan door naar om bij uit wij hij ze',
  sv: 'och att det som en jag du vi de på är för med inte har den till av ett men om så från vad när',
  tr: 'bir ve bu ben sen ne için ama çok daha gibi var yok ben beni seni olan kadar sonra şimdi her',
  pl: 'nie to się na jest że co jak ale tak już tylko dla mnie ty ja mi czy po przez bardzo',
};
const SETS = Object.fromEntries(
  Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v.split(/\s+/))])
);

function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\s']/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/**
 * Guess the language of a lyrics text.
 * @returns {{lang: string|null, confidence: number, words: number}}
 */
function detectLanguage(text) {
  const words = tokens(text);
  if (words.length < 25) return { lang: null, confidence: 0, words: words.length };
  const scores = {};
  for (const [lang, set] of Object.entries(SETS)) {
    let hits = 0;
    for (const w of words) if (set.has(w)) hits += 1;
    scores[lang] = hits / words.length;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, bestScore] = ranked[0];
  const second = ranked[1][1];
  // needs some stop-word coverage and a clear lead over the runner-up
  if (bestScore < 0.12 || bestScore < second * 1.35) {
    return { lang: null, confidence: 0, words: words.length };
  }
  return { lang: best, confidence: Math.min(1, (bestScore - second) / bestScore), words: words.length };
}

// Words in genre tags that give the language away.
const GENRE_HINTS = [
  [/deutsch|german|schlager|austropop|neue deutsche welle|volksm|ndw|liedermacher|krautrock|dt\b/, 'de'],
  [/french|chanson|francoton|\bfrançais|variété fran/, 'fr'],
  [/spanish|latin pop|reggaeton|cumbia|flamenco|ranchera|bachata|tango|trap latino|mexican|argentin/, 'es'],
  [/italian|italo|cantautore|napolet/, 'it'],
  [/brazil|mpb|sertanejo|forr[oó]|pagode|samba|bossa|portuguese|fado|funk carioca|brasil/, 'pt'],
  [/dutch|nederlands|hollands|levenslied/, 'nl'],
  [/swedish|svensk/, 'sv'],
  [/turkish|t[uü]rk/, 'tr'],
  [/polish|polski/, 'pl'],
];

function languageFromGenres(genres) {
  for (const g of genres || []) {
    const s = String(g).toLowerCase();
    for (const [re, lang] of GENRE_HINTS) if (re.test(s)) return lang;
  }
  return null;
}

// Country (ISO-2) -> the language most songs from there use. Only a weak hint.
const COUNTRY_LANG = {
  DE: 'de', AT: 'de', CH: 'de', LI: 'de',
  US: 'en', GB: 'en', IE: 'en', AU: 'en', NZ: 'en', CA: 'en',
  FR: 'fr', BE: 'fr', ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es', PE: 'es',
  IT: 'it', PT: 'pt', BR: 'pt', NL: 'nl', SE: 'sv', TR: 'tr', PL: 'pl',
};

function languageFromCountry(country) {
  return COUNTRY_LANG[String(country || '').toUpperCase()] || null;
}

async function fetchLyricsLanguage(track) {
  const artist = (track.artists || [])[0];
  if (!artist) return { lang: null };
  const q = new URLSearchParams({
    artist_name: artist.name,
    track_name: track.name,
  });
  if (track.duration_ms) q.set('duration', String(Math.round(track.duration_ms / 1000)));
  try {
    const res = await fetch(`https://lrclib.net/api/get?${q}`, { headers: { 'User-Agent': UA } });
    if (res.status === 404) return { lang: null, notFound: true };
    if (!res.ok) return { lang: null, failed: true };
    const body = await res.json();
    if (body.instrumental) return { lang: 'instrumental' };
    return { lang: detectLanguage(body.plainLyrics || body.syncedLyrics || '').lang };
  } catch (e) {
    return { lang: null, failed: true };
  }
}

async function fetchArtistCountry(name) {
  await mbThrottle();
  try {
    const q = new URLSearchParams({ query: `artist:"${name.replace(/"/g, '')}"`, fmt: 'json', limit: '3' });
    const res = await fetch(`https://musicbrainz.org/ws/2/artist/?${q}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) return { failed: true };
    const body = await res.json();
    const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
    const hit = (body.artists || []).find(
      (a) => Number(a.score) >= 90 && norm(a.name) === norm(name) && a.country
    );
    return { country: hit ? hit.country : null };
  } catch (e) {
    return { failed: true };
  }
}

function isFresh(date, days) {
  return date && Date.now() - new Date(date).getTime() < days * DAY_MS;
}

/**
 * Work out the language of each track.
 * @param {object[]} tracks Spotify tracks
 * @param {Map<string,string[]>} artistGenres
 * @param {object} settings user.filters.language
 * @returns {Promise<Map<string,{lang:string|null, source:string|null, pending?:boolean}>>}
 */
async function resolveLanguages(tracks, artistGenres, settings) {
  const out = new Map();
  const budget = { left: Math.max(0, Number(settings.maxLookups) || 40) };
  const cached = new Map(
    (await TrackLanguage.find({ trackId: { $in: tracks.map((t) => t.id) } })).map((d) => [d.trackId, d])
  );
  const artistDocs = new Map(
    (await ArtistCache.find({ artistId: { $in: tracks.flatMap((t) => (t.artists || []).map((a) => a.id)) } }))
      .map((d) => [d.artistId, d])
  );

  for (const t of tracks) {
    const hit = cached.get(t.id);
    if (hit && (hit.lang || isFresh(hit.checkedAt, RETRY_UNKNOWN_DAYS))) {
      out.set(t.id, { lang: hit.lang, source: hit.source });
      continue;
    }
    let result = null;

    if (settings.useLyrics !== false && budget.left > 0) {
      budget.left -= 1;
      const r = await fetchLyricsLanguage(t);
      if (r.failed) {
        out.set(t.id, { lang: null, source: null, pending: true });
        continue;
      }
      if (r.lang) result = { lang: r.lang, source: 'lyrics' };
    } else if (settings.useLyrics !== false) {
      out.set(t.id, { lang: null, source: null, pending: true });
      continue;
    }

    if (!result) {
      const genre = languageFromGenres((t.artists || []).flatMap((a) => artistGenres.get(a.id) || []));
      if (genre) result = { lang: genre, source: 'genre' };
    }

    if (!result && settings.useMusicBrainz) {
      const artist = (t.artists || [])[0];
      if (artist) {
        const doc = artistDocs.get(artist.id);
        let country = doc && isFresh(doc.countryCheckedAt, 90) ? doc.country : undefined;
        if (country === undefined && budget.left > 0) {
          budget.left -= 1;
          const r = await fetchArtistCountry(artist.name);
          if (!r.failed) {
            country = r.country || null;
            if (doc) {
              doc.country = country;
              doc.countryCheckedAt = new Date();
              await doc.save().catch(() => null);
            }
          }
        } else if (country === undefined) {
          out.set(t.id, { lang: null, source: null, pending: true });
          continue;
        }
        const lang = languageFromCountry(country);
        if (lang) result = { lang, source: 'country' };
      }
    }

    const final = result || { lang: null, source: null };
    out.set(t.id, final);
    const doc = hit || new TrackLanguage({ trackId: t.id });
    doc.lang = final.lang;
    doc.source = final.source;
    doc.checkedAt = new Date();
    await doc.save().catch(() => null);
  }
  logger.info({ event: 'language_resolved', tracks: tracks.length, budgetLeft: budget.left }, 'Languages resolved');
  return out;
}

/** Pure rule used by checkTrack. */
function checkLanguage(info, settings) {
  const allowed = (settings && settings.allowed) || [];
  const blocked = (settings && settings.blocked) || [];
  if (!settings || !settings.enabled || (!allowed.length && !blocked.length)) return null;
  // "only these": the always-list also leaves the rest out. Old settings
  // without the flag meant exactly that.
  const exclusive = settings.exclusive === undefined ? allowed.length > 0 : !!settings.exclusive;
  if (!info || info.pending) return null; // not looked up yet, decide tomorrow
  if (info.lang === 'instrumental') return null;
  if (!info.lang) {
    // a list without "only these" can't judge an unknown song, so it is kept
    return exclusive && allowed.length && settings.unknown === 'drop' ? 'language unknown' : null;
  }
  if (blocked.includes(info.lang)) return `language ${info.lang} excluded (${info.source})`;
  if (exclusive && allowed.length && !allowed.includes(info.lang)) {
    return `language ${info.lang} (${info.source})`;
  }
  return null;
}

/** True when the song's language is on the "always keep" list. */
function languageAllowed(info, settings) {
  return !!(settings && settings.enabled && info && !info.pending && info.lang && (settings.allowed || []).includes(info.lang));
}

module.exports = {
  LANGUAGES,
  detectLanguage,
  languageFromGenres,
  languageFromCountry,
  resolveLanguages,
  checkLanguage,
  languageAllowed,
};
