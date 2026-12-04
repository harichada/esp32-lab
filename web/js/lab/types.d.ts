// Contracts for the lab bridge, the board schema, and the 3D engine.
// Type-only: this file is read by `tsc --checkJs` and is never served to the page.

declare namespace Lab {
  type BoardId = 'esp32' | 'pico';
  type CapabilityStatus = 'fully_implemented' | 'partially_emulated' | 'visual_only' | 'unsupported';

  interface EventPayloads {
    lifecycle: { state: 'idle' | 'compiling' | 'running' | 'error'; kind: 'qemu' | 'js' | 'rp2040' | null; text: string };
    netlist: { parts: number; wires: number; rev: number; board: BoardId | null };
    selection: { partId: string | null; wireId: string | null };
    serial: { text: string };
    warnings: { items: { partId: string | null; text: string }[] };
    board: { id: BoardId };
    route: { mode: string };
    probe: { channel: string; target: string | null };
    mission: { id: string | null; step: string | null };
    // Declared for later phases. Nothing emits these yet.
    gpioMode: { gpio: number; mode: 'in' | 'out' | 'pwm' | 'adc' };
    net: { kind: string; line: string };
    quiz: { board: BoardId; round: number; total: number; score: number; streak: number; done: boolean };
    assembly: { board: BoardId; placed: number; soldered: number; parts: number; pads: number; qc: 'locked' | 'ready' | 'passed' };
    /** A person changed a sensor's surroundings. The value is already applied to the part. */
    stimulus: { partId: string; key: string; value: number | boolean };
  }

  /** Requests from presentation code to the owner of the state. */
  interface Commands {
    setProp: { partId: string; key: string; value: number | boolean };
    press: { partId: string; down: boolean };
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
    /** part id -> slot, for boards whose on-board LED is not on a header pin (the Pico's GP25). */
    boardLedIndexMap: Map<string, number>;
    boardLedCount: number;
    /** On-board LED drive 0..1 per board slot, as the part's own model computed it. */
    boardLeds: Float32Array;
    /** Signed wire current per wire slot, milliamps. */
    wireCurrentsMa: Float32Array;
  }

  interface Bridge {
    readonly version: 1;
    readonly telemetry: Telemetry;
    on<T extends EventType>(type: T, fn: Listener<T>, opts?: { replay?: boolean }): () => void;
    emit<T extends EventType>(type: T, payload: EventPayloads[T]): Event<T> | null;
    last<T extends EventType>(type: T): Event<T> | null;
    /** Register the one handler for a command. Returns a function that removes it. */
    handle<C extends keyof Commands>(name: C, fn: (payload: Commands[C]) => boolean): () => void;
    /** Ask the owner to act. False when the payload is invalid, nobody handles it, or the owner refused. */
    command<C extends keyof Commands>(name: C, payload: Commands[C]): boolean;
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

  // ---- Learn and Compare (lab/boardspecs.js) ----
  type BoardTarget = { kind: 'pin' | 'component'; id: string };
  interface BoardSpec {
    cpu: string; cores: number; clockMHz: number; flash: string; sram: string; logic: string;
    wireless: string; wifi: boolean; adcBits: number; pwm: string; pioMachines: number;
  }
  interface PinFilter { id: string; label: string; note: string }
  interface PowerStage { id: string; label: string; rail: string; note: string; target: BoardTarget | null }
  interface PowerPath {
    /** The capability record that says how the lab treats the power parts. */
    capability: string;
    stages: PowerStage[];
    control: { label: string; note: string; target: BoardTarget };
  }
  interface CompareContext {
    schemas: Partial<Record<BoardId, Board3DSchema>>;
    examples?: Partial<Record<BoardId, number>> | null;
    easyMissions?: Partial<Record<BoardId, number>> | null;
  }
  interface CompareRow { id: string; label: string; cells: Partial<Record<BoardId, { text: string; capability?: string }>> }
  interface CompareChip { id: string; label: string; row: string; rule: string }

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
    /** What to call a part that has no callout. */
    label?: string;
    /** Height of the part's base above the board top, e.g. a shield on a module. */
    y?: number;
    /** Count for instanced passives and pads, laid out along `axis` (default x). */
    count?: number;
    gap?: number;
    axis?: 'x' | 'z';
    /** Pin whose solved voltage lights this part (LEDs only). */
    litBy?: string;
    /** The LED is driven by a pin that is not on the header. Its level is the part model's own value (telemetry.boardLeds). */
    litByState?: boolean;
    /** Part is lit only while a run is active, e.g. the power LED. */
    litWhenRunning?: boolean;
    callout?: {
      title: string;
      body: string;
      pins?: string[];
      capability?: string;
      /** A fault-finding scenario whose answer is this part. Used by the Find the Part quiz. */
      ask?: string;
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
    /** What is printed and exposed on the underside. Through-hole pads and vias are drawn for every board. */
    bottom?: {
      /** True when the maker prints the pin names on this side too. */
      pinLabels?: boolean;
      silk?: { text: string; x: number; z: number; size: number; rot?: number }[];
      /** Exposed round pads such as test points. */
      pads?: { x: number; z: number; r: number; label?: string }[];
    };
    /** Where the dimensions come from, shown in the UI. */
    sources: string[];
    /** True when the copper drawn in X-ray mode is an illustration, not the maker's artwork. */
    illustrativeCopper: boolean;
  }
}

declare namespace Lab {
  // ---- workbench part models: millimetres in the part's own frame (x along the pin row,
  // -z toward the side where the 2D artwork sits, y up from the seat). ----
  interface PartCtx {
    T: any; mats: any; bin: any; group: any; softGL: boolean; engine: any;
    put: (geo: 'box' | 'cylY' | 'cylX' | 'cylZ', mat: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color?: number) => void;
    leg: (x: number, z: number, top: number) => void;
    pins: { name: string; x: number; z: number }[];
    part: any; def: any;
  }
  /** Something in the scene a person can drag ('stim') or hold down ('press') to change a sensor's surroundings. */
  interface PartHandle {
    mesh: any;
    kind: 'stim' | 'press';
    begin?: (part: any) => any;
    /** Proposed property values for a drag of dx, dy pixels from where it began. */
    move?: (dx: number, dy: number, start: any, part: any) => Record<string, number | boolean>;
  }
  interface PartBuilt {
    h: number;
    box?: [number, number, number, number];
    /** Copy simulator and property state onto the model. Called every frame. */
    update?: (st: any, part: any, env: any) => void;
    handle?: PartHandle;
  }
}

declare const module: { exports: any } | undefined;
declare const THREE: any;
