export type LabApp = {
  proj?: unknown;
  sim?: unknown;
  editor?: unknown;
  schematic?: unknown;
  view3d?: unknown;
  run?: unknown;
  netlog?: unknown;
  irFrames?: unknown;
  serialText?: unknown;
  compilePhase?: unknown;
  cmd?: unknown;
};

export function app(): LabApp | undefined {
  return (window as unknown as { app?: LabApp }).app;
}
