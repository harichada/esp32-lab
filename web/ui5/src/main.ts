import './styles/base.css';
import { app } from './lib/bridge';
import { flags } from './lib/flags';
import { initTheme, setTheme, theme } from './lib/theme';

initTheme();

const api = { flags, theme, setTheme, app };
(window as unknown as { __UI5?: unknown }).__UI5 = api;

const themeButton = document.getElementById('bTheme');
if (themeButton) {
  themeButton.addEventListener('click', () => {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    setTheme(current);
  });
}
