// Contracts for the lab bridge, the board schema, and the 3D engine.
// Type-only: this file is read by `tsc --checkJs` and is never served to the page.

declare namespace Lab {
  type BoardId = 'esp32' | 'pico';
  type CapabilityStatus = 'fully_implemented' | 'partially_emulated' | 'visual_only' | 'unsupported';

  interface EventPayloads {
    lifecycle: { state: 'idle' | 'compiling' | 'running' | 'error'; kind: 'qemu' | 'js' | null; text: string };
    netlist: { parts: number; wires: number; rev: number; board: BoardId | null };
    selection: { partId: string | null; wireId: string | null };
    serial: { text: string };
    warnings: { items: { partId: string | null; text: string }[] };
    board: { id: BoardId };
    route: { mode: string };
    // Declared for later phases. Nothing emits these yet.
    gpioMode: { gpio: number; mode: 'in' | 'out' | 'pwm' | 'adc' };
    net: { kind: string; line: string };
    probe: { channel: string; target: string | null };
    mission: { id: string | null; step: string | null };
  }
  type EventType = keyof EventPayloads;

  interface Event<T extends EventType = EventType> {
    v: 1;
    type: T;
    seq: number;
    ts: number;
    sessionId: string | null;
    boardId: BoardId | null;
    payload: EventPayloads[T];
  }
  type Listener<T extends EventType> = (event: Event<T>) => void;

  interface Telemetry {
    /** Bumps every time the index maps are rebuilt. Readers re-resolve slots when it changes. */
    rev: number;
    /** Number of live slots in voltages / pwmDuties. */
    pinCount: number;
    wireCount: number;
    /** "partId:pinName" -> slot. */
    pinIndexMap: Map<string, number>;
    /** wire id -> slot. */
    wireIndexMap: Map<string, number>;
    /** Solved node voltage per pin slot, volts. */
    voltages: Float32Array;
    /** LEDC duty 0..1 per pin slot, or -1 when the pin is not PWM driven. */
    pwmDuties: Float32Array;
    /** Signed wire current per wire slot, milliamps. */
    wireCurrentsMa: Float32Array;
  }

  interface Bridge {
    readonly version: 1;
    readonly telemetry: Telemetry;
    on<T extends EventType>(type: T, fn: Listener<T>, opts?: { replay?: boolean }): () => void;
    emit<T extends EventType>(type: T, payload: EventPayloads[T]): Event<T> | null;
    last<T extends EventType>(type: T): Event<T> | null;
    setContext(ctx: { sessionId?: string | null; boardId?: BoardId | null }): void;
    stats(): { seq: number; listeners: number; dropped: number; errors: number };
    reset(): void;
  }

  interface Capability {
    id: string;
    board: BoardId | 'all';
    label: string;
    status: CapabilityStatus;
    note: string;
  }

  // ---- Board3DSchema: every length is millimetres, origin at the board centre,
  // +x away from the USB connector, +z toward the bottom header row, +y up. ----
  type ComponentKind =
    | 'module' | 'shield' | 'qfn' | 'soic' | 'sot223' | 'usb' | 'tact' | 'led'
    | 'passive' | 'crystal' | 'antenna' | 'pad';

  interface PinInfo {
    name: string;
    gpio: number | null;
    kind: 'power' | 'ground' | 'gpio' | 'control';
    roles: string[];
    note: string;
  }
  interface HeaderRow {
    id: string;
    /** Centre of the first pin (USB end). */
    x0: number;
    z: number;
    pitch: number;
    pins: string[];
  }
  interface BoardComponent {
    id: string;
    kind: ComponentKind;
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    color?: string;
    /** Marking printed on the part. */
    mark?: string;
    /** Height of the part's base above the board top, e.g. a shield on a module. */
    y?: number;
    /** Count for instanced passives and pads, laid out along `axis` (default x). */
    count?: number;
    gap?: number;
    axis?: 'x' | 'z';
    /** Pin whose solved voltage lights this part (LEDs only). */
    litBy?: string;
    /** Part is lit only while a run is active, e.g. the power LED. */
    litWhenRunning?: boolean;
    callout?: {
      title: string;
      body: string;
      pins?: string[];
      capability?: string;
    };
  }
  interface Board3DSchema {
    id: BoardId;
    title: string;
    /** Type of the matching part in a lab project. */
    partType: string;
    pcb: { w: number; d: number; t: number; color: string; corner: number; castellated?: boolean; headerPins?: boolean };
    /** Component the illustrative copper is routed to. */
    copperTarget: string;
    holes: { x: number; z: number; r: number }[];
    headers: HeaderRow[];
    pins: PinInfo[];
    components: BoardComponent[];
    silk: { text: string; x: number; z: number; size: number; rot?: number }[];
    /** Where the dimensions come from, shown in the UI. */
    sources: string[];
    /** True when the copper drawn in X-ray mode is an illustration, not the maker's artwork. */
    illustrativeCopper: boolean;
  }
}

declare const module: { exports: any } | undefined;
declare const THREE: any;
