import { writable } from 'svelte/store';
import { rewriteRunUrl } from './paths.js';

export type Phase = 'idle' | 'queued' | 'building' | 'running' | 'reconnecting' | 'failed';

export type LabApp = {
  proj?: { id?: string; name?: string; code?: string };
  sim?: unknown;
  editor?: unknown;
  schematic?: unknown;
  view3d?: unknown;
  run?: unknown;
  netlog?: unknown;
  irFrames?: unknown[];
  serialText?: string;
  compilePhase?: string;
  saveState?: string;
  readOnly?: boolean;
  startRun?: () => void;
  onPhase?: (phase: string, detail?: string) => void;
  cmd?: { stop?: () => void; save?: () => void; toast?: (message: string) => void };
};

const PHASES = new Set(['idle', 'queued', 'building', 'running', 'reconnecting', 'failed']);

export const compilePhase = writable<Phase>('idle');
export const phaseDetail = writable('');
export const cachedBuild = writable(false);
export const projectName = writable('');
export const saveState = writable<'saved' | 'saving' | 'unsaved'>('saved');
export const readOnly = writable(false);
export const statusText = writable('');

export function asPhase(value: string | undefined): Phase {
  if (value && PHASES.has(value)) return value as Phase;
  return 'idle';
}

export function getApp(): LabApp | undefined {
  return (window as unknown as { app?: LabApp }).app;
}

export function app(): LabApp | undefined {
  return getApp();
}

function statusNode(): { text: string; failed: boolean; reconnecting: boolean; running: boolean } {
  const text = document.querySelector('#stText')?.textContent || '';
  const dot = document.querySelector('#stDot');
  const failed = !!dot && dot.classList.contains('err');
  return {
    text,
    failed,
    reconnecting: document.body.classList.contains('reconnecting'),
    running: document.body.classList.contains('running'),
  };
}

export function syncFromApp() {
  const live = getApp();
  if (!live) return;
  const status = statusNode();
  statusText.set(status.text);
  projectName.set(live.proj?.name || '');
  readOnly.set(!!live.readOnly);
  if (live.saveState === 'unsaved') saveState.set('unsaved');
  else if (live.saveState === 'saving') saveState.set('saving');
  else saveState.set('saved');
  const blob = (document.querySelector('#buildLog')?.textContent || '') + (live.serialText || '');
  if (/cached/i.test(blob)) cachedBuild.set(true);
  let phase = asPhase(live.compilePhase);
  if (status.reconnecting) phase = 'reconnecting';
  else if (phase === 'idle' && status.failed && !status.running) phase = 'failed';
  else if (phase === 'idle' && status.running) phase = 'running';
  compilePhase.set(phase);
  if (status.text) phaseDetail.set(status.text);
}

export function run() {
  getApp()?.startRun?.();
}

export function stop() {
  getApp()?.cmd?.stop?.();
}

export function save() {
  const live = getApp();
  saveState.set('saving');
  try {
    live?.cmd?.save?.();
  } finally {
    window.setTimeout(syncFromApp, 180);
  }
}

export function renameProject(name: string) {
  const live = getApp();
  const next = name.trim();
  if (!live?.proj || live.readOnly || !next || next === live.proj.name) return;
  live.proj.name = next;
  const title = document.getElementById('projTitle');
  if (title) title.textContent = next;
  live.saveState = 'unsaved';
  projectName.set(next);
  saveState.set('unsaved');
  window.dispatchEvent(new CustomEvent('projectchange'));
}

function patchRunSocket() {
  const Orig = window.WebSocket;
  if ((Orig as unknown as { __ui5?: boolean }).__ui5) return;
  function Wrapped(this: WebSocket, url: string | URL, protocols?: string | string[]) {
    const next = rewriteRunUrl(String(url));
    const socket = protocols === undefined ? new Orig(next) : new Orig(next, protocols);
    return socket;
  }
  Wrapped.prototype = Orig.prototype;
  Object.setPrototypeOf(Wrapped, Orig);
  (Wrapped as unknown as { __ui5?: boolean }).__ui5 = true;
  window.WebSocket = Wrapped as unknown as typeof WebSocket;
}

export function bindBridge() {
  patchRunSocket();
  const live = getApp();
  if (live) {
    live.onPhase = (phase: string, detail?: string) => {
      compilePhase.set(asPhase(phase));
      if (detail) phaseDetail.set(detail);
      if (phase === 'running') {
        const log = (document.querySelector('#buildLog')?.textContent || '') + '\n' + (document.querySelector('#serial')?.textContent || '');
        if (/cached/i.test(log)) cachedBuild.set(true);
      } else if (phase === 'idle' || phase === 'queued' || phase === 'building') {
        cachedBuild.set(false);
      }
      syncFromApp();
    };
  }
  window.addEventListener('projectchange', syncFromApp);
  const status = document.querySelector('#stText');
  const observer = status
    ? new MutationObserver(() => syncFromApp())
    : null;
  observer?.observe(status as Node, { childList: true, characterData: true, subtree: true });
  const timer = window.setInterval(syncFromApp, 400);
  syncFromApp();
  return () => {
    window.clearInterval(timer);
    observer?.disconnect();
    window.removeEventListener('projectchange', syncFromApp);
    const current = getApp();
    if (current) current.onPhase = undefined;
  };
}
