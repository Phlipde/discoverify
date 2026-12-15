import { createContext } from 'react';

// { open(track) } when the song card is enabled and available, else null.
const SongCardContext = createContext(null);
export default SongCardContext;
