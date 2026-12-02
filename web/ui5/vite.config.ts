import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    svelte(),
    {
      name: 'ui5-css-entry',
      apply: 'build',
      closeBundle() {
        const out = resolve(here, '../ui5-assets');
        const cssName = readdirSync(resolve(out, 'assets')).find((name) => name.endsWith('.css'));
        if (!cssName) return;
        const css = readFileSync(resolve(out, 'assets', cssName), 'utf8');
        const jsPath = resolve(out, 'main.js');
        const js = readFileSync(jsPath, 'utf8');
        if (js.includes('data-ui5')) return;
        const inject = `(()=>{const s=document.createElement('style');s.setAttribute('data-ui5','base');s.textContent=${JSON.stringify(css)};document.head.appendChild(s);})();\n`;
        writeFileSync(jsPath, inject + js);
      },
    },
  ],
  publicDir: false,
  build: {
    outDir: resolve(here, '../ui5-assets'),
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(here, 'src/main.ts'),
      output: {
        entryFileNames: 'main.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
