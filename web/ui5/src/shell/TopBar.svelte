<script lang="ts">
  import { onMount } from 'svelte';
  import type { Phase } from '../lib/bridge';
  import { href } from '../lib/router';
  import RunPill from './RunPill.svelte';

  let {
    title = '',
    mode = 'pro',
    readOnly = false,
    save = 'saved',
    phase = 'idle',
    detail = '',
    cached = false,
    onRun,
    onStop,
    onSave,
    onShare,
    onMode,
    onRename,
    onHome,
  }: {
    title?: string;
    mode?: 'learn' | 'pro';
    readOnly?: boolean;
    save?: 'saved' | 'saving' | 'unsaved';
    phase?: Phase;
    detail?: string;
    cached?: boolean;
    onRun?: () => void;
    onStop?: () => void;
    onSave?: () => void;
    onShare?: () => void;
    onMode?: (mode: 'learn' | 'pro') => void;
    onRename?: (name: string) => void;
    onHome?: () => void;
  } = $props();

  let draft = $state('');
  let editing = $state(false);
  let toolsOpen = $state(false);

  $effect(() => {
    if (!editing) draft = title;
  });

  const chip = $derived(save === 'saving' ? 'Saving…' : save === 'unsaved' ? 'Unsaved' : 'Saved');

  function commit() {
    editing = false;
    onRename?.(draft);
  }

  function homeClick(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onHome?.();
  }

  function press(event: KeyboardEvent, run: () => void) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    run();
  }

  function placeTools() {
    const btn = document.getElementById('ui5-tools');
    const panel = document.getElementById('ui5-tools-panel');
    const bar = document.getElementById('ui5-top');
    if (!btn || !panel) return;
    const box = btn.getBoundingClientRect();
    const floor = bar ? bar.getBoundingClientRect().bottom : box.bottom;
    panel.style.top = Math.round(Math.max(box.bottom, floor) + 4) + 'px';
    panel.style.left = Math.max(8, Math.round(box.left)) + 'px';
  }

  function toggleTools() {
    placeTools();
    toolsOpen = !toolsOpen;
  }

  onMount(() => {
    const theme = document.getElementById('bTheme');
    const slot = document.getElementById('ui5-theme-slot');
    if (theme && slot && theme.parentElement !== slot) slot.appendChild(theme);
    const tools = document.querySelector('header#top .tb');
    const panel = document.getElementById('ui5-tools-panel');
    if (tools && panel && tools.parentElement !== panel) panel.appendChild(tools);
    const proj = document.getElementById('tbProj');
    const fold = document.getElementById('tbFold');
    const more = document.getElementById('bMore');
    const menu = document.getElementById('tbMore');
    const keepProjects = () => {
      if (proj && fold && more && proj.parentElement !== fold) fold.insertBefore(proj, more);
    };
    keepProjects();
    const projWatch = new MutationObserver(keepProjects);
    if (menu) projWatch.observe(menu, { childList: true });
    const close = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (document.getElementById('ui5-tools')?.contains(target)) return;
      if (document.getElementById('ui5-tools-panel')?.contains(target)) return;
      toolsOpen = false;
    };
    document.addEventListener('click', close);
    window.addEventListener('resize', placeTools);
    return () => {
      projWatch.disconnect();
      document.removeEventListener('click', close);
      window.removeEventListener('resize', placeTools);
    };
  });
</script>

