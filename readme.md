# Discoverify (Spotify Add-On)
[![](https://ph-files.imgix.net/45c54e20-15ff-470c-941c-4ba1b240f7cd.png?auto=format&auto=compress&codec=mozjpeg&cs=strip&w=683.0277185501066&h=380&fit=max)](https://discoverifymusic.com)

Discoverify is a free Spotify add-on that automatically generates a personalized &quot;Discover Daily&quot; playlist, filled with recommendations based on your listening history.

[![](https://ph-files.imgix.net/a15c6d4a-3991-4fbe-a6e2-def0996b656b.png?auto=format&auto=compress&codec=mozjpeg&cs=strip&w=777.8251599147121&h=380&fit=max)](https://discoverifymusic.com)

You can tweak your playlist&apos;s settings to get the exact type of recommendations that you are looking for!

### Links
`Signup Here` : https://discoverifymusic.com

`Product Hunt` : https://www.producthunt.com/posts/discoverify

### Achievements
- \#3 Product of the day with 400+ upvotes
- 4000+ signed up users
- Featured in more than 3 articles

---

## Self-hosted fork notes

This fork is meant to run privately for one person. Changes from upstream:

- **No payments.** Stripe and Patreon are removed; signing up creates your playlist directly.
- **SQLite instead of MongoDB.** Data lives in one file (`DB_PATH`, default `backend/data/discoverify.db`). Uses Node's built-in `node:sqlite`, so **Node 22.13 or newer** is required and nothing native has to be compiled.
- **Pick your playlist.** On *Filters & Playlist* you can choose one of your own playlists instead of letting the app create "Discover Daily". The chosen playlist is fully replaced on every update.
- **Filters** (also on *Filters & Playlist*):
  - Blocked artists (one-click "block" from the last playlist).
  - Blocked genre keywords, matched against the artists' genre tags (Spotify no longer sends genres; they come from MusicBrainz, cached per artist, about 150 new artists per run), accent-insensitive (defaults: hörspiel, hörbuch, kinderhörspiel, audiobook, audio drama, spoken word, lesung).
  - Audiobook patterns: track titles like "Kapitel 12", "Chapter 4", "Folge 7", "Teil 3 -" and album names with Hörbuch / Hörspiel / ungekürzt / unabridged / Lesung.
  - Optional max track length.
  - AI-generated music, best effort: an optional heuristic that flags artists with no genre tags and many releases in the last 12 months. (Deezer's public API has no AI label, so that check was removed.)

### Run it

```
cd backend && cp .env.example .env   # fill in the Spotify values
yarn install && yarn test
yarn start        # web + API on PORT
yarn startCron    # daily playlist job
cd ../frontend && yarn install && yarn build && mv build deployedBuild
```

Building the frontend on Node 17+ needs `NODE_OPTIONS=--openssl-legacy-provider` (old react-scripts).

Spotify only accepts HTTPS or `http://127.0.0.1` redirect URIs, so put the app behind an HTTPS reverse proxy and register `https://<your-domain>/redirect` in the Spotify dashboard.

### Unraid (Docker)

Step-by-step guide (German): [unraid/ANLEITUNG.md](unraid/ANLEITUNG.md). In short: the GitHub Actions workflow builds `ghcr.io/phlipde/discoverify`, make the package public, install the template `unraid/discoverify.xml`, enter Spotify client id/secret, put an HTTPS reverse proxy in front.

The image reads the Spotify client id at runtime (`/config.js`) and uses `<your-domain>/redirect` as redirect URI, so one image works everywhere. `docker-compose.yml` is the alternative for the Compose Manager plugin.

### Security

- A user's record (including the refresh token) is only returned for a valid Spotify access token of that user.
- Sign-up checks that the refresh token belongs to the user; set `ALLOWED_SPOTIFY_USERS` to restrict who may sign up.
- Admin routes need `ADMIN_USERID` plus that user's token; `/force` needs the client secret.

### Where recommendations come from

Spotify shut off `/v1/recommendations` (and related artists) for new apps in Nov 2024. Candidates now come from [ReccoBeats](https://reccobeats.com) (no key, takes Spotify IDs and the same feature targets as the old playlist options). If it returns too little and `LASTFM_API_KEY` is set, Last.fm `track.getSimilar` fills up, matched back to Spotify via search. Alternatively (or additionally) each user can enter a ListenBrainz username (+ optional token) under Filters & Playlist: similar recordings/artists from ListenBrainz Labs fill up the same way, and the user's top recordings can serve as seeds (`backend/helpers/similarSources.js`). Artist seeds are turned into a track by that artist via Spotify search.
