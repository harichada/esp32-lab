<script lang="ts">
  import { notice } from '../lib/router';

  let text = $state('');
  let timer = 0;

  $effect(() => {
    const message = $notice;
    if (!message) return;
    text = message;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      text = '';
    }, 4200);
  });
</script>

{#if text}
  <div class="ui5-toast" role="status">{text}</div>
{/if}

<style>
  .ui5-toast {
    position: fixed;
    left: 50%;
    top: calc(var(--space-topbar) + 12px);
    transform: translateX(-50%);
    z-index: 70;
    pointer-events: auto;
    max-width: min(420px, calc(100vw - 24px));
    padding: 10px 14px;
    border-radius: var(--r-md);
    background: var(--ink);
    color: var(--paper);
    font: 600 14px/1.3 var(--font-ui);
    box-shadow: var(--e2);
  }
</style>
