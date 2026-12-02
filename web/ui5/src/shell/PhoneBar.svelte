<script lang="ts">
  import { onMount } from 'svelte';
  import { navigate } from '../lib/router';
  import Sheet from './Sheet.svelte';

  type Item = 'lab' | 'code' | 'parts' | 'observe' | 'more';

  let open = $state(false);
  let item = $state<Item>('lab');
  let snap = $state<'peek' | 'full'>('peek');
  let pushed = false;
  let ignorePop = false;
  const titles: Record<Item, string> = {
    lab: 'Lab',
    code: 'Code',
    parts: 'Parts',
    observe: 'Observe',
    more: 'More',
  };

  function selectTab(id: string) {
    const ui = (window as unknown as { UI?: { selectDockTab?: (name: string) => string } }).UI;
    ui?.selectDockTab?.(id);
  }

  const homes = new Map<HTMLElement, { parent: Node; next: Node | null }>();

  function restore(el: HTMLElement | null) {
    if (!el) return;
    el.classList.remove('ui5-in-sheet');
    const home = homes.get(el);
    if (!home || !home.parent.isConnected || el.parentElement === home.parent) return;
    const next = home.next;
    home.parent.insertBefore(el, next && next.parentNode === home.parent ? next : null);
  }

  function place(el: HTMLElement | null, slot: HTMLElement | null) {
    if (!el || !slot) return;
    if (!homes.has(el)) homes.set(el, { parent: el.parentNode || document.body, next: el.nextSibling });
    el.classList.add('ui5-in-sheet');
    slot.appendChild(el);
  }

  function fill() {
    const slot = document.getElementById('ui5-sheet-body');
    const dock = document.getElementById('dock');
    const palette = document.getElementById('palette');
    const tools = document.querySelector('.tb') as HTMLElement | null;
    restore(dock);
    restore(palette);
    const panel = document.getElementById('ui5-tools-panel');
    if (tools && panel && item !== 'more' && tools.parentElement !== panel) panel.appendChild(tools);
    if (item !== 'more') {
      const theme = document.getElementById('bTheme');
      const slot = document.getElementById('ui5-theme-slot');
      if (theme && slot && theme.parentElement !== slot) slot.appendChild(theme);
    }
    if (!open || !slot) return;
    if (item === 'code') {
      selectTab('code');
      place(dock, slot);
    } else if (item === 'observe') {
      selectTab('serial');
      place(dock, slot);
    } else if (item === 'more') {
      if (tools) {
        if (!tools.dataset.ui5Parent) tools.dataset.ui5Parent = 'ui5-tools-panel';
        slot.appendChild(tools);
      }
      const theme = document.getElementById('bTheme');
      if (theme && theme.parentElement !== tools) slot.appendChild(theme);
    } else if (item === 'parts') {
      place(palette, slot);
    }
  }

  function parkTools() {
    const tools = document.querySelector('.tb') as HTMLElement | null;
    const panel = document.getElementById('ui5-tools-panel');
    if (tools && panel && tools.parentElement !== panel) panel.appendChild(tools);
    const theme = document.getElementById('bTheme');
    const slot = document.getElementById('ui5-theme-slot');
    if (theme && slot && theme.parentElement !== slot) slot.appendChild(theme);
  }

  function closeSheet() {
    restore(document.getElementById('dock'));
    restore(document.getElementById('palette'));
    parkTools();
    open = false;
    if (pushed) {
      pushed = false;
      ignorePop = true;
      history.back();
    }
  }

  function choose(next: Item) {
    if (next === 'lab') {
      pushed = false;
      restore(document.getElementById('dock'));
      restore(document.getElementById('palette'));
      parkTools();
      open = false;
      navigate('/lab');
      return;
    }
    if (open && item === next) {
      closeSheet();
      return;
    }
    item = next;
    snap = next === 'code' || next === 'more' ? 'full' : 'peek';
    if (!open) {
      history.pushState({ ui5: true, sheet: next }, '', location.href);
      pushed = true;
    }
    open = true;
    queueMicrotask(fill);
  }

  $effect(() => {
    if (open) queueMicrotask(fill);
  });

  onMount(() => {
    const onPop = () => {
      if (ignorePop) {
        ignorePop = false;
        return;
      }
      if (open) {
        pushed = false;
        restore(document.getElementById('dock'));
        restore(document.getElementById('palette'));
        parkTools();
        open = false;
      }
    };
    window.addEventListener('ui5-pop', onPop);
    return () => window.removeEventListener('ui5-pop', onPop);
  });
</script>

<nav id="ui5-phone" aria-label="Phone">
  {#each ['lab', 'code', 'parts', 'observe', 'more'] as id (id)}
    <button type="button" data-phone={id} aria-current={open && item === id ? 'page' : undefined} onclick={() => choose(id as Item)}>
      {titles[id as Item]}
    </button>
  {/each}
</nav>

<Sheet {open} {snap} title={titles[item]} onClose={closeSheet} onSnap={(next) => (snap = next)} />

<style>
  nav {
    display: none;
  }
  @media (max-width: 640px) {
    nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 46;
      pointer-events: auto;
      height: var(--space-bottomBarPhone);
      display: flex;
      align-items: stretch;
      background: var(--card);
      color: var(--ink);
      border-top: 1px solid var(--line);
      box-shadow: var(--e2);
      padding-bottom: env(safe-area-inset-bottom);
    }
    button {
      flex: 1 1 0;
      min-width: 44px;
      min-height: 44px;
      border: 0;
      background: transparent;
      color: var(--ink2);
      font: 600 12px/1.1 var(--font-ui);
      padding: 4px 2px;
    }
    button[aria-current='page'] { color: var(--accent); }
  }
</style>
