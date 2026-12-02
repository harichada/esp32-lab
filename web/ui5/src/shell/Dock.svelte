<script lang="ts">
  import { onMount } from 'svelte';
  import DockTab from './DockTab.svelte';

  type Tab = { id: string; label: string; badge?: string };
  type Group = { id: 'program' | 'observe' | 'system'; label: string; tabs: Tab[] };

  const GROUPS: Group[] = [
    { id: 'program', label: 'Program', tabs: [
      { id: 'code', label: 'Code' },
      { id: 'build', label: 'Build log' },
    ] },
    { id: 'observe', label: 'Observe', tabs: [
      { id: 'serial', label: 'Serial' },
      { id: 'scope', label: 'Scope' },
      { id: 'net', label: 'Network' },
      { id: 'dev', label: 'Devices' },
    ] },
    { id: 'system', label: 'System', tabs: [
      { id: 'bom', label: 'Parts list' },
      { id: 'about', label: 'About' },
    ] },
  ];

  let { groups = GROUPS, active = 'code' }: { groups?: Group[]; active?: string } = $props();

  let current = $state('code');
  let collapsed = $state(false);
  const DOCK_KEY = 'osb.dock';

  type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };
  function box(): Store {
    const wrapped = (window as unknown as { clStorage?: { local: Store } }).clStorage;
    return wrapped?.local || localStorage;
  }

  function limits() {
    const max = Math.round(window.innerHeight * 0.7);
    return { min: 160, max: Math.max(160, max) };
  }

  function apply(height: number, fold: boolean) {
    const { min, max } = limits();
    const next = Math.min(max, Math.max(min, Math.round(height)));
    collapsed = fold;
    document.documentElement.style.setProperty('--ui5-dock-h', (fold ? 120 : next) + 'px');
    try {
      box().setItem(DOCK_KEY, JSON.stringify({ h: next, collapsed: fold }));
    } catch {
      /* storage off */
    }
    return next;
  }

  function pick(id: string) {
    current = id;
    const ui = (window as unknown as { UI?: { selectDockTab?: (name: string) => string } }).UI;
    const chosen = ui?.selectDockTab?.(id);
    if (chosen) current = chosen;
    if (collapsed) apply(readHeight(), false);
  }

  function readHeight() {
    try {
      const raw = box().getItem(DOCK_KEY);
      const data = raw ? JSON.parse(raw) as { h?: number } : null;
      if (data && typeof data.h === 'number') return data.h;
    } catch {
      /* ignore */
    }
    return 280;
  }

  function onKey(event: KeyboardEvent) {
    const tabs = groups.flatMap((group) => group.tabs);
    const index = tabs.findIndex((tab) => tab.id === current);
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(index + step + tabs.length) % tabs.length];
    pick(next.id);
    const button = document.querySelector('#ui5-dockhead button[data-tab="' + next.id + '"]') as HTMLButtonElement | null;
    button?.focus();
  }

  function unhideTabs() {
    // setProject hides the first [data-tab=dev] when a board has no devices.
    // The original buttons stay in #tabs, which this shell hides, and the
    // dock still needs every panel reachable.
    document.querySelectorAll('#tabs [data-tab], #ui5-dockhead [data-tab]').forEach((node) => {
      if (node instanceof HTMLElement) node.style.display = '';
    });
  }

  onMount(() => {
    const dock = document.getElementById('dock');
    if (dock && !document.getElementById('ui5-slot')) {
      const slot = document.createElement('div');
      slot.id = 'ui5-slot';
      slot.className = 'ui5-slot';
      dock.appendChild(slot);
      const ids = groups.flatMap((group) => group.tabs.map((tab) => 'tab-' + tab.id));
      for (const id of ids) {
        const panel = document.getElementById(id);
        if (panel) slot.appendChild(panel);
      }
    }
    const head = document.getElementById('ui5-dockhead');
    // After #tabs, so the lab's querySelector('[data-tab=dev]') still hits the original button.
    if (dock && head && head.parentElement !== dock) dock.appendChild(head);
    const hideDock = document.querySelector('#tabs [data-collapse="dock"]');
    if (hideDock instanceof HTMLElement && head && hideDock.parentElement !== head) head.appendChild(hideDock);
    const reopen = document.querySelector('.reopen');
    if (reopen && reopen.parentElement !== document.body) document.body.appendChild(reopen);
    unhideTabs();
    window.addEventListener('projectchange', unhideTabs);
    let stored = 280;
    let fold = false;
    try {
      const raw = box().getItem(DOCK_KEY);
      const data = raw ? JSON.parse(raw) as { h?: number; collapsed?: boolean } : null;
      if (data && typeof data.h === 'number') stored = data.h;
      fold = !!(data && data.collapsed);
    } catch {
      /* ignore */
    }
    current = active || current;
    apply(stored, fold);
    const on = document.querySelector('#dock .tab.on');
    if (on && on.id.startsWith('tab-')) current = on.id.slice(4);
    const watch = new MutationObserver(() => {
      const tab = document.querySelector('#dock .tab.on');
      if (tab && tab.id.startsWith('tab-')) current = tab.id.slice(4);
    });
    if (dock) watch.observe(dock, { attributes: true, subtree: true, attributeFilter: ['class'] });
    return () => {
      watch.disconnect();
      window.removeEventListener('projectchange', unhideTabs);
    };
  });

  function drag(event: PointerEvent) {
    if (event.button !== 0) return;
    const handle = event.currentTarget as HTMLElement;
    const startY = event.clientY;
    const start = collapsed ? 120 : readHeight();
    handle.setPointerCapture(event.pointerId);
    const move = (ev: PointerEvent) => {
      const next = start + (startY - ev.clientY);
      apply(next < 120 ? 160 : next, false);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
  }
</script>

<div id="ui5-dockhead" class:collapsed role="region" aria-label="Bottom dock">
  <button
    type="button"
    class="grip"
    aria-label="Resize panels"
    onpointerdown={drag}
    onkeydown={(event) => {
      const height = readHeight();
      if (event.key === 'ArrowUp') apply(height + 24, false);
      if (event.key === 'ArrowDown') apply(height - 24, false);
      if (event.key === 'Home') apply(height, true);
      if (event.key === 'End') apply(limits().max, false);
    }}
  ></button>
  <div class="groups" role="tablist" tabindex="-1" aria-label="Panels" onkeydown={onKey}>
    {#each groups as group (group.id)}
      <div class="group" data-group={group.id}>
        <span class="glabel">{group.label}</span>
        {#each group.tabs as tab (tab.id)}
          <DockTab id={tab.id} label={tab.label} badge={tab.badge || ''} active={current === tab.id} onPick={pick} />
        {/each}
      </div>
    {/each}
  </div>
  <span id="ui5-dock-collapse" role="button" tabindex="0" aria-pressed={collapsed} onclick={() => apply(readHeight(), !collapsed)} onkeydown={(event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    apply(readHeight(), !collapsed);
  }}>
    {collapsed ? 'Expand' : 'Collapse'}
  </span>
</div>

<style>
  #ui5-dockhead {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    min-height: 72px;
    height: auto;
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    padding: 16px 8px 6px;
    background: var(--card);
    color: var(--ink);
    border-bottom: 1px solid var(--line);
    font-family: var(--font-ui);
    z-index: 2;
  }
  .grip {
    position: absolute;
    top: -12px;
    left: 0;
    right: 0;
    height: 24px;
    min-height: 24px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: ns-resize;
  }
  .groups {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: nowrap;
    min-width: 0;
    max-width: 100%;
    gap: 8px;
    overflow-x: auto;
  }
  .group {
    display: flex;
    flex: none;
    flex-wrap: nowrap;
    align-items: center;
    gap: 2px;
    padding-right: 8px;
    border-right: 1px solid var(--line);
  }
  .group:last-child { border-right: 0; }
  .glabel {
    font: 700 11px/1 var(--font-ui);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink2);
    padding: 0 6px;
  }
  #ui5-dock-collapse {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    min-height: 36px;
    min-width: 36px;
    cursor: pointer;
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
    font: 600 13px/1 var(--font-ui);
    padding: 0 10px;
  }
</style>
