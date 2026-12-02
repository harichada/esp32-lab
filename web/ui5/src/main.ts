import { mount } from 'svelte';
import './styles/base.css';
import App from './App.svelte';
import { app, bindBridge } from './lib/bridge';
import { flags } from './lib/flags';
import { navigate, startRouter } from './lib/router';
import { initTheme, setTheme, theme } from './lib/theme';

initTheme();

const api = { flags, theme, setTheme, app, navigate };
(window as unknown as { __UI5?: unknown }).__UI5 = api;

function boot() {
  if (!document.body || document.getElementById('ui5-top')) return;
  bindBridge();
  startRouter();
  const host = document.createElement('div');
  host.id = 'ui5-root';
  document.body.insertBefore(host, document.body.firstChild);
  mount(App, { target: host });
}

if (document.body) boot();
else document.addEventListener('DOMContentLoaded', boot);

document.addEventListener('click', (event) => {
  const target = event.target;
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!el || !el.closest('#bTheme')) return;
  const next = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  setTheme(next);
});
