import { writable } from 'svelte/store';
import { metaOn } from './flags';
import { cleanPath, hashToRest, joinPath, parseRest, splitPath, type Route } from './paths.js';

export const route = writable<Route>({ name: 'home', params: {} });
export const mode = writable<'learn' | 'pro'>('pro');
export const notice = writable('');

const UNKNOWN = "That page doesn't exist.";
const MODE_KEY = 'osb.mode';

let base = '';
let booted = false;

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };

function box(): Store {
  const wrapped = (window as unknown as { clStorage?: { local: Store } }).clStorage;
  return wrapped?.local || localStorage;
}

export function currentBase(): string {
  return base;
}

export function href(rest: string): string {
  const path = rest.startsWith('/') ? rest : '/' + rest;
  return joinPath(base, path) + (typeof location !== 'undefined' ? location.search : '');
}

export function notify(message: string) {
  notice.set('');
  notice.set(message);
}

function rememberMode(next: 'learn' | 'pro') {
  mode.set(next);
  try {
    box().setItem(MODE_KEY, next);
  } catch {
    /* storage off */
  }
}

function storedMode(): 'learn' | 'pro' {
  try {
    const value = box().getItem(MODE_KEY);
    if (value === 'learn' || value === 'pro') return value;
  } catch {
    /* storage off */
  }
  return 'pro';
}

function restFor(pathname: string): string {
  const path = cleanPath(pathname);
  if (!base) return path;
  if (path === base) return '/';
  if (path.startsWith(base + '/')) return path.slice(base.length) || '/';
  return path;
}

export function applyLocation() {
  const next = parseRest(restFor(location.pathname));
  if (next.name === 'unknown') {
    notify(UNKNOWN);
    const home = (joinPath(base, '/') || '/') + location.search;
    history.replaceState({ ui5: true }, '', home);
    route.set({ name: 'home', params: {} });
    return;
  }
  route.set(next);
  if (next.name === 'learn') rememberMode('learn');
  else if (next.name === 'lab') rememberMode('pro');
}

export function navigate(rest: string) {
  const path = rest.startsWith('/') ? rest : '/' + rest;
  const next = parseRest(path);
  if (next.name === 'unknown') {
    notify(UNKNOWN);
    const home = (joinPath(base, '/') || '/') + location.search;
    if (cleanPath(location.pathname) !== cleanPath(home.split('?')[0])) {
      history.pushState({ ui5: true }, '', home);
    }
    route.set({ name: 'home', params: {} });
    return;
  }
  history.pushState({ ui5: true }, '', joinPath(base, path) + location.search);
  applyLocation();
}

export function setMode(next: 'learn' | 'pro') {
  rememberMode(next);
  const dest = next === 'learn' ? '/learn' : '/lab';
  const here = parseRest(restFor(location.pathname));
  if (here.name === next || (next === 'pro' && here.name === 'lab')) return;
  navigate(dest);
}

export function startRouter() {
  if (booted) return;
  booted = true;
  rememberMode(storedMode());
  const hashRest = metaOn('cleanpaths') ? hashToRest(location.hash) : null;
  base = splitPath(location.pathname).base;
  if (hashRest) {
    history.replaceState({ ui5: true }, '', joinPath(base, hashRest) + location.search);
  }
  applyLocation();
  window.addEventListener('popstate', () => {
    applyLocation();
    window.dispatchEvent(new Event('ui5-pop'));
  });
}
