import { useEffect, useRef, useState } from 'react';
import DiscoverDailyHelper from '../../helpers/DiscoverDailyHelper';

export const LANGUAGE_OPTIONS = [
  ['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'],
  ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'],
  ['sv', 'Svenska'], ['tr', 'Türkçe'], ['pl', 'Polski'],
];

export const TASTE_DEFAULTS = {
  enabled: true, strictness: 'normal', surprise: 10, extraCountries: [], removedCountries: [], extraGenres: [], removedGenres: [],
};

/**
 * Everything the Settings pages share: who is logged in, the server state, and
 * one way to save. Every change is saved the moment it is made.
 */
export default function useSettings({ withPlaylists = false } = {}) {
  const [user, setUser] = useState(null);
  const [state, setState] = useState(null);
  const [genreStatus, setGenreStatus] = useState(null);
  const [tasteProfile, setTasteProfile] = useState(null);
  const [filters, setFilters] = useState(null);
  const [playlists, setPlaylists] = useState([]);
  const [playlistId, setPlaylistId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const filtersRef = useRef(null);

  const apply = (s) => {
    // only the first load carries these; saves return the plain state
    setState((prev) => ({
      ...(prev ? { isAdmin: prev.isAdmin, geminiConfigured: prev.geminiConfigured } : {}),
      ...s,
    }));
    filtersRef.current = s.filters;
    setFilters(s.filters);
  };

  const run = async (fn, okMessage) => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await fn();
      if (okMessage) setMessage(okMessage);
      return result;
    } catch (e) {
      setError(`Something went wrong: ${e.message}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const stored = sessionStorage.getItem('discoverDaily_user');
    if (!stored || stored === 'null') {
      window.location = `${window.location.origin}/login`;
      return;
    }
    const usr = JSON.parse(stored);
    setUser(usr);
    run(async () => {
      const first = await DiscoverDailyHelper.getFilters(usr.userId, usr.refreshToken);
      setGenreStatus(first.genreStatus || null);
      setTasteProfile(first.tasteProfile || null);
      apply(first);
      if (withPlaylists) {
        const pl = await DiscoverDailyHelper.getOwnPlaylists(usr.userId, usr.refreshToken);
        setPlaylists(pl.playlists);
        setPlaylistId(pl.playlistId);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const call = (name, ...args) => DiscoverDailyHelper[name](user.userId, user.refreshToken, ...args);

  // Filters: the local copy changes at once, the server copy a moment later.
  const saveFilters = async (patch) => {
    const next = { ...filtersRef.current, ...patch };
    filtersRef.current = next;
    setFilters(next);
    seq.current += 1;
    const mine = seq.current;
    setError('');
    try {
      const res = await call('updateFilters', next);
      if (mine === seq.current) apply(res);
      setMessage('Saved. Applies from the next update.');
    } catch (e) {
      setError(`Something went wrong: ${e.message}`);
    }
  };

  const setFeature = (patch) =>
    run(async () => {
      apply(await call('updateFeatures', { ...state.features, ...patch }));
    }, 'Saved.');

  const choosePlaylist = (id, profileId = 'main') =>
    run(async () => {
      const res = await call('setPlaylist', id || null, profileId);
      apply(res);
      if (profileId === 'main') setPlaylistId(res.playlistId);
    }, id ? 'Playlist chosen.' : 'A new playlist will be created on the next update.');

  const saveSourcing = (profileId, changes) =>
    run(async () => {
      apply(await call('updateSourcing', profileId, changes));
    }, 'Saved. Applies from the next update.');

  // which playlist is already written by what, so pickers can grey it out
  const usedByExcept = (profileId) => {
    const map = {};
    if (playlistId && profileId !== 'main') map[playlistId] = 'Discover Daily';
    const arch = state && state.archive && state.archive.playlistId;
    if (arch && profileId !== 'archive') map[arch] = 'Archive';
    ((state && state.extraPlaylists) || []).forEach((e) => {
      if (e.playlistId && e.id !== profileId) map[e.playlistId] = e.name;
    });
    return map;
  };

  return {
    user, state, filters, genreStatus, tasteProfile, playlists, playlistId,
    message, error, busy, setMessage, setError, apply, run, call,
    saveFilters, setFeature, choosePlaylist, saveSourcing, usedByExcept,
    features: (state && state.features) || {},
    ready: !!(state && filters),
  };
}
