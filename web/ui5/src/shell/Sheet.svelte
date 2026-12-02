<script lang="ts">
  let {
    open = false,
    snap = 'peek',
    title = '',
    onClose,
    onSnap,
  }: {
    open?: boolean;
    snap?: 'peek' | 'full';
    title?: string;
    onClose?: () => void;
    onSnap?: (snap: 'peek' | 'full') => void;
  } = $props();

  let dialog = $state<HTMLElement | null>(null);
  let previous: HTMLElement | null = null;

  const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

  function items() {
    if (!dialog) return [] as HTMLElement[];
    return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled') && el.tabIndex >= 0);
  }

  function trap(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose?.();
      return;
    }
    if (event.key !== 'Tab' || !dialog) return;
    const list = items();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  $effect(() => {
    if (!open || !dialog) return;
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const back = dialog.querySelector('button');
    back?.focus();
    return () => {
      if (previous && document.contains(previous)) previous.focus();
    };
  });

  function drag(event: PointerEvent) {
    if (event.button !== 0) return;
    const handle = event.currentTarget as HTMLElement;
    const startY = event.clientY;
    let delta = 0;
    handle.setPointerCapture(event.pointerId);
    if (dialog) dialog.style.transition = 'none';
    const move = (ev: PointerEvent) => {
      delta = ev.clientY - startY;
      if (dialog) dialog.style.transform = 'translateY(' + Math.max(-40, delta) + 'px)';
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      if (dialog) {
        dialog.style.transition = '';
        dialog.style.transform = '';
      }
      if (delta > 80) onClose?.();
      else if (delta < -50) onSnap?.('full');
      else if (delta > 40 && snap === 'full') onSnap?.('peek');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
  }
</script>

{#if open}
  <button type="button" class="scrim" aria-label="Close" onclick={() => onClose?.()}></button>
  <div
    id="ui5-sheet"
    bind:this={dialog}
    class="sheet"
    data-snap={snap}
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-labelledby="ui5-sheet-title"
    onkeydown={trap}
  >
    <div class="grab" aria-hidden="true" onpointerdown={drag}></div>
    <div class="row">
      <button type="button" onclick={() => onClose?.()}>Back</button>
      <h2 id="ui5-sheet-title">{title}</h2>
    </div>
    <div id="ui5-sheet-body" class="body"></div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 44;
    pointer-events: auto;
    border: 0;
    padding: 0;
    background: rgba(20, 16, 8, 0.28);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: var(--space-bottomBarPhone);
    z-index: 45;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    max-width: 100%;
    background: var(--card);
    color: var(--ink);
    border-top: 1px solid var(--line);
    border-radius: var(--r-md) var(--r-md) 0 0;
    box-shadow: var(--e2);
    overflow: hidden;
    transition: height var(--d-panel) var(--ease-out);
  }
  .sheet[data-snap='peek'] { height: 40%; }
  .sheet[data-snap='full'] { height: 92%; }
  .grab {
    flex: none;
    height: 44px;
    min-height: 44px;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
    cursor: grab;
  }
  .grab::before {
    content: '';
    width: 36px;
    height: 4px;
    border-radius: var(--r-pill);
    background: var(--line);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px 8px;
  }
  h2 {
    margin: 0;
    flex: 1;
    min-width: 0;
    font: 650 18px/1.2 var(--font-ui);
    color: var(--ink);
  }
  button {
    min-height: 44px;
    min-width: 44px;
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
    font: 600 14px/1 var(--font-ui);
    padding: 0 12px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet { transition: none; }
  }
</style>
