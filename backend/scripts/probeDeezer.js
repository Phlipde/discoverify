// Prints what Deezer's public API returns for a track ISRC, so we can see
// whether (and where) Deezer exposes its "AI-generated content" label.
// Usage: yarn probe:deezer <ISRC>
// Tip: find an ISRC on Spotify via the track's external_ids, or use a track
// Deezer labels as AI in its app.
const { deezerTrackByIsrc, findAiFlag } = require('../helpers/aiDetector');

async function main() {
  const isrc = process.argv[2];
  if (!isrc) {
    console.error('Usage: yarn probe:deezer <ISRC>');
    process.exitCode = 1;
    return;
  }
  const { track, album } = await deezerTrackByIsrc(isrc);
  if (!track) {
    console.log('Deezer has no track for this ISRC.');
    return;
  }
  console.log('--- track ---');
  console.log(JSON.stringify(track, null, 2));
  console.log('--- album ---');
  console.log(JSON.stringify(album, null, 2));
  console.log(
    `\nAI flag detected by current rules: ${findAiFlag(track) || findAiFlag(album)}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
