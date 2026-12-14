// What each playlist slider means, shown under the slider in onboarding,
// the options page and the extra playlists editor.
// The two handles pick a range: only tracks whose value lies between them are
// preferred. A wide range = more variety, a narrow range = more of one kind.
const SLIDER_INFO = {
  acousticness: {
    title: 'Acoustics',
    what: 'How likely the track is acoustic (real instruments, little electronics).',
    low: 'Electronic, produced, synths',
    high: 'Acoustic: guitar, piano, unplugged',
  },
  danceability: {
    title: 'Danceability',
    what: 'How well you can dance to it, from tempo, rhythm stability and beat strength.',
    low: 'Free rhythm, ballads, ambient',
    high: 'Steady groove, club and pop beats',
  },
  energy: {
    title: 'Energy',
    what: 'Perceived intensity: loudness, speed, how busy the track feels.',
    low: 'Calm, quiet, sleepy',
    high: 'Loud, fast, intense',
  },
  instrumentalness: {
    title: 'Instrumentality',
    what: 'How likely the track has no vocals. Above 50 is mostly instrumental.',
    low: 'Songs with vocals',
    high: 'Instrumental, no singing',
  },
  popularity: {
    title: 'Popularity',
    what: 'How much the track is played right now. Spotify no longer reports this for every track, so it has a weaker effect than the others.',
    low: 'Unknown, niche tracks',
    high: 'Hits and well-known tracks',
  },
  discovery: {
    title: 'Discovery',
    what: 'How new the artists should be. "Artists you know" means your top artists and the artists of your top tracks.',
    low: 'Artists you already know come first',
    high: 'Only artists you don\'t know yet',
  },
  valence: {
    title: 'Mood',
    what: 'The musical mood of the track.',
    low: 'Sad, dark, angry',
    high: 'Happy, cheerful, euphoric',
  },
};

export const SLIDER_ORDER = [
  'acousticness',
  'danceability',
  'energy',
  'instrumentalness',
  'popularity',
  'valence',
];

export const RANGE_HINT =
  'Drag both handles: tracks between them are preferred. A wide range gives more variety, a narrow one more of the same kind.';

export default SLIDER_INFO;