<div class="bar">
  <a id="ui5-logo" class="logo" href={href('/')} onclick={homeClick}>
    <span class="full">Open Source Box Lab</span>
    <span class="short">Box Lab</span>
  </a>
  <input
    id="ui5-name"
    class="name"
    aria-label="Project name"
    bind:value={draft}
    readonly={readOnly}
    aria-readonly={readOnly}
    onfocus={() => (editing = true)}
    onblur={commit}
    onkeydown={(event) => {
      if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
      if (event.key === 'Escape') {
        draft = title;
        (event.currentTarget as HTMLInputElement).blur();
      }
    }}
  />
  <span id="ui5-tools" class="cmd" role="button" tabindex="0" aria-expanded={toolsOpen} aria-controls="ui5-tools-panel" onclick={toggleTools} onkeydown={(event) => press(event, toggleTools)}>
    Tools
  </span>
  <div id="ui5-tools-panel" class="tools" hidden={!toolsOpen}></div>
  <span id="ui5-save" class="cmd" role="button" tabindex="0" data-save={save} onclick={() => onSave?.()} onkeydown={(event) => press(event, () => onSave?.())}>{chip}</span>
  <RunPill {phase} {detail} {cached} onRun={onRun} onStop={onStop} />
  <span id="ui5-share" class="cmd" role="button" tabindex="0" onclick={() => onShare?.()} onkeydown={(event) => press(event, () => onShare?.())}>Share</span>
  <span
    id="ui5-mode"
    class="cmd"
    role="button"
    tabindex="0"
    aria-pressed={mode === 'learn'}
    aria-label={mode === 'learn' ? 'Learn mode' : 'Pro mode'}
    onclick={() => onMode?.(mode === 'learn' ? 'pro' : 'learn')}
    onkeydown={(event) => press(event, () => onMode?.(mode === 'learn' ? 'pro' : 'learn'))}
  >{mode === 'learn' ? 'Learn' : 'Pro'}</span>
  <span id="ui5-theme-slot"></span>
  <span id="ui5-avatar" class="cmd" role="button" tabindex="0" aria-label="Account">You</span>
</div>

<style>
  .bar {
    position: absolute;
    inset: 0;
    height: var(--space-topbar);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    background: var(--card);
    color: var(--ink);
    border-bottom: 1px solid var(--line);
    box-shadow: var(--e1);
    font-family: var(--font-ui);
    overflow: visible;
  }
  .logo {
    flex: 0 0 auto;
    flex-shrink: 0;
    width: max-content;
    height: auto;
    min-width: max-content;
    max-width: none;
    overflow: visible;
    white-space: nowrap;
    color: var(--ink);
    background: none;
    box-shadow: none;
    border-radius: 0;
    text-decoration: none;
    font-family: Newsreader, var(--font-ui);
    font-weight: 650;
    font-size: 18px;
    line-height: 1;
    letter-spacing: -0.02em;
    min-height: 36px;
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
  }
  .full, .short { white-space: nowrap; }
  .short { display: none; }
  .name {
    flex: 1 1 auto;
    min-width: 0;
    height: 36px;
    border: 1px solid transparent;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink);
    font: 600 15px/1 var(--font-ui);
    padding: 0 8px;
  }
  .name:hover, .name:focus { border-color: var(--line); background: var(--raised); }
  .cmd, :global(#ui5-theme-slot button) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    min-height: 36px;
    min-width: 36px;
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
    font: 600 13px/1 var(--font-ui);
    padding: 0 10px;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
  }
  #ui5-save[data-save='unsaved'] { color: var(--st-warn); }
  #ui5-save[data-save='saving'] { color: var(--ink2); }
  #ui5-avatar {
    border-radius: var(--r-pill);
    background: var(--accent-fill);
    color: var(--on-accent);
    border-color: transparent;
  }
  .tools {
    position: fixed;
    top: 60px;
    left: 8px;
    z-index: 80;
    min-width: 240px;
    max-width: min(420px, calc(100vw - 16px));
    padding: 8px;
    overflow: visible;
    background: var(--card);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    box-shadow: var(--e2);
  }
  .tools[hidden] { display: none !important; }
  @media (max-width: 600px) {
    .full { display: none; }
    .short { display: inline; }
    .logo { font-size: 16px; }
  }
  @media (max-width: 640px) {
    .bar { height: 52px; gap: 2px; padding: 0 4px; }
    .cmd, .name, .logo, :global(#ui5-theme-slot button) {
      min-height: 44px;
      min-width: 44px;
    }
    .cmd { padding: 0 6px; }
    #ui5-tools, #ui5-theme-slot { display: none; }
    .name { flex: 1 1 0; min-width: 44px; width: auto; padding: 0 4px; }
    .logo { min-width: max-content; }
  }
</style>
