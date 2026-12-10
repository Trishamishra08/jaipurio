import { useEffect, useState } from 'react';
import api from './api';
import { DEFAULT_HOME, mergeHomeSections } from '../data/homeSectionsDefaults';
import { readStored, writeStored } from './storedCache';

let cache = null; // this page load's answer from the server
let inflight = null;
// Last visit's settings: the page draws in its real order at once on a refresh.
const storedRaw = readStored('homePage');
const stored = storedRaw ? mergeHomeSections(storedRaw) : null;

/**
 * True once the real settings are known (this load or the last visit). Until then the
 * home page shows its skeleton instead of the built-in defaults, which would jump.
 */
export const isHomeReady = (home) => home !== DEFAULT_HOME;

/** Admin-managed home page settings: { sections: {key: cfg}, order: [keys] }, merged over defaults. */
export const useHomeSections = () => {
  const [home, setHome] = useState(cache || stored || DEFAULT_HOME);

  useEffect(() => {
    if (cache) return undefined;
    let mounted = true;
    if (!inflight) {
      inflight = api
        .get('/settings')
        .then((res) => {
          const raw = res.data?.data?.settings?.homePage;
          cache = mergeHomeSections(raw);
          if (raw) writeStored('homePage', raw);
          return cache;
        })
        // Server down: last visit's settings, else the defaults (a copy, so the page is "ready").
        .catch(() => stored || { ...DEFAULT_HOME })
        .finally(() => {
          inflight = null;
        });
    }
    inflight.then((cfg) => mounted && setHome(cfg));
    return () => {
      mounted = false;
    };
  }, []);

  return home;
};
