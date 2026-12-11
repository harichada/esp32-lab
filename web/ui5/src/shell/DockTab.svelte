<script lang="ts">
  let {
    id,
    label,
    badge = '',
    active = false,
    onPick,
  }: {
    id: string;
    label: string;
    badge?: string;
    active?: boolean;
    onPick?: (id: string) => void;
  } = $props();
</script>

<div
  role="tab"
  class:on={active}
  data-tab={id}
  aria-selected={active}
  aria-controls={'tab-' + id}
  tabindex={active ? 0 : -1}
  onclick={() => onPick?.(id)}
  onkeydown={(event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onPick?.(id);
  }}
>
  {label}
  {#if badge}<span class="badge">{badge}</span>{/if}
</div>

<style>
  div {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    min-width: 36px;
    border: 0;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink2);
    -webkit-text-fill-color: currentColor;
    font: 600 13px/1 var(--font-ui);
    padding: 0 10px;
    cursor: pointer;
    user-select: none;
  }
  div.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--e1);
  }
  .badge {
    margin-left: 6px;
    border-radius: var(--r-pill);
    background: var(--accent-fill);
    color: var(--on-accent);
    padding: 1px 6px;
    font: 600 11px/1.4 var(--font-mono);
  }
  @media (max-width: 640px) {
    div { min-height: 44px; min-width: 44px; }
  }
</style>
