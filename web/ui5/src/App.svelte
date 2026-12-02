<script lang="ts">
  import './shell/shell.css';
  import TopBar from './shell/TopBar.svelte';
  import Dock from './shell/Dock.svelte';
  import PhoneBar from './shell/PhoneBar.svelte';
  import Toast from './shell/Toast.svelte';
  import {
    cachedBuild,
    compilePhase,
    phaseDetail,
    projectName,
    readOnly,
    renameProject,
    run,
    save,
    saveState,
    stop,
  } from './lib/bridge';
  import { mode, navigate, notify, setMode } from './lib/router';

  const groups = [
    { id: 'program' as const, label: 'Program', tabs: [
      { id: 'code', label: 'Code' },
      { id: 'build', label: 'Build log' },
    ] },
    { id: 'observe' as const, label: 'Observe', tabs: [
      { id: 'serial', label: 'Serial' },
      { id: 'scope', label: 'Scope' },
      { id: 'net', label: 'Network' },
      { id: 'dev', label: 'Devices' },
    ] },
    { id: 'system' as const, label: 'System', tabs: [
      { id: 'bom', label: 'Parts list' },
      { id: 'about', label: 'About' },
    ] },
  ];
</script>

<header id="ui5-top">
  <TopBar
    title={$projectName}
    mode={$mode}
    readOnly={$readOnly}
    save={$saveState}
    phase={$compilePhase}
    detail={$phaseDetail}
    cached={$cachedBuild}
    onRun={run}
    onStop={stop}
    onSave={save}
    onRename={renameProject}
    onMode={setMode}
    onShare={() => notify('Share links arrive in a later step.')}
    onHome={() => navigate('/')}
  />
</header>
<Dock {groups} />
<PhoneBar />
<Toast />
