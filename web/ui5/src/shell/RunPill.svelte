<script lang="ts">
  import type { Phase } from '../lib/bridge';

  let {
    phase = 'idle',
    detail = '',
    cached = false,
    elapsedMs = 0,
    onRun,
    onStop,
  }: {
    phase?: Phase;
    detail?: string;
    cached?: boolean;
    elapsedMs?: number;
    onRun?: () => void;
    onStop?: () => void;
  } = $props();

  let shown = $state(0);

  $effect(() => {
    const active = phase === 'queued' || phase === 'building' || phase === 'running' || phase === 'reconnecting';
    if (!active) {
      shown = 0;
      return;
    }
    const started = performance.now() - (elapsedMs || 0);
    shown = elapsedMs || 0;
    const id = window.setInterval(() => {
      shown = performance.now() - started;
    }, 250);
    return () => window.clearInterval(id);
  });

  const seconds = $derived(Math.max(0, Math.floor(shown / 1000)));
  const stage = $derived(detail || (phase === 'queued' ? 'Queued' : phase === 'building' ? 'Building…' : phase === 'reconnecting' ? 'Reconnecting…' : 'Running'));
  const busy = $derived(phase === 'queued' || phase === 'building' || phase === 'running' || phase === 'reconnecting');

  function activate(event: KeyboardEvent, run: () => void) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    run();
  }
</script>

<div class="pill" data-phase={phase} aria-live="polite">
  {#if phase === 'failed'}
    <span class="fail">Failed</span>
  {/if}
  {#if !busy}
    <span id="ui5-run" class="go" role="button" tabindex="0" title="Run (Ctrl+Enter)" aria-keyshortcuts="Control+Enter" onclick={() => onRun?.()} onkeydown={(event) => activate(event, () => onRun?.())}>
      Run <span class="hint">Ctrl+Enter</span>
    </span>
  {:else}
    {#if phase === 'running'}
      <span class="live" aria-hidden="true"></span>
    {:else if phase !== 'reconnecting'}
      <span class="spin" aria-hidden="true"></span>
    {/if}
    <span class="stage">{stage}</span>
    <span class="elapsed">{seconds}s</span>
    {#if cached}<span class="cached">Cached</span>{/if}
    <span id="ui5-stop" class="go" role="button" tabindex="0" onclick={() => onStop?.()} onkeydown={(event) => activate(event, () => onStop?.())}>Stop</span>
  {/if}
</div>

<style>
  .pill {
    display: flex;
    align-items: center;
    flex: 0 0 auto;
    gap: 6px;
    min-height: 36px;
    padding: 2px;
    border-radius: var(--r-pill);
    background: var(--raised);
    color: var(--ink);
    font-family: var(--font-ui);
  }
  .go {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    min-width: 36px;
    border: 0;
    border-radius: var(--r-pill);
    padding: 0 12px;
    background-color: var(--accent-fill) !important;
    color: var(--on-accent) !important;
    -webkit-text-fill-color: var(--on-accent) !important;
    font: 600 14px/1 var(--font-ui);
    cursor: pointer;
    user-select: none;
  }
  .hint {
    background-color: var(--accent-fill);
    color: var(--on-accent);
    font: 600 12px/1 var(--font-mono);
  }
  #ui5-stop {
    background-color: var(--raised) !important;
    color: var(--ink) !important;
    -webkit-text-fill-color: var(--ink) !important;
    border: 1px solid var(--line);
  }
  .hint { letter-spacing: 0; }
  .stage, .elapsed, .fail, .cached {
    font: 600 13px/1 var(--font-ui);
    color: var(--ink);
    white-space: nowrap;
  }
  .elapsed { color: var(--ink2); font-family: var(--font-mono); }
  .cached {
    border-radius: var(--r-pill);
    padding: 4px 8px;
    background: var(--st-ok-bg);
    color: var(--st-ok);
  }
  .fail { color: var(--st-err); padding-left: 8px; }
  .live {
    width: 8px;
    height: 8px;
    margin-left: 8px;
    border-radius: 50%;
    background: var(--st-ok);
    color: var(--st-ok);
    box-shadow: var(--glow-live);
  }
  .spin {
    width: 14px;
    height: 14px;
    margin-left: 8px;
    border-radius: 50%;
    border: 2px solid var(--line);
    border-top-color: var(--accent);
    animation: ui5spin 0.8s linear infinite;
  }
  @keyframes ui5spin { to { transform: rotate(360deg); } }
  @media (max-width: 600px) {
    .hint, .elapsed { display: none; }
    .go { min-height: 44px; min-width: 44px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .spin { animation: none; }
  }
</style>
