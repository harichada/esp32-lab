import './styles/base.css';
import { app } from './lib/bridge';
import { flags } from './lib/flags';
import { initTheme, setTheme, theme } from './lib/theme';

initTheme();

const api = { flags, theme, setTheme, app };
(window as unknown as { __UI5?: unknown }).__UI5 = api;

document.addEventListener('click', (event) => {
  const target = event.target;
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!el || !el.closest('#bTheme')) return;
  const next = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  setTheme(next);
});
