// "No Indian music, rather no Turkish music": a rule that works without any
// network call, on what a track already carries (title, artists, album when
// loaded, ISRC) plus artist genre tags and home country (MusicBrainz) when known.
//
// Why a separate rule: the language filter has no Hindi, Punjabi, Telugu ...
// at all, lyrics are often missing, Spotify no longer sends artist genres at
// all (they come from MusicBrainz tags now), and Punjabi releases often have no Indian label code. So several
// weak signals are combined; one strong signal is enough.
//
// Strong:  Indian script in a name, ISRC country IN, a known artist, a genre
//          or word like "bollywood/punjabi/telugu", or the film-song title
//          "(From "Movie")" when the label is Indian or unknown.
// Turkish: letters ğ ı İ, ISRC country TR, a known artist, genre "turkish".
// An artist with one strong hit in a batch flags the artist's other songs.
const { countryFromIsrc } = require('./country');

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const INDIAN_SCRIPT = /[ऀ-ൿ]/; // Devanagari .. Malayalam
const FILM_TITLE = /[([]\s*from\s+["“'‘]/i;
const INDIAN_WORDS = /\b(bollywood|tollywood|kollywood|punjabi|bhangra|hindi|telugu|tamil|malayalam|kannada|bhojpuri|haryanvi|desi)\b/i;
const INDIAN_GENRE = /bollywood|filmi|\bindian\b|punjabi|bhangra|\bdesi\b|hindi|tamil|telugu|kollywood|tollywood|malayalam|kannada|carnatic|hindustani|marathi|bengali|gujarati|bhojpuri|haryanvi|pakistani|\bdesi\b/;
const TURKISH_CHARS = /[ğĞıİ]/;
const TURKISH_GENRE = /turkish|t[uü]rk|anadolu|arabesk/;

const INDIAN_ARTISTS = new Set(
  `arijit singh|a r rahman|ar rahman|badshah|karan aujla|arjan dhillon|diljit dosanjh|ap dhillon|sidhu moose wala|yo yo honey singh|honey singh|neha kakkar|anirudh ravichander|sid sriram|shreya ghoshal|sonu nigam|jubin nautiyal|armaan malik|guru randhawa|shubh|jassie gill|ammy virk|b praak|kumar sanu|lata mangeshkar|kishore kumar|mohammed rafi|asha bhosle|pritam|vishal shekhar|amit trivedi|sunidhi chauhan|mika singh|raftaar|divine|emiway bantai|harrdy sandhu|gurdas maan|kaka|mankirt aulakh|sharry mann|thaman s|devi sri prasad|ilaiyaraaja|yuvan shankar raja|harris jayaraj|hiphop tamizha|santhosh narayanan|mohit chauhan|kk|darshan raval|tulsi kumar|vishal mishra|payal dev|dhvani bhanushali|nucleya|jonita gandhi|sachin jigar|shankar mahadevan|udit narayan|alka yagnik|rahat fateh ali khan|nusrat fateh ali khan|atif aslam|king|jasleen royal|ikka|parmish verma|gippy grewal|amrinder gill|babbu maan|satinder sartaaj|jazzy b|panjabi mc|bohemia|bhuvan bam|anuv jain|prateek kuhad|ritviz|lisa mishra|sanjith hegde|vijay prakash|karthik|haricharan|chinmayi|s p balasubrahmanyam|k s chithra|mm keeravani|m m keeravani|ghibran|g v prakash kumar|vishal dadlani|neeti mohan|palak muchhal|stebin ben|akhil|jaani|b praak|tony kakkar|sukhwinder singh|sukhe|rochak kohli|ankit tiwari|mithoon|his kaur|dilpreet dhillon`
    .split('|')
);

const TURKISH_ARTISTS = new Set(
  `tarkan|sezen aksu|ezhel|mabel matiz|sagopa kajmer|murat boz|hadise|kenan dogulu|gulsen|ajda pekkan|baris manco|cem adrian|duman|mor ve otesi|teoman|hande yener|edis|gokhan turkmen|simge|aleyna tilki|mustafa sandal|sertab erener|zeynep bastik|muslum gurses|ibrahim tatlises|ferdi tayfur|orhan gencebay|emre aydin|yuksek sadakat|athena|madrigal|norm ender|ceza|lvbel c5|mero|reynmen|gazapizm|cem karaca|neset ertas|sila|irem derici|demet akalin|kivircik ali|mahsun kirmizigul|burcu gunes|yildiz tilbe|cem yilmaz|oguzhan koc|ahmet kaya|bulent ersoy|haluk levent|manga|pinhani|gripin|model|kurban|buray|berkay|yalin|gamze|tuna kiremitci|can bonomo|ece seckin|ebru gundes|nazan oncel|serdar ortac|ozan dogulu|kenan imirzalioglu|mirkelam|burak king|motive|uzi|ati242|heijan|contra|lvbel|canbay wolker|sehinsah|yilmaz erdogan`
    .split('|')
);

const DEFAULTS = { indian: 'off', turkish: 'off' };

function sanitizeRegions(input = {}, current = {}) {
  const r = { ...DEFAULTS, ...current, ...input };
  return {
    indian: r.indian === 'block' ? 'block' : 'off',
    turkish: ['block', 'demote'].includes(r.turkish) ? r.turkish : 'off',
  };
}

function textsOf(track) {
  const parts = [track.name, track.album && track.album.name, ...(track.artists || []).map((a) => a.name)];
  return parts.filter(Boolean).join(' | ');
}

/**
 * @returns {{region: 'indian'|'turkish', why: string}|null} a strong hit
 */
function detect(track, genres = [], artistCountry = []) {
  const text = textsOf(track);
  const country = countryFromIsrc(track);
  const artists = (track.artists || []).map((a) => norm(a.name));
  const genreText = genres.map((g) => String(g).toLowerCase()).join(' | ');

  if (INDIAN_SCRIPT.test(text)) return { region: 'indian', why: 'Indian script' };
  if (country === 'IN') return { region: 'indian', why: 'label country IN' };
  const known = artists.find((a) => INDIAN_ARTISTS.has(a));
  if (known) return { region: 'indian', why: `known artist ${known}` };
  if (artistCountry.includes('IN')) return { region: 'indian', why: 'artist from India (MusicBrainz)' };
  if (INDIAN_GENRE.test(genreText)) return { region: 'indian', why: 'genre tag' };
  if (INDIAN_WORDS.test(text)) return { region: 'indian', why: 'title or album names an Indian language' };
  if (FILM_TITLE.test(track.name || '') && (!country || country === 'IN')) {
    return { region: 'indian', why: 'film-song title and no western label' };
  }

  if (TURKISH_CHARS.test(text)) return { region: 'turkish', why: 'Turkish letters' };
  if (country === 'TR') return { region: 'turkish', why: 'label country TR' };
  const tk = artists.find((a) => TURKISH_ARTISTS.has(a));
  if (tk) return { region: 'turkish', why: `known artist ${tk}` };
  if (artistCountry.includes('TR')) return { region: 'turkish', why: 'artist from Turkey (MusicBrainz)' };
  if (TURKISH_GENRE.test(genreText)) return { region: 'turkish', why: 'genre tag' };
  return null;
}

/**
 * @param {object[]} tracks
 * @param {{indian?: string, turkish?: string}} settings  user.filters.regions
 * @param {Map<string,string[]>} [artistGenres]
 * @param {Map<string,string>} [artistCountries] artist id -> ISO-2 from MusicBrainz
 * @returns {{kept: object[], blocked: {track: object, reason: string}[], demoted: number}}
 *   kept keeps its order, demoted songs are moved to the end
 */
function applyRegions(tracks, settings, artistGenres = new Map(), artistCountries = new Map()) {
  const s = { ...DEFAULTS, ...(settings || {}) };
  if (s.indian === 'off' && s.turkish === 'off') return { kept: tracks, blocked: [], demoted: 0 };

  const hits = new Map(); // track id -> hit
  const flaggedArtists = new Map(); // artist id -> hit
  for (const t of tracks) {
    const genres = (t.artists || []).flatMap((a) => artistGenres.get(a.id) || []);
    const countries = (t.artists || []).map((a) => artistCountries.get(a.id)).filter(Boolean);
    const hit = detect(t, genres, countries);
    if (hit) {
      hits.set(t.id, hit);
      (t.artists || []).forEach((a) => a.id && !flaggedArtists.has(a.id) && flaggedArtists.set(a.id, hit));
    }
  }
  const kept = [];
  const later = [];
  const blocked = [];
  for (const t of tracks) {
    let hit = hits.get(t.id);
    if (!hit) {
      const viaArtist = (t.artists || []).map((a) => flaggedArtists.get(a.id)).find(Boolean);
      if (viaArtist) hit = { region: viaArtist.region, why: 'same artist as another flagged song' };
    }
    const mode = hit && s[hit.region];
    if (!hit || mode === 'off') kept.push(t);
    else if (mode === 'demote') later.push(t);
    else blocked.push({ track: t, reason: `${hit.region === 'indian' ? 'Indian' : 'Turkish'} music (${hit.why})` });
  }
  return { kept: [...kept, ...later], blocked, demoted: later.length };
}

module.exports = { applyRegions, detect, sanitizeRegions, DEFAULTS };
