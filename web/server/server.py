#!/usr/bin/env python3
"""ESP32 simulator backend: real arduino-cli builds + Espressif QEMU (patched GPIO bridge) over WebSocket.

Run:  python3 server.py [--port 8765]      then open http://127.0.0.1:8765/
Env:  QEMU_BIN (default ~/qemu-gpio/bin/qemu-system-xtensa or ~/qemu-src/build/qemu-system-xtensa)
      QEMU_ROM_DIR (dir with esp32-v3-rom.bin), ARDUINO_CLI, ESP32_FQBN
      Disk bounds (web/README.md): SIM_MIN_FREE_MB, SIM_BUILD_CACHE_DIR,
      SIM_IMAGE_CACHE_MAX_MB, SIM_CORE_CACHE_MAX_MB, SIM_SKETCH_CACHE_MAX_MB,
      SIM_NETSTACK_CACHE_DIR, SIM_NETSTACK_CACHE_MAX_MB, SIM_NETSTACK_WARM,
      SIM_COMPILE_QUEUE, SIM_COMPILE_QUEUE_MAX, SIM_COMPILE_QUEUE_TIMEOUT_S,
      SIM_COMPILE_SANDBOX (default on; only the literal "off" runs arduino-cli unsandboxed;
      SIM_SANDBOX=off is the same switch when SIM_COMPILE_SANDBOX is unset),
      SIM_QEMU_NET_RESTRICT (default 1; 0 is the old open slirp network),
      SIM_QEMU_LIB_DIRS (optional, os.pathsep-separated absolute directories
      appended after QEMU's own lib dirs on LD_LIBRARY_PATH only; each entry
      must resolve to a root-owned directory with no group/world-writable
      component, and must not be under /tmp, /var/tmp, /dev/shm, the projects
      directory, or the build directory). An inherited LD_LIBRARY_PATH, and
      every other LD_* loader variable, is not given to QEMU or to bwrap.
      SIM_SANDBOX_WALL_S (compile wall clock, default 300), SIM_RUN_WALL_S
      (QEMU session wall clock, default 1800), SIM_SANDBOX_AS_BYTES (RLIMIT_AS,
      default 4 GiB), SIM_SANDBOX_FSIZE_BYTES (RLIMIT_FSIZE, default 256 MiB),
      SIM_SANDBOX_OUTPUT_BYTES (captured stdout/stderr, default 1 MiB),
      SIM_SANDBOX_NPROC (RLIMIT_NPROC and pids.max when a pids cgroup can be
      created, default 64).
      SIM_NET_NOTICE (default 1; 0 omits net_blocked_notice on the compile response),
      SIM_ORPHAN_MAX_AGE_S and the matching *_MAX_AGE_S knobs.
      Staging (off unless set): SIM_STAGING, SIM_ACCESS_TOKEN, SIM_STAGING_UPSTREAM, SIM_BASE_PATH.
      SCHEMATIC_MATCH_LAYOUT (default 1). 0 puts <meta name="schmatch" content="0"> on the lab page
      so every visitor gets the column schematic. Any other value leaves index.html unchanged,
      and ?schmatch= on that page is then free to choose.
      Sign-in (off unless set): AUTH_ENABLED, AUTH_GOOGLE, AUTH_GITHUB, AUTH_BASE_URL.
      AUTH_ALLOWED_ORIGINS (optional, comma-separated) is off when unset: every
      callback, origin check, and sign-in email stays on AUTH_BASE_URL. When
      set, a request may use one listed origin if its host matches. See auth.py.
      GUEST_PARTS_LIMIT defaults on when AUTH_ENABLED=1 and off otherwise.
      0/false/no/off turns the guest starter-part limit off while sign-in stays
      on. GUEST_PARTS is an optional comma list of part type ids that replaces
      the starter set (esp32, breadboard, led, resistor, pushbutton,
      potentiometer, buzzer, plus the schematic symbols ground, vcc33,
      vcc5, and label). AUTH_ENABLED=0 leaves the lab fully open.
      Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID,
      GITHUB_CLIENT_SECRET, from the environment or --env-file. A second GitHub
      OAuth app for one allowlisted host is GITHUB_CLIENT_ID__HOST and
      GITHUB_CLIENT_SECRET__HOST (dots and hyphens in the hostname become
      underscores, suffix uppercase). Those are ignored while
      AUTH_ALLOWED_ORIGINS is unset. See auth.py.
      Live keeps AUTH_GOOGLE=0 until the Google consent screen is published.
      Account data is <SIM_PROJECT_DIR>/accounts/ (directory 0700, files 0600).
      TRUSTED_PROXY_IPS is a comma-separated list of exact IPs. Empty trusts
      nobody. Production uses 172.30.0.250. See https.py. proxy_headers stays off.
      COMPILE_HINTS_ENABLED (default 0). 1, true, yes, or on puts <meta name="compilehints" content="1">
      on the lab page so a failed compile shows a plain-language sentence. Unset, 0, or anything else
      serves the page with no compilehints tag, and the client then behaves as it does today.
      STATUS_STRIP_ENABLED (default 0). 1, true, yes, or on puts <meta name="statusstrip" content="1">
      on the lab page. A compile timeout then says "It's saved." only when this visitor has a copy,
      and a build server that is down shows one line next to Run. Unset or 0 leaves that behaviour off.
      UI2 (default 0). 1, true, yes, or on puts <meta name="ui2" content="1"> on the lab page so the
      Workbench shell loads. Unset or 0 serves the current interface. ?ui=2 on the page forces the
      shell on, and ?ui=0 or ?ui=1 forces it off, either way without a second request.
      SIM_UI4 (default 0). 1, true, yes, or on puts <meta name="ui4" content="1"> on the lab page so
      Night Bench loads. Unset, 0, or anything else leaves the file unchanged. ?ui=4 forces it on
      for that visit, and ?ui=0, ?ui=1, or ?ui=off forces the current interface. It does not change
      the schematic default.
      SIM_UI6 (default 0). 1, true, yes, or on puts <meta name="ui6" content="1"> on the lab page so
      the client loads the Glass HUD (css/hud.css, js/lab/, js/lab3d/, js/hud/). ?ui=6 forces it for one
      visit; ?ui=0, 1, 2, 3, or 4 wins over the tag. Off, the page is served unchanged.
      SIM_THEME (default unset). afterglow puts <meta name="skin" content="afterglow">, the Afterglow
      stylesheet (css/afterglow/afterglow.css) and its loader (js/afterglow/skin.js) on the lab page,
      and the same stylesheet on the help pages, the notices page and the 404 page. ?skin=off turns it
      off for one visit. Unset, off, or any other value serves every page unchanged.
      SIM_TELEMETRY_BAR (default: on only when SIM_THEME names a skin). 1, true, yes, or on puts
      <meta name="telemetry-bar" content="1">, css/telemetry_bar.css and js/telemetry_bar.js on the lab page: a
      docked bar above the circuit that replaces the small floating telemetry strip. 0, false, no, or off
      keeps the strip. ?telbar=0 turns the bar off for one visit. Unset without a skin serves the page unchanged.
      SIM_BRAND (default unset). opencorner (or 1, true, yes, on) turns on the Open Corner brand: the lab page gets
      <meta name="brand" content="opencorner">, the favicons, css/brand.css and js/brand.js (new app bar logo), and the
      Afterglow landing gets the Open Corner header, phone menu, amber CTA and footer lockup. ?brand=0 (or off) turns it
      off for one visit. Unset, 0, off, or any other value serves every page unchanged.
      SIM_PICO (default on). Unset, empty, 1, true, yes, or on leaves the lab page without a pico
      tag; the client then loads the Raspberry Pi Pico. 0, false, no, or off is the kill switch and
      puts <meta name="pico" content="0"> on the page so the client skips that script. ?pico=0 forces
      it off and ?pico=1 forces it on, without a second request. ?ui=3 is Studio Dark; it does not
      change the Pico switch by itself.
      SIM_MISSIONS (default off). Only 1, true, yes, or on puts <meta name="missions" content="1">
      on the lab page. The page then loads the Missions panel. Unset, 0, or any other value leaves
      the file unchanged and the panel out. ?missions=1 forces it on for that visit without a second
      request. It does not change the schematic default.
"""
import asyncio, contextvars, ctypes, hashlib, json, os, re, shutil, signal, sqlite3, subprocess, sys, tempfile, threading, time, argparse
from email.utils import formatdate
import diskkeep
import fwcache
import brand
import accesslimits
import secheaders
import staging
import auth
import https
import compileguard
import guestparts
import features
import sharedprojects
from pathlib import Path
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect, Request, Response
import secrets
from fastapi.responses import PlainTextResponse
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
HOME = Path.home()
def first(*c):
    for p in c:
        if p and Path(p).exists(): return str(p)
    return c[-1]
QEMU = os.environ.get('QEMU_BIN') or first(HOME / 'qemu-gpio/bin/qemu-system-xtensa', HOME / 'qemu-src/build/qemu-system-xtensa', HERE / 'bin/qemu-system-xtensa')
ROMDIR = os.environ.get('QEMU_ROM_DIR') or first(HOME / 'qemu-gpio/share/qemu', HOME / 'qemu/qemu/share/qemu', HOME / 'qemu-src/pc-bios')
CLI = os.environ.get('ARDUINO_CLI') or shutil.which('arduino-cli') or str(HOME / 'bin/arduino-cli')
FQBN = os.environ.get('ESP32_FQBN', 'esp32:esp32:esp32doit-devkit-v1')   # DOIT DevKit V1 (DIO flash; QEMU flash model doesn't do QIO)
# Raspberry Pi Pico: compiled here, run in the browser's RP2040 emulator (web/js/rp2040). No QEMU is involved.
PICO_FQBN = os.environ.get('PICO_FQBN', 'rp2040:rp2040:rpipico')
PICO_MAX_IMAGE = 2 * 2 * 1024 * 1024   # a UF2 is about twice its payload, and the board has 2 MB of flash
UF2_MAGIC = b'UF2\n'
BUILDS = Path(os.environ.get('SIM_BUILD_DIR', tempfile.gettempdir())) / 'esp32sim-builds'
BUILDS.mkdir(parents=True, exist_ok=True)
SHIMS = HERE / 'shims'
SHIM_VER = hashlib.sha256(b''.join(p.read_bytes() for p in sorted(SHIMS.rglob('*')) if p.is_file())).hexdigest()[:8] if SHIMS.exists() else ''
# Deterministic virtual clock: time only advances with executed instructions (16 ns/insn at shift=4 = 62.5 M insn/s virtual), so
# lock-step GPIO waits don't starve FreeRTOS ticks / trip the interrupt watchdog. sleep=on keeps idle in real time.
ICOUNT = os.environ.get('SIM_ICOUNT', 'shift=4,align=off,sleep=on')
EFUSE_VREF_CODE = int(os.environ.get('SIM_ADC_VREF_CODE', '16'))   # 0x10 = '-0' => burned, 1100 mV nominal
MAX_RUNS = int(os.environ.get('SIM_MAX_RUNS', '4'))
app = FastAPI(title='ESP32 sim backend')
runs = {}
_live_images = set()   # firmware ids a QEMU process still has open
_compile_lock = None
_cqueue = None
_lock_owner = None            # 'user' or 'warm' while that side holds _compile_lock
_legacy_warm = set()          # client ids blocked on the startup warm-up when the queue is off
_netstack_warm_task = None   # startup task building the browser's network archive, if any
_CLIENT_ID = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
# ---------------- public-exposure hardening ----------------
TOKEN = os.environ.get('SIM_TOKEN', '')
MAX_BODY = 200 * 1024
# Shown on HTTP 504 when a compile runs past SIM_COMPILE_TIMEOUT. The page prints this
# sentence on the status line (desktop and phone) and does not retry the POST.
COMPILE_TIMEOUT_USER_MESSAGE = (
    "Your sketch took too long to build. It's saved. Try Run again, "
    "and if it keeps happening, make the sketch smaller."
)
_compile_worker_deadline = None   # monotonic instant the running compile must be finished by
_compile_timeout_at = None        # unix time of the last compile timeout; None if there has not been one


def _compile_timeout_s() -> float:
    """Seconds a running compile may take. ``SIM_COMPILE_TIMEOUT``, default 300.

    Non-numeric, NaN, and non-positive values use the default so a bad env cannot
    disable the deadline or make it immediate.
    """
    try:
        n = float(str(os.environ.get('SIM_COMPILE_TIMEOUT', '300')).strip())
    except (TypeError, ValueError):
        return 300.0
    if n != n or n <= 0:
        return 300.0
    return n


def _compile_kill_grace_s() -> float:
    """Seconds to wait after SIGTERM before SIGKILL. ``SIM_COMPILE_KILL_GRACE_S``, default 2.

    Capped at 30 so a typo cannot hold the compile slot for a long time. Negative and
    non-numeric values use the default.
    """
    try:
        n = float(str(os.environ.get('SIM_COMPILE_KILL_GRACE_S', '2')).strip())
    except (TypeError, ValueError):
        return 2.0
    if n != n or n < 0:
        return 2.0
    return min(n, 30.0)


def _compile_timeout_enforced() -> bool:
    """Kill a compile that passes its deadline and answer HTTP 504.

    ``SIM_COMPILE_ENFORCE_TIMEOUT`` defaults to on. That is the safe setting:
    the request returns and the queue slot is released. Only the exact value
    ``0`` turns it off and leaves the compile wait unbounded.
    """
    return str(os.environ.get('SIM_COMPILE_ENFORCE_TIMEOUT', '1')).strip() != '0'


def _compile_worker_begin(timeout_s: float) -> None:
    global _compile_worker_deadline
    _compile_worker_deadline = time.monotonic() + max(0.0, float(timeout_s))


def _compile_worker_clear() -> None:
    """The compile slot has been released. Health stops calling the worker stuck."""
    global _compile_worker_deadline
    _compile_worker_deadline = None


def _compile_worker_stuck() -> bool:
    deadline = _compile_worker_deadline
    return deadline is not None and time.monotonic() >= deadline


def _note_compile_timeout() -> None:
    global _compile_timeout_at
    _compile_timeout_at = time.time()


def _compile_timeout_response():
    return JSONResponse(
        {'ok': False, 'reason': 'timeout', 'log': COMPILE_TIMEOUT_USER_MESSAGE},
        504,
    )
# One record per compile. The id is secrets.token_urlsafe(16), never a client value.
# Polls before the POST returns use X-Client-Id only. After that they send the server id.
_PROGRESS_CAP = 20000
_PROGRESS_TTL_S = 900
_PROGRESS_MAX = 64
_progress_records = {}
_progress_by_client = {}
_progress_ctx = contextvars.ContextVar('esp32_progress', default=None)
_reject_client = contextvars.ContextVar('esp32_reject_client', default='')
RUN_CAP = float(os.environ.get('SIM_RUN_CAP', '0'))          # seconds; 0 = unlimited
RESUME_GRACE = float(os.environ.get('SIM_RESUME_GRACE', '1800'))  # 0 = keep forever (until user stops / QEMU exits)
STOP_ON_1001 = os.environ.get('SIM_STOP_ON_1001', '0') == '1'   # old behaviour: a 1001 'going away' close ends the run
import builtins as _b, datetime as _dt
def print(*a, **k): _b.print(_dt.datetime.now().strftime('%F %T'), *a, **{**k, 'flush': True})  # keep QEMU alive this long after the browser websocket drops
staging.set_logger(print)
secheaders.set_logger(print)
RING_BYTES = 48 * 1024 * 1024
MAX_RUNS = min(MAX_RUNS, int(os.environ.get('SIM_MAX_RUNS_HARD', '6')))
CLOSED_GRACE = float(os.environ.get('SIM_CLOSED_GRACE', '90'))  # tab closed/reloaded (pagehide): keep QEMU this long for a reload to re-attach
EVICT_AFTER = float(os.environ.get('SIM_EVICT_AFTER', '900'))  # a detached run is only evicted for a new one after this long
# Network/Debug log (WiFi/DHCP/DNS/TCP/HTTP/UDP events streamed as {'t':'netlog'}). SIM_NETLOG=0 disables it entirely.
NETLOG = os.environ.get('SIM_NETLOG', '1') != '0'
# GPIO answer cache: in lock-step mode every pad write waits for the browser's GPIO_IN reply (one network round trip; ~100 ms
# through a tunnel, which makes a keyboard-matrix scan take seconds). The browser's answer depends only on the pad state and
# the circuit, so the server remembers answers per (OUT/EN, IO_MUX/RTC version) and replies instantly; the browser sends
# {'t':'inv'} whenever the circuit changes (key press, edit) and any unsolicited input change also clears it. SIM_GPIO_CACHE=0 disables.
GPIO_CACHE = os.environ.get('SIM_GPIO_CACHE', '1') != '0'
# I2C fast path (opt-in by the page with {'t':'i2cfast','on':true}): consecutive I2C write bytes go to the page as one
# message, and an I2C START to an address the page has already answered is ACKed here from that answer (plus the last
# GPIO_IN the server sent), so an OLED frame costs no network round trips. Cleared together with the GPIO cache on 'inv'.
I2C_FAST = os.environ.get('SIM_I2C_FAST', '1') != '0'
def _authed(q, cookies):
    return not TOKEN or secrets.compare_digest(q.get('t', ''), TOKEN) or secrets.compare_digest(cookies.get('simtok', ''), TOKEN)
def _maybe_simtok(request, resp):
    if TOKEN and request.query_params.get('t') == TOKEN:
        resp.set_cookie('simtok', TOKEN, httponly=True, samesite='lax', secure=True, max_age=86400 * 7)
    return resp
staging.configure(max_body=MAX_BODY, sim_authed=_authed)
staging.apply_env()
@app.middleware('http')
async def gate(request: Request, call_next):
    """Access checks and caching rules (``_gate``), then the security headers on whatever comes back."""
    return secheaders.apply(await _gate(request, call_next))
async def _gate(request: Request, call_next):
    if request.url.path.startswith('/server'):
        return PlainTextResponse('not found', 404)
    if not _authed(request.query_params, request.cookies):
        return PlainTextResponse('unauthorized', 401)
    if request.method == 'POST':
        try:
            declared = int(request.headers.get('content-length') or 0)
        except ValueError:
            return PlainTextResponse('bad content-length', 400)
        if declared > MAX_BODY:
            return PlainTextResponse('request too large', 413)
    blocked = staging.access_gate(request)
    if blocked is not None:
        if blocked.status_code in (301, 302, 303, 307, 308):
            _maybe_simtok(request, blocked)
        return blocked
    proxied = await staging.maybe_proxy(request)
    if proxied is not None:
        return proxied
    resp = await call_next(request)
    pth = request.url.path
    if pth == '/' or pth.endswith('.html'):
        resp.headers['Cache-Control'] = 'no-cache, must-revalidate'   # always revalidate the page so new ?v= asset URLs are picked up
    elif pth.startswith(('/js/', '/css/')):
        if pth.endswith('/view3d.js'):
            resp.headers['Cache-Control'] = 'no-cache, must-revalidate'   # 3D hotfixes must reach phones immediately
        else:
            resp.headers['Cache-Control'] = 'public, max-age=31536000, immutable' if request.query_params.get('v') else 'no-cache'
    _maybe_simtok(request, resp)
    if staging.staging_on():
        resp = await staging.decorate(request, resp)
    return resp
def _index_headers():
    names = set(); roots = [HOME / '.arduino15/packages', HOME / 'Arduino/libraries', SHIMS]
    for r in roots:
        if not r.exists(): continue
        for dp, _, fs in os.walk(r):
            for f in fs:
                if f.endswith(('.h', '.hpp', '.hh')): names.add(f)
    names |= {'stdio.h','stdlib.h','string.h','math.h','stdint.h','stdbool.h','stddef.h','ctype.h','limits.h','time.h','assert.h',
              'algorithm','vector','map','string','functional','array','memory','cstdint','cstring','cmath','cstdio','cstdlib','utility','queue','deque','list','set'}
    return names
KNOWN_HEADERS = _index_headers()
INC_RE = re.compile(r'^\s*#\s*include\b(.*)$', re.M)
def _check_sources_literal(srcs, uploaded):
    """The original literal allow-list. ``#include MACRO`` is left for the dependency scan."""
    for txt in srcs:
        # include_next and import are reported on their own so they are not treated as .incbin.
        if re.search(r'#\s*include_next\b', txt): return 'forbidden directive: include_next'
        if re.search(r'#\s*import\b', txt): return 'forbidden directive: import'
        if re.search(r'incbin', txt): return 'forbidden directive: incbin'
        for m in INC_RE.finditer(txt):
            arg = m.group(1).strip()
            mm = re.match(r'^[<"]([^<>"]+)[>"]', arg)
            if not mm:
                head = (arg.split() or [''])[0]
                if re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', head): continue
                return f'unsupported #include form: {arg[:60]}'
            h = mm.group(1)
            if h.startswith('/') or '\\' in h or '..' in h or ':' in h: return f'forbidden include path: {h}'
            base = h.rsplit('/', 1)[-1]
            if h in uploaded or base in KNOWN_HEADERS: continue
            return f'include not in allowlist: {h}'
    return None
def check_sources(srcs, uploaded):
    """Fast first pass, repeated after line splicing and comment removal."""
    err = _check_sources_literal(srcs, uploaded)
    if err: return err
    folded = [compileguard.normalize_source(txt) for txt in srcs]
    if folded != list(srcs):
        return _check_sources_literal(folded, uploaded)
    return None
def sanitize(log):
    for pth in sorted({str(BUILDS), str(HOME), tempfile.gettempdir(), str(HERE)}, key=len, reverse=True):
        log = log.replace(pth, '~')
    return re.sub(r'(/[A-Za-z0-9_.+-]+){2,}/', '.../', log)

def health():
    """Live toolchain snapshot. Tests call this directly. The HTTP route does not."""
    ok_q = Path(QEMU).exists(); ok_c = Path(CLI).exists() if CLI else False
    # qemu_ok and sandbox_ok are redone every 60s. Stderr from the qemu probe stays in the log.
    qemu_ok = qemu_ready()
    sandbox_ok = compileguard.sandbox_ok()
    sandbox_off = compileguard.sandbox_choice() == 'off'
    compile_ok = bool(ok_c)
    # A broken sandbox (not merely disabled) means the lab cannot compile or run.
    if not sandbox_ok and not sandbox_off:
        compile_ok = False
        qemu_ok = False
    ready = bool(ok_q and compile_ok and qemu_ok and (sandbox_ok or sandbox_off))
    body = {'ok': ready, 'qemu': QEMU if ok_q else None, 'qemu_ok': qemu_ok,
            'sandbox_ok': sandbox_ok, 'compile_ok': compile_ok,
            'arduino_cli': CLI if ok_c else None, 'fqbn': FQBN, 'runs': len(runs),
            'notes': 'Real Xtensa emulation (Espressif QEMU, patched esp32.gpio/iomux/rtcio). Wi-Fi radio not emulated: network sketches use the QemuNet shim (WiFi/HTTPClient/WiFiUdp -> mock devices).'}
    if staging.staging_on():
        body['staging'] = True
    # compile_ok stays the CLI check above. A worker held past its deadline
    # clears it without changing ok: a stuck compile is degraded, not a dead lab.
    stuck = _compile_worker_stuck()
    if stuck:
        body['compile_ok'] = False
    body['degraded'] = stuck
    body['compile_timeout_at'] = _compile_timeout_at
    return body

_health_public = None

def refresh_health_cache():
    """Fill the public snapshot. Called at startup, never from the request."""
    global _health_public
    _health_public = health()

def _public_health():
    """What /api/health returns. Memory only: no disk, QEMU, or sandbox probe."""
    body = dict(_health_public) if isinstance(_health_public, dict) else {'ok': False}
    stuck = _compile_worker_stuck()
    body['degraded'] = bool(stuck)
    body['runs'] = len(runs)
    body['compile_timeout_at'] = _compile_timeout_at
    if stuck:
        body['compile_ok'] = False
    if staging.staging_on():
        body['staging'] = True
    else:
        body.pop('staging', None)
    return body

@app.get('/api/health')
@app.get('/health')
def api_health():
    return JSONResponse(_public_health(), headers={'Cache-Control': 'no-store'})

def merged_image(outdir: Path) -> Path:
    m = list(outdir.glob('*.ino.merged.bin'))
    if m:
        p = m[0]
        if p.stat().st_size < 4 * 1024 * 1024:
            with open(p, 'ab') as f: f.write(b'\xff' * (4 * 1024 * 1024 - p.stat().st_size))
        return p
    raise RuntimeError('no merged image produced')

def _empty_progress():
    return {'active': False, 'elapsed': 0, 'log': '', 'stage': ''}

def _progress_current():
    return _progress_ctx.get()

def _drop_progress(pid: str):
    rec = _progress_records.pop(pid, None)
    if rec is None:
        return
    owner = rec.get('client') or ''
    if owner and _progress_by_client.get(owner) == pid:
        _progress_by_client.pop(owner, None)

def _expire_progress(now=None):
    """Drop finished records that are too old, and the oldest if the table is full."""
    now = time.time() if now is None else now
    stale = [pid for pid, rec in _progress_records.items()
             if not rec.get('active') and now - rec.get('updated', now) >= _PROGRESS_TTL_S]
    for pid in stale:
        _drop_progress(pid)
    while len(_progress_records) > _PROGRESS_MAX:
        oldest = min(_progress_records.values(), key=lambda rec: rec.get('updated', 0))
        _drop_progress(oldest['id'])

def _new_progress(client_id: str, compile_id: str = ''):
    """One record. Any compile id the client sent is ignored."""
    del compile_id
    _expire_progress()
    pid = secrets.token_urlsafe(16)
    while pid in _progress_records:
        pid = secrets.token_urlsafe(16)
    rec = _progress_records.get(pid)
    if rec is None:
        rec = {'id': pid, 'client': client_id, 'active': False, 't0': time.time(),
               'stage': '', 'stages': '', 'compiler': '', 'updated': time.time()}
        _progress_records[pid] = rec
    rec['client'] = client_id or rec.get('client') or ''
    rec['updated'] = time.time()
    if client_id:
        _progress_by_client[client_id] = pid
    _expire_progress()
    return rec

def _bind_progress(client_id: str, compile_id: str):
    """Attach this task's compile record. Returns the token ``_unbind_progress`` expects."""
    rec = _new_progress(client_id, compile_id)
    return _progress_ctx.set(rec)

def _unbind_progress(token):
    rec = _progress_ctx.get()
    if rec is not None:
        rec['active'] = False
        rec['updated'] = time.time()
    if token is not None:
        _progress_ctx.reset(token)

def _begin_progress():
    """Start (or clear) the stage log for the compile running in this task."""
    rec = _progress_current()
    if rec is None:
        rec = _new_progress('', '')
        _progress_ctx.set(rec)
    now = time.time()
    rec.update(active=True, t0=now, stage='', stages='', compiler='', updated=now)

def _stage(msg: str):
    """Append a stage line the UI can show while arduino-cli is still running."""
    rec = _progress_current()
    if rec is None:
        return
    rec['stage'] = (msg or '')[:_PROGRESS_CAP]
    line = (msg or '').rstrip() + '\n'
    if line not in rec['stages']:
        rec['stages'] = (rec['stages'] + line)[-_PROGRESS_CAP:]
    rec['updated'] = time.time()

def _compiler_log(text: str):
    rec = _progress_current()
    if rec is None:
        return
    rec['compiler'] = (text or '')[-_PROGRESS_CAP:]
    rec['updated'] = time.time()

def _progress_log(rec) -> str:
    return ((rec.get('stages') or '') + (rec.get('compiler') or ''))[-_PROGRESS_CAP:]

def _tag_compile_log(log, pid: str) -> str:
    """Prefix a compiler log with its server id. The result stays inside the progress cap."""
    text = log or ''
    if not pid or not text:
        return text[-_PROGRESS_CAP:]
    head = '# job %s\n' % pid
    if text.startswith(head):
        return text[-_PROGRESS_CAP:]
    room = _PROGRESS_CAP - len(head)
    if room <= 0:
        return text[-_PROGRESS_CAP:]
    return head + text[-room:]

def _compiler_log_text(log) -> bool:
    """Queue and timeout sentences stay as written. Compiler output is tagged."""
    if not isinstance(log, str) or not log or log.startswith('# job '):
        return False
    if ': error:' in log or 'undefined reference' in log or log.startswith('FQBN:'):
        return True
    return '\n' in log

def _progress_body(rec, now):
    active = bool(rec.get('active'))
    pid = rec.get('id') or ''
    return {'active': active,
            'elapsed': round(now - rec['t0'], 1) if active else 0,
            'log': _tag_compile_log(_progress_log(rec), pid) if pid else _progress_log(rec),
            'compile_id': pid,
            'stage': rec.get('stage') or ''}

async def _absorb_compile_stream(stream, captured, sketch_prefix=''):
    """Read one pipe a whole line at a time.

    stdout and stderr are separate pipes. A verbose g++ command is one write
    larger than PIPE_BUF, so it is not atomic; a diagnostic on the same pipe
    can land in the middle of that line and stop being ``file:line:col: error:``.
    A line is kept only while this task still owns the progress record.
    """
    if stream is None:
        return
    rec = _progress_current()
    async for ln in stream:
        if rec is not None and _progress_current() is not rec:
            continue
        t = ln.decode(errors='replace') if isinstance(ln, bytes) else str(ln)
        captured.add(t)
        _note_compiler_line(t)
        _compiler_log(sanitize(captured.text()[-4000:]).replace(sketch_prefix, ''))

def _lookup_progress(compile_id: str, client_id: str):
    """This client's record, or None.

    A compile id returns a log only when ``rec.client`` is the requester. Anyone
    else, including a guessed id, gets the same miss as an unknown id. A poll
    with only ``X-Client-Id`` still sees that client's current record, so the
    live log works before the POST has returned the server id.
    """
    _expire_progress()
    if compile_id:
        rec = _progress_records.get(compile_id)
        if rec is None or (rec.get('client') or '') != (client_id or ''):
            return None
        return rec
    if not client_id:
        return None
    pid = _progress_by_client.get(client_id)
    rec = _progress_records.get(pid) if pid else None
    if rec is None or (rec.get('client') or '') != client_id:
        return None
    return rec

def _note_compiler_line(line: str):
    if 'xtensa-esp32-elf-g' not in line and 'xtensa-esp-elf-g' not in line:
        return
    if '--start-group' in line:
        _stage('Linking...')
    elif ' -c ' in line and ' -E ' not in line and 'sketch.ino.cpp' in line:
        _stage('Compiling sketch...')

def _normalize_client_id(raw) -> str:
    """Per-tab id from ``X-Client-Id``. Empty when the header is missing or odd."""
    if not isinstance(raw, str):
        return ''
    raw = raw.strip()
    return raw if _CLIENT_ID.fullmatch(raw) else ''

def _client_id_from(request: Request) -> str:
    return _normalize_client_id(request.headers.get('x-client-id', ''))

def _compile_id_from(request: Request) -> str:
    """Per-compile id from ``X-Compile-Id`` or ``?id=``. Empty when missing or odd."""
    raw = request.headers.get('x-compile-id', '') or request.query_params.get('id', '')
    return _normalize_client_id(raw)

@app.get('/api/compile/progress')
async def compile_progress(request: Request):
    """This client's compile only. No id, or an id this server does not know, is an empty 200.

    ``wait`` is set while this tab is queued, so the page can say so before the POST returns.
    It is this tab's queue position, not another compile's log.
    """
    cid = _client_id_from(request)
    compile_id = _compile_id_from(request)
    rec = _lookup_progress(compile_id, cid)
    body = _progress_body(rec, time.time()) if rec is not None else _empty_progress()
    wait = await _cqueue.view(cid) if _cqueue is not None else None
    if wait is None and cid and cid in _legacy_warm:
        wait = {'reason': 'warm-up', 'position': None, 'queued': 0,
                'message': diskkeep.compile_wait_message('warm-up', None)}
    if wait:
        body['wait'] = wait
    return body

def _cache_roots():
    return diskkeep.cache_roots_from_env()

@app.on_event('startup')
async def _prewarm():
    try:
        summary = diskkeep.startup(builds=BUILDS, cache_roots=_cache_roots(),
                                   temp_roots=[Path(tempfile.gettempdir())], limits=_limits(),
                                   netstack_root=diskkeep.netstack_root_from_env())
        print('disk startup', summary, flush=True)
    except Exception as e:
        print('disk startup failed:', repr(e), flush=True)
    refresh_health_cache()
    print(compileguard.startup_banner(), '; qemu net',
          'restricted' if qemu_net_restrict() else 'unrestricted')
    sandbox_error = compileguard.startup_sandbox_error()
    if sandbox_error:
        print(sandbox_error)
    run_qemu_selfcheck()
    if os.environ.get('SIM_PREWARM', '1') == '1' or diskkeep.netstack_warm_enabled() or fwcache.prebuild_enabled():
        asyncio.get_event_loop().create_task(_startup_compiles())

async def _startup_compiles():
    """Blink core warm, then the browser's network archive. Neither blocks startup."""
    if os.environ.get('SIM_PREWARM', '1') == '1':
        try:
            await _compile_request({'sketch': 'void setup(){}\nvoid loop(){}'})
            print('prewarm compile done', flush=True)
        except Exception as e:
            print('prewarm failed:', repr(e), flush=True)
    try:
        await _warm_netstack()
    except Exception as e:
        print('netstack warm failed:', repr(e), flush=True)
    if fwcache.prebuild_enabled():
        try:
            await _prebuild_examples()
        except Exception as e:
            print('firmware prebuild failed:', repr(e), flush=True)

_prebuild_building = False   # True while a background example build owns the compiler
_prebuild_stats = {}

def _user_waiting() -> bool:
    """A user compile holds, or is queued for, the compiler."""
    q = _cqueue
    return _lock_owner == 'user' or bool(q is not None and (q.waiters or q.granted is not None))

async def _prebuild_examples():
    """Build each built-in ESP32 example once so its first Run is a cache hit.

    Background and best effort: it starts after the warm-ups, builds one example at a time at low CPU priority,
    stops a build the moment a user compile arrives (and retries that example later), and stops altogether when
    the disk would drop under SIM_MIN_FREE_MB plus a reserve. A failed example is skipped, never cached.
    """
    global _prebuild_building
    rows = fwcache.load_manifest(SITE / 'examples' / 'prebuild.json')
    stats = _prebuild_stats
    stats.update({'total': len(rows), 'built': 0, 'cached': 0, 'failed': 0, 'preempted': 0, 'stopped': ''})
    t0 = time.perf_counter()
    print('firmware prebuild: start,', len(rows), 'examples', flush=True)
    todo = deque((row, 0) for row in rows)
    while todo:
        row, tries = todo.popleft()
        while _user_waiting():
            await asyncio.sleep(3)
        req = {'sketch': row['sketch'], 'files': row['files'], 'defines': row['defines']}
        plan = _compile_plan(req)
        if isinstance(plan, JSONResponse):
            stats['failed'] += 1
            continue
        if _img_ready(plan):
            stats['cached'] += 1
            continue
        try:
            free = shutil.disk_usage(BUILDS if BUILDS.exists() else BUILDS.parent).free
        except OSError:
            free = 0
        if not fwcache.prebuild_has_room(free, _limits().min_free_bytes, fwcache.prebuild_reserve_bytes()):
            stats['stopped'] = 'low disk'
            print('firmware prebuild: stopped, free space is near SIM_MIN_FREE_MB', flush=True)
            break
        t1 = time.perf_counter()
        _prebuild_building = True
        task = asyncio.ensure_future(_compile_request(req, queue=True))
        preempted = False
        try:
            while not task.done():
                await asyncio.wait({task}, timeout=1.0)
                if not task.done() and _user_waiting():
                    preempted = True
                    task.cancel()
                    await asyncio.wait({task})
                    break
        finally:
            _prebuild_building = False
        if preempted:
            stats['preempted'] += 1
            print('firmware prebuild: paused for a user compile,', row.get('key') or '?', 'will retry', flush=True)
            if tries < 3:
                todo.appendleft((row, tries + 1))
            continue
        res = None
        if not task.cancelled() and task.exception() is None:
            res = task.result()
        ok = isinstance(res, dict) and res.get('ok')
        stats['built' if ok else 'failed'] += 1
        print('firmware prebuild:', row.get('key') or '?', 'ok' if ok else 'failed', f'{time.perf_counter() - t1:.1f}s', flush=True)
        await asyncio.sleep(1)
    stats['seconds'] = round(time.perf_counter() - t0, 1)
    print('firmware prebuild: done', dict(stats), flush=True)

def _example_js() -> str:
    try:
        return (SITE / 'js' / 'examples.js').read_text(encoding='utf-8')
    except OSError:
        return ''

def _browser_network_request():
    """The compile body the page sends for the Wi-Fi remote: its sources plus its defines.

    Defines are read from examples.js and then sanitized by the same function a POST uses.
    """
    defines = diskkeep.defines_from_examples_js(_example_js())
    if not defines:
        return None
    root = SITE / 'examples' / 'remote'
    try:
        sketch = (root / 'remote.ino').read_text(encoding='utf-8')
        header = (root / 'remote_logic.h').read_text(encoding='utf-8')
    except OSError as e:
        print('netstack warm sources missing:', repr(e), flush=True)
        return None
    return {'sketch': sketch, 'files': {'remote_logic.h': header}, 'defines': defines}

async def _warm_netstack():
    """Build the network archive for the defines a browser compile looks up.

    Background, and a no-op when ``SIM_NETSTACK_WARM`` is off or the archive is already there.
    A compile that arrives while this is running waits for it instead of starting a second one.
    """
    global _netstack_warm_task
    if not diskkeep.netstack_warm_enabled():
        print('netstack warm off', flush=True)
        return
    _netstack_warm_task = asyncio.current_task()
    try:
        req = _browser_network_request()
        if not req:
            print('netstack warm skipped: browser defines not found', flush=True)
            return
        ident = _netstack_identity(req['defines'])
        if not ident:
            print('netstack warm skipped: toolchain or shim missing', flush=True)
            return
        present = _netstack_cached(req['defines'])
        plan = diskkeep.plan_netstack_warm(
            os.environ, _example_js(), cache_present=present,
            toolchain=ident['toolchain'], core=ident['core'],
            shim_hash=ident['shim_hash'], fqbn=ident['fqbn'])
        if plan['action'] != 'build':
            print('netstack warm', plan['action'], plan.get('key') or '', flush=True)
            return
        # plan['defines'] is the sanitized list a browser POST of the example looks up.
        req = {**req, 'defines': list(plan['defines'])}
        print('netstack warm building', plan['key'], 'defines', list(plan['defines']), flush=True)
        t0 = time.perf_counter()
        await _compile_request(req, queue=True, rebuild_netstack=True)
        ready = _netstack_cached(req['defines'])
        print('netstack warm', 'ready' if ready else 'not archived', plan['key'],
              f'{time.perf_counter() - t0:.1f}s', flush=True)
    finally:
        _netstack_warm_task = None
        # Waiters treat a live warm task as still ahead of them. Kick only after it is cleared.
        if _cqueue is not None:
            await _cqueue.kick()

def _limits():
    """diskkeep limits. With SIM_FIRMWARE_CACHE on, the firmware image cap is SIM_FIRMWARE_CACHE_MAX_MB (default 200)."""
    lim = diskkeep.Limits.from_env()
    if fwcache.enabled():
        import dataclasses
        lim = dataclasses.replace(lim, image_max_bytes=fwcache.cap_bytes())
    return lim

_FW_IDENT = None   # environment id for the firmware cache key: False when it cannot be worked out

def _fw_ident():
    """Toolchain + core + FQBN + shim sources + installed libraries, as one id. None means 'use the old key'."""
    global _FW_IDENT
    if _FW_IDENT is not None:
        return _FW_IDENT or None
    try:
        tc = _toolchain()
        if not tc:
            _FW_IDENT = False
            return None
        libs = fwcache.library_fingerprint(Path(os.environ.get('ARDUINO_DIRECTORIES_USER') or HOME / 'Arduino') / 'libraries')
        _FW_IDENT = fwcache.identity(toolchain=tc['fingerprint'], core=tc['core'], fqbn=FQBN, shim_ver=SHIM_VER, libs=libs)
    except Exception as e:
        print('firmware cache identity failed:', repr(e), flush=True)
        _FW_IDENT = False
    return _FW_IDENT or None

def _img_ready(plan) -> bool:
    """True when this plan's firmware is already built. With the firmware cache on the entry is also checked
    (size and sha256) and a bad one is removed so the build runs again."""
    img = plan['img']
    if not fwcache.enabled() or plan.get('board') == 'pico' or not plan.get('fw'):
        return img.exists()
    if not img.exists():
        return False
    ok, why = fwcache.validate(plan['bdir'])
    if ok:
        return True
    print('firmware cache: entry', plan['key'], 'rejected (' + why + '), rebuilding', flush=True)
    fwcache.purge(plan['bdir'])
    return False

def _warm_running() -> bool:
    task = _netstack_warm_task
    return task is not None and task is not asyncio.current_task() and not task.done()

def _build_key(sketch, files, defines, net, netmode, simlibs, board: str = 'esp32') -> str:
    if board == 'pico':
        blob = ['pico', sketch, files, PICO_FQBN]   # defines are not applied to Pico builds, so they are not part of the key
    else:
        ident = _fw_ident() if fwcache.enabled() else None
        if ident:
            return fwcache.firmware_key(sketch, files, defines, net, netmode, simlibs, ident)
        blob = [sketch, files, defines, net, netmode, FQBN, SHIM_VER if (net or simlibs) else '', simlibs]
    return hashlib.sha256(json.dumps(blob, sort_keys=True).encode()).hexdigest()[:16]

def _reject(log: str, status: int | None = None):
    """Learner-facing refusal. One server line: reason code and client id, nothing from the sketch."""
    code = 'flag' if log == diskkeep.FLAG_MSG else compileguard.reason_code(log)
    body = {'ok': False, 'log': log}
    if code:
        body['reason'] = code
        client = _reject_client.get() or 'anon'
        line = f'compile rejected reason={code} client={client}'
        if code == 'infra':
            problem = compileguard.sandbox_problem()
            if problem:
                line += ' ' + problem
        elif code == 'unknown_library':
            line += ' lib=' + compileguard.library_log_from_message(log)
        print(line)
    if status is None:
        return JSONResponse(body)
    return JSONResponse(body, status)

def _compile_plan(req: dict):
    """Sanitized sources and cache key, or a JSONResponse when the body is rejected."""
    sketch = req.get('sketch', '')
    files = req.get('files', {}) or {}
    if not isinstance(sketch, str) or not isinstance(files, dict) or not all(isinstance(v, str) for v in files.values()):
        return JSONResponse({'ok': False, 'log': 'bad request'}, 400)
    if not sketch.strip():
        return JSONResponse({'ok': False, 'log': 'Sketch is empty.'}, 400)
    if len(sketch) + sum(len(v) for v in files.values()) > MAX_BODY:
        return JSONResponse({'ok': False, 'log': 'sources too large'}, 413)
    # Anything but the exact word is the ESP32, so an unknown value can never choose a compiler.
    board = 'pico' if req.get('board') == 'pico' else 'esp32'
    if board == 'pico' and not (pico_enabled() and _pico_core_ready()):
        return JSONResponse({'ok': False, 'reason': 'pico_toolchain',
                             'log': 'This server has no Raspberry Pi Pico compiler installed.'})
    blocked = diskkeep.blocked_define_reason(req.get('defines'))
    if blocked:
        return _reject(blocked)
    if diskkeep.blocked_build_request(req):
        return _reject(diskkeep.FLAG_MSG)
    files = {k: v for k, v in files.items() if re.fullmatch(r'[A-Za-z0-9_.-]+\.(h|hpp|c|cpp|ino)', k) and k != 'sketch.ino'}
    if any(k.lower() == 'build_opt.h' or k.lower().startswith('build_opt.') for k in files):
        return _reject(diskkeep.FLAG_MSG)
    err = check_sources([sketch, *files.values()], set(files))
    if err:
        return _reject(compileguard.present_include_error(err))
    err = compileguard.fast_error(sketch, files)
    if err:
        return _reject(err)
    defines = diskkeep.sanitize_defines(req.get('defines'))
    if compileguard.needs_dependency_scan(sketch, files):
        err = compileguard.audit_texts(sketch, files, defines=defines)
        if err:
            return _reject(err)
    if board == 'pico':
        # No network stack and no simulator libraries: the firmware runs on an emulated chip, not in QEMU.
        key = _build_key(sketch, files, [], False, None, [], board='pico')
        bdir = BUILDS / key
        return {'sketch': sketch, 'files': files, 'defines': [], 'net': False, 'netmode': None,
                'simlibs': [], 'key': key, 'bdir': bdir, 'img': bdir / 'flash.bin', 'board': 'pico'}
    # Includes choose the stack. net and netShim on the request are ignored.
    net = bool(re.search(r'#include\s*[<"](WiFi|HTTPClient|WiFiUdp)\.h', sketch + ''.join(files.values())))
    netmode = 'lwip' if net else None
    allsrc = sketch + ''.join(files.values())
    simlibs = [n for h, n in (('Adafruit_NeoPixel.h', 'QemuNeoPixel'), ('DHT.h', 'QemuDHT')) if re.search(r'#\s*include\s*[<"]' + re.escape(h) + r'[>"]', allsrc) and (SHIMS / n).exists()]
    key = _build_key(sketch, files, defines, net, netmode, simlibs)
    bdir = BUILDS / key
    return {'sketch': sketch, 'files': files, 'defines': defines, 'net': net, 'netmode': netmode,
            'simlibs': simlibs, 'key': key, 'bdir': bdir, 'img': bdir / 'flash.bin', 'board': 'esp32',
            'fw': bool(fwcache.enabled() and _fw_ident())}

def _rate_limited():
    return JSONResponse({'ok': False, 'log': 'another compile is running, retry shortly', 'reason': 'rate'},
                        429, headers={'Retry-After': '3'})

class CompileQueue:
    """One compiler, FIFO waiters, same-tab presses rejected while that tab is already in flight.

    ``enter`` either returns a JSONResponse or a token. The token means this task holds
    ``lock`` and the caller must ``leave`` it. The condition is never held across ``lock.acquire``.
    """
    def __init__(self):
        self.cond = asyncio.Condition()
        self.lock = asyncio.Lock()
        self.waiters = []
        self.granted = None
        self.inflight = {}

    def _warm_ahead(self) -> bool:
        if _lock_owner == 'user':
            return False
        if _lock_owner == 'warm':
            return True
        return _warm_running()

    def _release_id(self, client_id: str):
        if not client_id:
            return
        n = self.inflight.get(client_id, 0) - 1
        if n <= 0:
            self.inflight.pop(client_id, None)
        else:
            self.inflight[client_id] = n

    def _drop(self, token):
        """Caller holds ``cond``."""
        try:
            self.waiters.remove(token)
        except ValueError:
            pass
        if self.granted is token:
            self.granted = None
        self._release_id(token.get('id') or '')
        self._wake()

    def _wake(self):
        """Caller holds ``cond``."""
        for w in self.waiters:
            w['event'].set()
        self.cond.notify_all()

    def _note_reason(self, token):
        idx = self.waiters.index(token) if token in self.waiters else 0
        if idx > 0:
            token['reason'] = 'build'
        elif self._warm_ahead():
            token['reason'] = 'warm-up'
        else:
            token['reason'] = 'build'
        token['log_reason'] = token['reason']

    async def view(self, client_id: str):
        if not client_id or not diskkeep.compile_queue_enabled():
            return None
        async with self.cond:
            for i, w in enumerate(self.waiters):
                if w['id'] != client_id:
                    continue
                reason = 'warm-up' if w.get('reason') == 'warm-up' else 'build'
                pos = i + 1
                return {'reason': reason, 'position': pos, 'queued': len(self.waiters),
                        'message': diskkeep.compile_wait_message(reason, pos)}
        return None

    async def kick(self):
        async with self.cond:
            self._wake()

    async def enter(self, client_id: str):
        timeout = diskkeep.compile_queue_timeout_s()
        limit = diskkeep.compile_queue_max()
        async with self.cond:
            same = bool(client_id) and self.inflight.get(client_id, 0) > 0
            decision = diskkeep.plan_compile_admit(
                enabled=True, same_client_busy=same, waiting=len(self.waiters), limit=limit,
                locked=self.lock.locked() or self.granted is not None,
                warm_running=self._warm_ahead())
            if decision == 'rate':
                return _rate_limited()
            if decision == 'full':
                return JSONResponse({'ok': False, 'log': diskkeep.compile_busy_message(len(self.waiters)), 'reason': 'full'}, 429)
            if client_id:
                self.inflight[client_id] = self.inflight.get(client_id, 0) + 1
            if decision == 'go':
                token = {'id': client_id, 'reason': 'build', 'log_reason': 'build', 't0': None, 'event': asyncio.Event()}
                self.granted = token
            else:
                token = {'id': client_id, 'reason': 'warm-up' if self._warm_ahead() else 'build',
                         'log_reason': 'warm-up' if self._warm_ahead() else 'build',
                         't0': time.perf_counter(), 'event': asyncio.Event()}
                self.waiters.append(token)
        if decision == 'go':
            await self.lock.acquire()
            return token
        deadline = time.monotonic() + timeout
        while True:
            async with self.cond:
                head = bool(self.waiters) and self.waiters[0] is token
                ready = head and not self.lock.locked() and self.granted is None and not self._warm_ahead()
                if ready:
                    self.waiters.pop(0)
                    self.granted = token
                    break
                if token not in self.waiters:
                    return JSONResponse({'ok': False, 'log': diskkeep.compile_timeout_message(timeout), 'reason': 'timeout'}, 429)
                self._note_reason(token)
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return self._timeout(token, timeout)
                token['event'].clear()
            try:
                await asyncio.wait_for(token['event'].wait(), remaining)
            except (asyncio.TimeoutError, TimeoutError):
                async with self.cond:
                    head = bool(self.waiters) and self.waiters[0] is token
                    ready = head and not self.lock.locked() and self.granted is None and not self._warm_ahead()
                    if ready:
                        self.waiters.pop(0)
                        self.granted = token
                        break
                    return self._timeout(token, timeout)
        await self.lock.acquire()
        return token

    def _timeout(self, token, timeout):
        """Caller holds ``cond``."""
        reason = token.get('log_reason') or token.get('reason') or 'build'
        waited = time.perf_counter() - (token.get('t0') or time.perf_counter())
        self._drop(token)
        print(diskkeep.compile_wait_log(waited, reason))
        return JSONResponse({'ok': False, 'log': diskkeep.compile_timeout_message(timeout), 'reason': 'timeout'}, 429)

    async def leave(self, token):
        if self.lock.locked():
            self.lock.release()
        async with self.cond:
            if self.granted is token:
                self.granted = None
            self._release_id(token.get('id') or '')
            reason = token.get('log_reason') or token.get('reason') or 'build'
            t0 = token.get('t0')
            token['t0'] = None
            self._wake()
        if t0 is not None:
            waited = time.perf_counter() - t0
            if waited >= 0.05:
                print(diskkeep.compile_wait_log(waited, reason))

def _install_queue():
    """Bind the compiler lock to a queue. Call again inside a fresh event loop (tests)."""
    global _compile_lock, _cqueue
    q = CompileQueue()
    _cqueue = q
    _compile_lock = q.lock

_install_queue()

@app.post('/api/compile')
async def compile_(req: dict, request: Request, response: Response):
    # A body with no parts list is a code-only compile and is allowed. A named
    # circuit that uses a locked part is 403 for a guest. Signed-in and
    # flag-off requests are not checked.
    denied = guestparts.reject(req if isinstance(req, dict) else {}, request.cookies)
    if denied is not None:
        return denied
    return await _compile_request(req, client_id=_client_id_from(request),
                                  compile_id=_compile_id_from(request), response=response)

async def _legacy_busy(client_id: str):
    """SIM_COMPILE_QUEUE=0: 429 while a user compile holds the lock; block on the warm-up."""
    while True:
        gate = diskkeep.compile_gate(locked=_compile_lock.locked(), queue=False, warm_running=_warm_running())
        if gate == 'retry':
            return JSONResponse({'ok': False, 'log': 'another compile is running, retry shortly'}, 429, headers={'Retry-After': '3'})
        if gate != 'wait':
            return None
        task = _netstack_warm_task
        if task is None or task.done():
            return None
        if client_id:
            _legacy_warm.add(client_id)
        t0 = time.perf_counter()
        try:
            await asyncio.wait_for(asyncio.shield(task), _compile_timeout_s())
        except asyncio.TimeoutError:
            print(diskkeep.compile_wait_log(time.perf_counter() - t0, 'warm-up'))
            return JSONResponse({'ok': False, 'log': 'network stack is still warming, retry shortly'})
        else:
            waited = time.perf_counter() - t0
            if waited >= 0.05:
                print(diskkeep.compile_wait_log(waited, 'warm-up'))
        finally:
            _legacy_warm.discard(client_id)

async def _compile_holding_lock(owner, plan, *, rebuild_netstack: bool = False):
    """Caller holds ``_compile_lock``. Runs the compile, or returns a cache hit / low-disk response."""
    global _lock_owner
    _lock_owner = owner
    try:
        if _img_ready(plan) and not (rebuild_netstack and not _netstack_cached(plan['defines'])):
            return _attach_notice(
                _cached_compile(plan['key'], plan['bdir'], plan['net'], plan['netmode'], plan['board']),
                plan['sketch'], plan['files'])
        roots = _cache_roots()
        try:
            diskkeep.prepare_for_compile(builds=BUILDS, cache_roots=roots, temp_roots=[Path(tempfile.gettempdir())],
                                         limits=_limits(), keep_images=set(_live_images),
                                         netstack_root=diskkeep.netstack_root_from_env())
        except diskkeep.LowDisk as e:
            return JSONResponse({'ok': False, 'log': e.message}, 507)
        started = time.time() - 2
        try:
            with diskkeep.request_build_dir() as work:
                return await _compile_in(work, plan['bdir'], plan['key'], plan['sketch'], plan['files'],
                                         plan['defines'], plan['net'], plan['netmode'], plan['simlibs'],
                                         board=plan['board'])
        finally:
            try:
                diskkeep.forget_sketch_builds_since(roots, started)
            except Exception as e:
                print('sketch cache cleanup failed:', repr(e))
    finally:
        _lock_owner = None
        rec = _progress_current()
        if rec is not None:
            rec['active'] = False
            rec['updated'] = time.time()

def _attach_notice(result, sketch, files):
    """``net_blocked_notice`` on a successful compile body. Failures stay as they are."""
    if isinstance(result, dict) and result.get('ok'):
        result['net_blocked_notice'] = compileguard.net_blocked_notice(sketch, files)
    return result

def _stamp_progress(result, response=None):
    """Add the server compile id to the body and to ``X-Compile-Id``."""
    rec = _progress_current()
    if rec is None:
        return result
    pid = rec['id']
    if response is not None:
        response.headers['X-Compile-Id'] = pid
    if isinstance(result, dict):
        result['compile_id'] = pid
        result['progressId'] = pid
        if _compiler_log_text(result.get('log')):
            result['log'] = _tag_compile_log(result['log'], pid)
        return result
    if isinstance(result, JSONResponse):
        try:
            payload = json.loads(result.body)
        except (TypeError, json.JSONDecodeError):
            result.headers['X-Compile-Id'] = pid
            return result
        if isinstance(payload, dict):
            payload['compile_id'] = pid
            payload['progressId'] = pid
            if _compiler_log_text(payload.get('log')):
                payload['log'] = _tag_compile_log(payload['log'], pid)
            headers = {key: value for key, value in result.headers.items()
                       if key.lower() not in ('content-length', 'content-type')}
            headers['X-Compile-Id'] = pid
            return JSONResponse(payload, result.status_code, headers=headers)
        result.headers['X-Compile-Id'] = pid
    return result

async def _compile_request(req: dict, *, queue: bool = False, rebuild_netstack: bool = False,
                           client_id: str = '', compile_id: str = '', response=None):
    """Run one compile against its own progress record.

    The compile id is always ``secrets.token_urlsafe(16)``. An id from the
    client (header or ``?id=``) is ignored. Two requests never share a stage log.
    """
    del compile_id
    token = _bind_progress(client_id, '')
    client_token = _reject_client.set(client_id or 'anon')
    try:
        result = await _compile_request_inner(
            req, queue=queue, rebuild_netstack=rebuild_netstack, client_id=client_id)
        if isinstance(result, dict) and result.get('ok') and 'net_blocked_notice' not in result:
            sketch = req.get('sketch') if isinstance(req.get('sketch'), str) else ''
            files = req.get('files') if isinstance(req.get('files'), dict) else {}
            result['net_blocked_notice'] = compileguard.net_blocked_notice(sketch, files)
        return _stamp_progress(result, response)
    finally:
        _reject_client.reset(client_token)
        _unbind_progress(token)

async def _compile_request_inner(req: dict, *, queue: bool = False, rebuild_netstack: bool = False, client_id: str = ''):
    plan = _compile_plan(req)
    if isinstance(plan, JSONResponse):
        return plan
    # A firmware hit does not wait, and it does not count as this tab's in-flight compile.
    if _img_ready(plan) and not rebuild_netstack:
        return _attach_notice(
            _cached_compile(plan['key'], plan['bdir'], plan['net'], plan['netmode'], plan['board']),
            plan['sketch'], plan['files'])
    if queue:
        # The startup warm-up. It may wait for a user compile, then it owns the lock.
        try:
            async with _compile_lock:
                return await _compile_holding_lock('warm', plan, rebuild_netstack=rebuild_netstack)
        finally:
            # The lock is already released. Health recovers only after that.
            _compile_worker_clear()
            if _cqueue is not None:
                await _cqueue.kick()
    if not diskkeep.compile_queue_enabled():
        denied = await _legacy_busy(client_id)
        if denied is not None:
            return denied
        try:
            async with _compile_lock:
                return await _compile_holding_lock('user', plan, rebuild_netstack=rebuild_netstack)
        finally:
            _compile_worker_clear()
            if _cqueue is not None:
                await _cqueue.kick()
    token = await _cqueue.enter(client_id)
    if not isinstance(token, dict):
        return token
    try:
        return await _compile_holding_lock('user', plan, rebuild_netstack=rebuild_netstack)
    finally:
        # Always free the queue slot, including when the compile timed out or raised.
        try:
            await _cqueue.leave(token)
        finally:
            _compile_worker_clear()

def _cached_compile(key, bdir, net, netmode, board: str = 'esp32'):
    t0 = time.perf_counter()
    try: diskkeep.touch_firmware(bdir / 'flash.bin')
    except OSError: pass
    try: log = sanitize((bdir / 'log.txt').read_text())
    except OSError: log = ''
    log = diskkeep.cached_build_log(log, time.perf_counter() - t0)
    if fwcache.enabled() and board != 'pico':
        log = 'Using cached build\n' + log
    return {'ok': True, 'id': key, 'cached': True, 'log': log, 'netShim': net, 'net': netmode, 'board': board}

def _pico_core_ready() -> bool:
    """True when arduino-cli and the Raspberry Pi Pico core are both on this machine."""
    if not CLI or not Path(CLI).is_file():
        return False
    # The compile uses the data directory that holds the ESP32 core, so the Pico core has to be in that one.
    data = compileguard.arduino_data_dir()
    if data is not None:
        return (data / 'packages' / 'rp2040' / 'hardware' / 'rp2040').is_dir()
    # A machine with no ESP32 core at all (a development machine set up for the Pico only).
    for c in (os.environ.get('ARDUINO_DIRECTORIES_DATA'), os.environ.get('ARDUINO_DATA_DIR'),
              str(HOME / '.arduino15'), str(HOME / '.esp32lab' / 'arduino15')):
        if c and (Path(c) / 'packages' / 'rp2040' / 'hardware' / 'rp2040').is_dir():
            return True
    return False

def pico_image(outdir: Path) -> Path:
    """The UF2 arduino-cli produced for a Pico sketch, checked before it is published."""
    found = sorted(outdir.glob('*.ino.uf2'))
    if not found:
        raise RuntimeError('no Pico firmware produced')
    image = found[0]
    size = image.stat().st_size
    with open(image, 'rb') as f:
        head = f.read(4)
    if head != UF2_MAGIC or size % 512 or not 0 < size <= PICO_MAX_IMAGE:
        raise RuntimeError('the Pico firmware file is not a valid UF2')
    return image

_TC = None
_HEADERS = None
_NET_LIBS = ('QemuEth', 'Network', 'HTTPClient', 'NetworkClientSecure')

def _arduino_data() -> Path:
    for c in (os.environ.get('ARDUINO_DIRECTORIES_DATA'), os.environ.get('ARDUINO_DATA_DIR'),
              str(HOME / '.arduino15'), str(HOME / '.esp32lab' / 'arduino15')):
        if c and (Path(c) / 'packages' / 'esp32').is_dir():
            return Path(c)
    return HOME / '.arduino15'

def _toolchain():
    """esp32 core version, a fingerprint that changes when the compiler moves, and gcc-ar."""
    global _TC
    if _TC is not None:
        return _TC or None
    data = _arduino_data()
    plats = sorted((data / 'packages/esp32/hardware/esp32').glob('*/platform.txt'))
    gccs = sorted((data / 'packages/esp32/tools/esp-x32').glob('*/bin/xtensa-esp32-elf-g++'))
    if not plats or not gccs:
        _TC = False
        return None
    core = ''
    for line in plats[-1].read_text(errors='replace').splitlines():
        if line.startswith('version='):
            core = line.split('=', 1)[1].strip()
            break
    gcc = gccs[-1]
    ar = gcc.parent / 'xtensa-esp32-elf-gcc-ar'
    try:
        ver = subprocess.check_output([str(gcc), '--version'], text=True, timeout=30).splitlines()[0].strip()
    except (OSError, subprocess.SubprocessError):
        _TC = False
        return None
    if not ar.is_file() or not core:
        _TC = False
        return None
    _TC = {'core': core, 'fingerprint': f'{core}|{ver}|{gcc}', 'ar': ar}
    return _TC

def _collect_headers(lib: Path) -> set:
    src = lib / 'src' if (lib / 'src').is_dir() else lib
    names = set()
    if not src.is_dir():
        return names
    for header in src.rglob('*'):
        if header.is_file() and not header.is_symlink() and header.suffix.lower() in {'.h', '.hpp', '.hh'}:
            names.add(header.name)
    return names

def _header_index():
    """Headers the network archive provides, and headers that belong to some other library."""
    global _HEADERS
    if _HEADERS is not None:
        return _HEADERS
    net, other = set(), set()
    roots = list((_arduino_data() / 'packages/esp32/hardware/esp32').glob('*/libraries'))
    roots.append(Path(os.environ.get('ARDUINO_DIRECTORIES_USER') or HOME / 'Arduino') / 'libraries')
    roots.append(SHIMS)
    for root in roots:
        if not root.is_dir():
            continue
        for lib in root.iterdir():
            if not lib.is_dir() or lib.is_symlink():
                continue
            headers = _collect_headers(lib)
            if lib.name in _NET_LIBS:
                net |= headers
            else:
                other |= headers
    _HEADERS = (net, other - net)
    return _HEADERS

def _netstack_covers(sketch: str, files: dict) -> bool:
    """True when every included library header is part of the prebuilt network stack."""
    _net, other = _header_index()
    for match in INC_RE.finditer(sketch + ''.join(files.values())):
        arg = match.group(1).strip()
        found = re.match(r'^[<"]([^<>"]+)[>"]', arg)
        if not found:
            continue
        if found.group(1).rsplit('/', 1)[-1] in other:
            return False
    return True

def _netstack_identity(defines):
    tc = _toolchain()
    shim = SHIMS / 'QemuEth'
    if not tc or not shim.is_dir():
        return None
    # Same sanitizer a browser POST goes through, so a warm-up and a later lookup share one key.
    return {'toolchain': tc['fingerprint'], 'core': tc['core'], 'shim_hash': diskkeep.source_tree_hash(shim),
            'fqbn': FQBN, 'defines': tuple(diskkeep.sanitize_defines(defines))}

def _netstack_cached(defines) -> bool:
    ident = _netstack_identity(defines)
    if not ident:
        return False
    root = diskkeep.netstack_root_from_env()
    return diskkeep.find_netstack(root, diskkeep.netstack_key(**ident)) is not None

def _seed_libraries_cache(sketch_dir: Path, payload: bytes) -> None:
    folder = compileguard.active_cache_dir() / 'sketches' / diskkeep.request_sketch_hash(sketch_dir)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'libraries.cache').write_bytes(payload)

def _extract_netstack(entry: Path, dest: Path) -> list:
    tc = _toolchain()
    manifest = json.loads((entry / 'manifest.json').read_text())
    dest.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run([str(tc['ar']), 'x', str(entry / 'libnetstack.a')], cwd=dest,
                          capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or 'ar x failed')[-400:])
    paths = []
    for name in manifest.get('objects') or []:
        obj = dest / name
        if not obj.is_file():
            raise FileNotFoundError(name)
        paths.append(obj.resolve())
    if not paths:
        raise RuntimeError('empty netstack archive')
    return paths

def _harvest_netstack(sketch_dir: Path, defines):
    """Archive the QemuEth/Network/HTTPClient/NetworkClientSecure objects from this compile."""
    ident = _netstack_identity(defines)
    tc = _toolchain()
    if not ident or not tc:
        return None
    build = compileguard.active_cache_dir() / 'sketches' / diskkeep.request_sketch_hash(sketch_dir)
    libs = build / 'libraries'
    cache_file = build / 'libraries.cache'
    if not libs.is_dir() or not cache_file.is_file():
        return None
    extra = [p.name for p in libs.iterdir() if p.is_dir() and p.name not in _NET_LIBS]
    if extra:
        return None
    objects = []
    for name in _NET_LIBS:
        folder = libs / name
        if folder.is_dir():
            objects.extend(sorted(folder.glob('*.o')))
    if not objects:
        return None
    key = diskkeep.netstack_key(**ident)
    root = diskkeep.netstack_root_from_env()
    staging = root / f'.{key}.objs'
    if staging.exists():
        shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    try:
        staged = []
        for obj in objects:
            dest = staging / obj.name
            shutil.copyfile(obj, dest)
            staged.append(dest)
        archive = staging / 'libnetstack.a'
        proc = subprocess.run([str(tc['ar']), 'rcs', str(archive), *[str(p) for p in staged]],
                              capture_output=True, text=True, timeout=60)
        if proc.returncode != 0 or not archive.is_file():
            print('netstack archive failed:', (proc.stderr or '')[-400:])
            return None
        manifest = {'objects': [p.name for p in staged], 'core': ident['core'], 'shim': ident['shim_hash'],
                    'fqbn': ident['fqbn'], 'defines': list(ident['defines'])}
        return diskkeep.publish_netstack(root, key, archive, cache_file.read_bytes(), manifest)
    finally:
        shutil.rmtree(staging, ignore_errors=True)

def _signal_compile_group(proc, sig) -> None:
    """Signal the compile process group. Never signal this server's own group."""
    pid = getattr(proc, 'pid', None)
    if not pid or pid <= 0:
        return
    try:
        pgid = os.getpgid(pid)
    except ProcessLookupError:
        return
    if pgid <= 0 or pgid == os.getpgrp():
        try:
            proc.send_signal(sig)
        except (ProcessLookupError, OSError):
            pass
        return
    try:
        os.killpg(pgid, sig)
    except (ProcessLookupError, PermissionError, OSError):
        try:
            proc.send_signal(sig)
        except (ProcessLookupError, OSError):
            pass


def _close_compile_transport(proc) -> None:
    """Drop the pipes so Process.wait can finish after the children are gone."""
    transport = getattr(proc, '_transport', None)
    if transport is None:
        return
    try:
        transport.close()
    except Exception:
        pass


async def _kill_compile_group(proc, grace: float) -> None:
    """SIGTERM the compile process group, then SIGKILL if it is still alive.

    Every wait is bounded. A child that still holds stdout used to make
    ``Process.wait`` block forever after only the parent was killed.
    """
    import signal
    if proc is None or proc.returncode is not None:
        return
    grace = max(0.0, float(grace))
    deadline = time.monotonic() + grace
    try:
        if proc.returncode is None:
            _signal_compile_group(proc, signal.SIGTERM)
            try:
                await asyncio.wait_for(proc.wait(), max(0.0, deadline - time.monotonic()))
                return
            except (asyncio.TimeoutError, TimeoutError):
                pass
        # The parent may already be dead while a child still holds the pipes.
        # That is what makes Process.wait hang, so the group is killed either way.
        _signal_compile_group(proc, signal.SIGKILL)
        _close_compile_transport(proc)
        try:
            await asyncio.wait_for(proc.wait(), max(0.05, deadline - time.monotonic()))
        except (asyncio.TimeoutError, TimeoutError):
            if proc.returncode is None:
                print('compile timeout: process group did not exit', proc.pid)
    except (asyncio.CancelledError, KeyboardInterrupt):
        _signal_compile_group(proc, signal.SIGKILL)
        _close_compile_transport(proc)
        raise
    except Exception as e:
        print('compile kill failed:', repr(e))
        _close_compile_transport(proc)


async def _compile_in(work, bdir, key, sketch, files, defines, net, netmode, simlibs, *, board: str = 'esp32'):
    """Run arduino-cli with --output-dir inside `work`. The caller deletes `work` and the sketch build tree."""
    sk = work / 'sketch'; out = work / 'out'
    sk.mkdir(parents=True); out.mkdir()
    (sk / 'sketch.ino').write_text(sketch)
    for name, content in files.items():
        if re.fullmatch(r'[A-Za-z0-9_.-]+\.(h|hpp|c|cpp|ino)', name) and name != 'sketch.ino':
            (sk / name).write_text(content)
    refusal = compileguard.sandbox_refusal()
    if refusal:
        return _reject(refusal)
    if not diskkeep.flags_are_safe(defines):
        return _reject(diskkeep.FLAG_MSG)
    scanned = compileguard.scan_sketch_dir(sk, defines=defines)
    if scanned:
        return _reject(scanned)
    # --build-path is intentionally not set. On arduino-cli 1.x it disables the core cache and
    # rebuilds the ESP32 core on every sketch (minutes, not the ~8 s warm Blink).
    # The shared cache is read-only in the sandbox. This build writes a private scratch.
    scratch = compileguard.begin_build_scratch(work)
    try:
        return await _compile_sandboxed(
            work, bdir, key, sketch, files, defines, net, netmode, simlibs, sk, out, scratch, board=board)
    finally:
        compileguard.end_build_scratch(scratch)

async def _compile_sandboxed(work, bdir, key, sketch, files, defines, net, netmode, simlibs, sk, out, scratch,
                            *, board: str = 'esp32'):
    """Compile with ``scratch`` as the only writable Arduino cache."""
    _begin_progress()
    use_stack = False
    objs = []
    covered = netmode == 'lwip' and _netstack_covers(sketch, files)
    if covered:
        ident = _netstack_identity(defines)
        hit = None
        if ident:
            hit = diskkeep.find_netstack(diskkeep.netstack_root_from_env(), diskkeep.netstack_key(**ident))
        if hit:
            try:
                objs = _extract_netstack(hit, work / 'netobjs')
                _seed_libraries_cache(sk, (hit / 'libraries.cache').read_bytes())
                use_stack = True
                _stage('Using cached network stack...')
            except (OSError, RuntimeError, json.JSONDecodeError, FileNotFoundError) as e:
                print('netstack cache unusable:', repr(e))
        if not use_stack:
            _stage('Building network stack (first time, about 40 s)...')
    else:
        _stage('Compiling sketch...')
    pico = board == 'pico'
    cmd = [CLI, 'compile', '-b', PICO_FQBN if pico else FQBN, '--output-dir', str(out), '--warnings', 'none']
    c_flags = cpp_flags = diskkeep.extra_flags_value(defines) if defines else ''
    elf_flags = ''
    if netmode == 'lwip':
        # Object files go in compiler.c.elf.extra_flags, which the link recipe places before
        # --start-group and core.a. build.extra_libs is after core.a and lets core.a win weak
        # symbols (the image grew by about 76 bytes). One libstdc++ COMDAT,
        # basic_string::_M_dispose, can still differ by a few bytes from a full link.
        elf_flags = '-Wl,--wrap=lwip_getaddrinfo,--wrap=lwip_connect'
        if use_stack:
            elf_flags += ' ' + ' '.join(str(p) for p in objs)
        cmd += ['--library', str(SHIMS / 'QemuEth')]
    if pico:
        # The pinned-compiler recipe names the ESP32 toolchain. The Pico core's own recipe is used as it
        # is, and per-project defines are not applied to Pico builds yet.
        recipe = None
    else:
        try:
            recipe = compileguard.toolchain_recipe(c_flags=c_flags, cpp_flags=cpp_flags, elf_flags=elf_flags)
        except compileguard.ToolchainError:
            return _reject(compileguard.SANDBOX_MSG)
    if recipe:
        # The real xtensa-esp-elf binaries, not the Rust wrappers that need /proc/self/exe.
        # ``prop`` must not be named ``key``: that name is the firmware id.
        for prop, val in recipe:
            cmd += ['--build-property', prop + '=' + val]
    elif not pico:
        if defines:
            cmd += ['--build-property', 'compiler.cpp.extra_flags=' + cpp_flags,
                    '--build-property', 'compiler.c.extra_flags=' + c_flags]
        if elf_flags:
            cmd += ['--build-property', 'compiler.c.elf.extra_flags=' + elf_flags]
    if netmode != 'lwip' and net:
        cmd += ['--library', str(SHIMS / 'QemuNet')]
    for n in simlibs: cmd += ['--library', str(SHIMS / n)]   # simulator back ends: NeoPixel show() -> UART frame, DHT read() -> lock-step bits
    if use_stack:
        # Library discovery would rebuild QemuEth, Network, HTTPClient and NetworkClientSecure
        # into the sketch tree, which is deleted after every compile.
        cmd += ['--skip-libraries-discovery']
    cmd.append(str(sk))
    t0 = (_progress_current() or {}).get('t0') or time.time()
    cmd[2:2] = ['-v', '--no-color']
    # The scratch config keeps directories.data from the operator file and
    # points build_cache.path at this build only. arduino-cli 1.6 has no cache flag.
    cmd[1:1] = ['--config-file', str(compileguard.write_scratch_config(scratch, work))]
    wrapped, wrap_err = compileguard.wrap_command(
        cmd, work=work, read_only=compileguard._ro_for(work), read_write=compileguard._rw_for(work))
    if wrap_err:
        return _reject(wrap_err)
    cmd = wrapped
    # bwrap and docker are the host process. Their environ is visible in
    # /proc/<pid>/environ, so they do not inherit the server environment.
    # An unsandboxed compiler is that process too: minimal env, not os.environ.
    if Path(cmd[0]).name == 'bwrap':
        spawn_env = compileguard.host_sandbox_env()
    else:
        spawn_env = compileguard._direct_compiler_env()
    cmd, seccomp_fds = compileguard.attach_seccomp(cmd)
    if cmd is None:
        compileguard.close_fds(seccomp_fds)
        return _reject(compileguard.SANDBOX_MSG)
    cmd = compileguard.limit_argv(cmd)
    limits = compileguard.job_limits()
    cgroup = compileguard.prepare_pids_cgroup(limits['nproc']) if Path(cmd[0]).name == 'bwrap' else None
    enforced = _compile_timeout_enforced()
    timeout = _compile_timeout_s()
    grace = _compile_kill_grace_s()
    # A new session makes this process the leader of its own group, so a timeout
    # can signal bwrap (or an unsandboxed compiler) and the children it spawned.
    # The flag defaults on. ``0`` keeps the compiler in this process's session
    # and does not arm the 504 deadline. The sandbox wall clock still applies.
    # bwrap --unshare-all puts the compilers in a pid namespace that ends when bwrap does.
    try:
        if _prebuild_building and _lock_owner == 'warm' and shutil.which('nice'):
            cmd = ['nice', '-n', '10', *cmd]   # background example builds yield the CPU to everything else
        p = await asyncio.create_subprocess_exec(
            *cmd, env=spawn_env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            pass_fds=seccomp_fds, start_new_session=enforced)
        pid = getattr(p, 'pid', None)
        if pid:
            compileguard.assign_pids_cgroup(cgroup, pid)
    except Exception:
        compileguard.release_pids_cgroup(cgroup)
        raise
    finally:
        compileguard.close_fds(seccomp_fds)
    if enforced:
        _compile_worker_begin(timeout)
    captured = compileguard.OutputCap(limits['output_bytes'])
    prefix = str(sk) + '/'
    async def _pump():
        await asyncio.gather(
            _absorb_compile_stream(getattr(p, 'stdout', None), captured, prefix),
            _absorb_compile_stream(getattr(p, 'stderr', None), captured, prefix))
        await p.wait()
    wall = compileguard.compile_wall_s()
    # Enforcement on: the 504 deadline and the sandbox wall, whichever is sooner.
    # Enforcement off: only the sandbox wall. That wait is not an HTTP 504.
    wait_s = min(timeout, wall) if enforced else wall
    timed_out = False
    try:
        await asyncio.wait_for(_pump(), wait_s)
    except (asyncio.TimeoutError, TimeoutError):
        timed_out = True
        if enforced:
            _note_compile_timeout()
    finally:
        if p.returncode is None:
            if enforced:
                await _kill_compile_group(p, grace)
            else:
                p.kill()
                try:
                    await p.wait()
                except Exception:
                    pass
        compileguard.release_pids_cgroup(cgroup)
    if timed_out:
        if enforced:
            return _compile_timeout_response()
        stages = (_progress_current() or {}).get('stages') or ''
        return JSONResponse({'ok': False, 'log': stages + sanitize(captured.text()) + f'\ncompile timed out ({wait_s:.0f}s) - the first build after a restart compiles the {"Pico" if pico else "ESP32"} core; press Run again.'})
    body = captured.text().replace(str(sk) + '/', '')
    stages = (_progress_current() or {}).get('stages') or ''
    log = stages + sanitize(body)
    if netmode == 'lwip' and use_stack:
        tag = '(+QemuEth: open_eth + lwIP, cached network stack)'
    elif netmode == 'lwip':
        tag = '(+QemuEth: open_eth + lwIP)'
    elif net:
        tag = '(+QemuNet shim)'
    else:
        tag = ''
    log += f'\n[{time.time() - t0:.1f}s] compile{(" " + tag) if tag else ""}\n'
    if p.returncode != 0:
        return JSONResponse({'ok': False, 'log': log, 'netShim': net, 'net': netmode, 'board': board})
    if covered and not use_stack:
        try: _harvest_netstack(sk, defines)
        except Exception as e: print('netstack harvest failed:', repr(e))
    try:
        produced = pico_image(out) if pico else merged_image(out)
    except RuntimeError as e:
        return JSONResponse({'ok': False, 'log': log + '\n' + str(e), 'board': board})
    # A Pico build is published under the same name as an ESP32 image, so the cache's size and age
    # limits cover it. What tells them apart is the file itself: a UF2 starts with its own marker.
    if fwcache.enabled() and not pico:
        try:
            fwcache.publish(bdir, produced, log, netmode or '')
        except Exception as e:
            # The cache is an extra. This Run still needs its image, so publish the old way.
            print('firmware cache publish failed, using the plain publish:', repr(e), flush=True)
            diskkeep.publish_firmware(bdir, produced, log, netmode or '')
    else:
        diskkeep.publish_firmware(bdir, produced, log, netmode or '')
    return _attach_notice(
        {'ok': True, 'id': key, 'cached': False, 'log': log, 'netShim': net, 'net': netmode, 'board': board},
        sketch, files)

# ---------------- raw Ethernet frame tap (real lwIP UDP <-> browser mock devices) ----------------
import socket, struct
udp_taps = {}
def free_udp_port():
    s_ = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s_.bind(('127.0.0.1', 0)); p_ = s_.getsockname()[1]; s_.close(); return p_
def ip_csum(b):
    if len(b) % 2: b += b'\0'
    t = sum(struct.unpack('!%dH' % (len(b) // 2), b)); t = (t >> 16) + (t & 0xffff); t += t >> 16
    return (~t) & 0xffff
class FrameTap(asyncio.DatagramProtocol):
    """QEMU ``-netdev dgram`` carries whole Ethernet frames over a unix datagram socket. We watch the hub for
    IPv4/UDP datagrams that the guest sends to non-slirp addresses (LAN devices like the Eco plug at 10.13.37.2,
    or broadcasts), hand them to the browser's mock devices and inject the replies as frames that appear to come
    from the device via the gateway."""
    GW_MAC = bytes.fromhex('525500000202')   # overwritten from observed frames
    def __init__(self, ws, log=None): self.ws = ws; self.peer = None; self.tr = None; self.n = 0; self.ctx = {}; self.gw = self.GW_MAC; self.log = log; self.gmac = None
    def connection_made(self, tr): self.tr = tr
    def datagram_received(self, f, addr):
        if self.log:
            try: self.observe(f)
            except Exception as e: print('netlog observe:', repr(e))
        if len(f) < 42 or f[12:14] != b'\x08\x00': return
        ip = f[14:]; ihl = (ip[0] & 15) * 4
        if ip[9] != 17: return
        src, dst = socket.inet_ntoa(ip[12:16]), socket.inet_ntoa(ip[16:20])
        if dst.startswith('10.0.2.') or src.startswith('10.0.2.') is False: return
        if dst.startswith('224.') or dst == '10.0.2.255': return
        sport, dport, ln = struct.unpack('!HHH', ip[ihl:ihl + 6]); data = ip[ihl + 8: ihl + ln]
        if dport in (67, 68, 53): return
        if f[0:6] != b'\xff' * 6: self.gw = f[0:6]
        self.n += 1; self.ctx[self.n] = (f[6:12], src, sport)
        if self.log: self.log('udp', f'UDP send {src}:{sport} -> {dst}:{dport} {len(data)} B', hex=data[:48].hex())
        asyncio.ensure_future(self.ws.send_json({'t': 'net', 'k': 'udp', 'via': 'lwip', 'id': self.n, 'src': src, 'dst': dst, 'sport': sport, 'dport': dport, 'hex': data.hex()}))
    def observe(self, f):
        """Passive decode of every frame on the hub for the Network log (DHCP, DNS, TCP connects/resets, ARP misses)."""
        if len(f) < 34 or f[12:14] != b'\x08\x00': return
        ip = f[14:]; ihl = (ip[0] & 15) * 4; proto = ip[9]
        src, dst = socket.inet_ntoa(ip[12:16]), socket.inet_ntoa(ip[16:20])
        l4 = ip[ihl:]
        if proto == 17 and len(l4) >= 8:
            sport, dport = struct.unpack('!HH', l4[:4]); d = l4[8:]
            if 67 in (sport, dport) and len(d) >= 240:
                yi = socket.inet_ntoa(d[16:20]); mt = None; i = 240
                while i < len(d) and d[i] != 255:
                    if d[i] == 0: i += 1; continue
                    if i + 1 >= len(d): break
                    if d[i] == 53: mt = d[i + 2]
                    i += 2 + d[i + 1]
                nm = {1: 'DISCOVER', 2: 'OFFER', 3: 'REQUEST', 5: 'ACK', 6: 'NAK', 7: 'RELEASE'}.get(mt, str(mt))
                self.log('dhcp', f'DHCP {nm}' + (f' -> IP {yi}' if mt in (2, 5) else ''), ok=mt != 6)
            elif 53 in (sport, dport) and len(d) > 12:
                qd, an = struct.unpack('!HH', d[4:8]); i = 12; labels = []
                while i < len(d) and d[i]: labels.append(d[i + 1:i + 1 + d[i]].decode('latin-1')); i += 1 + d[i]
                name = '.'.join(labels)
                if dport == 53: self.log('dns', f'DNS query {name}')
                else:
                    rc = d[3] & 15; ans = ''
                    j = i + 5
                    for _ in range(an):
                        if j + 12 > len(d): break
                        j += 2 if d[j] & 0xc0 == 0xc0 else len(d)
                        t_, _c, _ttl, rl = struct.unpack('!HHIH', d[j:j + 10]); j += 10
                        if t_ == 1 and rl == 4: ans = socket.inet_ntoa(d[j:j + 4]); break
                        j += rl
                    self.log('dns', f'DNS answer {name} -> {ans or "NXDOMAIN/none (rcode %d)" % rc}', ok=bool(ans))
        elif proto == 6 and len(l4) >= 14:
            sport, dport = struct.unpack('!HH', l4[:4]); fl = l4[13]
            if fl & 0x02 and not fl & 0x10 and not dst.startswith('10.0.2.15'):
                self.log('tcp', f'TCP connect {src}:{sport} -> {dst}:{dport}' + ('' if dst == '10.0.2.100' else '  (not a simulator address: slirp has no host route)'), dst=dst, dport=dport)
            elif fl & 0x04 and dst == '10.0.2.15':
                self.log('tcp', f'TCP reset from {src}:{sport} (connection refused / closed)', ok=False)
    def reply(self, m):
        c = self.ctx.pop(int(m.get('id', 0)), None)
        if not c or not self.tr: return
        gmac, gip, gport = c
        if self.log and not (m.get('replies') or []): self.log('udp', 'UDP: no virtual device answered (no reply)', ok=False)
        for r in m.get('replies') or []:
            data = bytes.fromhex(r.get('hex', '')); sip = socket.inet_aton(r.get('ip', '10.13.37.2'))
            udp = struct.pack('!HHHH', int(r.get('sport', 0)), gport, 8 + len(data), 0) + data
            hdr = struct.pack('!BBHHHBBH4s4s', 0x45, 0, 20 + len(udp), 0, 0, 64, 17, 0, sip, socket.inet_aton(gip))
            hdr = hdr[:10] + struct.pack('!H', ip_csum(hdr)) + hdr[12:]
            if self.log: self.log('udp', f"UDP recv {r.get('ip')}:{r.get('sport')} -> {gip}:{gport} {len(data)} B")
            self.tr.sendto(gmac + self.gw + b'\x08\x00' + hdr + udp, self.peer)

# ---------------- resumable run sessions ----------------
# A run (QEMU + bridges) lives in a Session that outlives any single websocket. Every server->browser message is
# numbered (_n) and kept in a bounded ring; when the browser's websocket drops (ngrok heartbeat timeout, Wi-Fi blip)
# QEMU keeps running (lock-step requests simply wait for the browser) and the browser reconnects with ?sid=&since=,
# receives everything it missed, and re-answers any outstanding request. Sessions die when QEMU exits, the user stops,
# no browser has been attached for RESUME_GRACE seconds, or (optionally) RUN_CAP is reached.
from collections import deque
SESSIONS = {}
class Link:
    def __init__(self, sid):
        self.sid = sid; self.ip = None; self.ws = None; self.n = 0; self.ring = deque(); self.size = 0; self.q = asyncio.Queue()
        self.detached_at = time.monotonic(); self.pending_req = lambda: []; self.done = False; self.resumes = 0; self.soft = False
        # GPIO, UART, heartbeats, and the final exit frame share one socket.
        # Two overlapping send_text calls corrupt it, and the browser then sees
        # a normal end as a dropped connection.
        self._send_lock = asyncio.Lock()
    async def send_json(self, m):
        self.n += 1; m = dict(m); m['_n'] = self.n; txt = json.dumps(m, separators=(',', ':'))
        self.ring.append((self.n, m.get('t'), txt)); self.size += len(txt)
        while self.size > RING_BYTES and len(self.ring) > 1: self.size -= len(self.ring.popleft()[2])
        await self._transmit(txt)
    async def _transmit(self, txt):
        async with self._send_lock:
            ws = self.ws
            if ws is None:
                return
            try:
                await ws.send_text(txt)
            except asyncio.CancelledError:
                raise
            except Exception:
                self.detach(ws)
    async def ping(self):   # app-level heartbeat so the browser can detect a half-open tunnel (not stored in the ring)
        ws = self.ws
        if ws is not None:
            try:
                await asyncio.wait_for(self._transmit('{"t":"hb","n":%d}' % self.n), 10)
            except asyncio.CancelledError:
                raise
            except Exception:
                self.detach(ws)
    def detach(self, ws):
        if self.ws is ws and ws is not None:
            self.ws = None; self.detached_at = time.monotonic(); print(f'run {self.sid}: browser detached', flush=True)
    async def attach(self, ws, since):
        old = self.ws; self.ws = None
        if old is not None: asyncio.ensure_future(_quiet_close(old))
        first = self.ring[0][0] if self.ring else self.n + 1
        if since and since + 1 < first: await ws.send_text(json.dumps({'t': 'status', 'msg': f'resume gap: {first - since - 1} old messages dropped'}))
        # Replay what the browser missed, except the flood of GPIO-output snapshots: those only matter as the latest
        # state (each one supersedes the previous), so only the newest missed one is sent. Everything else (UART text,
        # pin-mux/RTC writes, RMT/IR, PWM, I2C/SPI, network, netlog) is replayed in order.
        last = since; sent = 0
        while True:   # loop until caught up (new messages may arrive while we await)
            batch = [e for e in list(self.ring) if e[0] > last]
            if not batch: break
            lastg = max((e[0] for e in batch if e[1] == 'gpio'), default=0)
            for n, t, txt in batch:
                if t != 'gpio' or n == lastg: await ws.send_text(txt); sent += 1
                last = n
        self.ws = ws; self.detached_at = time.monotonic(); self.soft = False
        if since: self.resumes += 1; print(f'run {self.sid}: browser resumed (since {since}, now {self.n}, replayed {sent})', flush=True)
        for m in self.pending_req(): await self.send_json(m)   # re-ask a lock-step question whose answer may have been lost
    async def read(self, ws):
        # Any close or error on the socket that is still attached ends the run.
        # A replacement socket (a resume that already attached) is left alone.
        stop = False
        try:
            while True: await self.q.put(await ws.receive_json())
        except WebSocketDisconnect as e:
            print(f'run {self.sid}: websocket closed code={e.code}')
            stop = self.ws is ws
        except Exception as e:
            print(f'run {self.sid}: websocket error {type(e).__name__}')
            stop = self.ws is ws
        finally:
            self.detach(ws)
            if stop:
                await self.reap_qemu()
                try: self.q.put_nowait({'t': 'stop', 'why': 'socket'})
                except Exception: pass
    async def reap_qemu(self):
        proc = getattr(self, 'qemu', None)
        if proc is None or proc.returncode is not None:
            return
        proc.kill()
        try:
            await asyncio.wait_for(proc.wait(), 2)
        except Exception:
            pass
    async def receive_json(self): return await self.q.get()
    async def close(self):
        # Wait out an in-flight frame, then close. Closing under a send drops
        # that frame and the browser reports the run as an error.
        async with self._send_lock:
            ws = self.ws; self.ws = None
            if ws is not None: await _quiet_close(ws)
async def _quiet_close(ws):
    try: await ws.close()
    except Exception: pass

RUN_EXPIRED_MSG = 'This build has expired. Press Run to build it again.'
QEMU_FAIL_MSG = "The simulator couldn't start. Try again in a minute."
SIM_STOPPED_MSG = 'The simulator stopped. Press Run to try again.'
# Startup ``qemu-system-xtensa --version`` with the run spawn environment.
# done is False until that check runs. A failed check makes runs fail fast.
_qemu_check = {'done': False, 'ok': False, 'rc': None, 'at': 0.0, 'bin': ''}
_dgram_cache: dict[str, bool] = {}
BAD_BUILD_MSG = "That build id is not valid. Press Run to build it again."
_BUILD_ID = re.compile(r'[0-9a-f]{16}\Z')


def _is_uf2(image: Path) -> bool:
    try:
        with open(image, 'rb') as f:
            return f.read(4) == UF2_MAGIC
    except OSError:
        return False

@app.get('/api/firmware/{bid}')
async def firmware_(bid: str):
    """A compiled Pico sketch, for the browser's RP2040 emulator. ESP32 images are never served here."""
    image, reason = _build_image(bid)
    if image is None:
        return JSONResponse({'ok': False, 'reason': reason}, 404)
    if not _is_uf2(image):
        return JSONResponse({'ok': False, 'reason': 'not_browser_firmware'}, 404)
    try: diskkeep.touch_firmware(image)
    except OSError: pass
    return FileResponse(image, media_type='application/octet-stream',
                        headers={'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})

def _build_image(bid: str):
    """``(flash.bin, None)`` or ``(None, reason)``.

    A value that is not 16 lowercase hex characters is ``bad_build_id`` and
    no path is built. A well-formed id whose directory is not a direct child
    of the build root (a symlink that leaves that root) is the same refusal.
    A missing image keeps the expired-build reason.
    """
    if not isinstance(bid, str) or _BUILD_ID.fullmatch(bid) is None:
        return None, 'bad_build_id'
    root = BUILDS.resolve()
    try:
        parent = (root / bid).resolve()
    except OSError:
        return None, 'bad_build_id'
    if parent.parent != root or parent.name != bid:
        return None, 'bad_build_id'
    image = parent / 'flash.bin'
    if not image.is_file():
        return None, 'unknown'
    return image, None


def _qemu_private_lib_dirs(qemu_bin) -> list[str]:
    """Directories under QEMU's prefix that hold its own shared libraries."""
    if not qemu_bin:
        return []
    root = Path(qemu_bin).resolve().parent
    base = root.parent / 'lib' if root.name == 'bin' else root / 'lib'
    if not base.is_dir():
        return []
    found = []
    for dirpath, dirnames, files in os.walk(base):
        dirnames[:] = [name for name in dirnames if not name.startswith('.')][:8]
        if any('.so' in name for name in files):
            found.append(dirpath)
        if len(found) >= 4:
            break
    return found


def _lib_log(reason: str, path: str) -> None:
    # One line. repr keeps a newline or other control character from splitting it.
    print('qemu lib dir ignored reason=%s path=%r' % (reason, path))


def _symlink_component(path: Path) -> bool:
    current = Path(path.anchor)
    for name in path.parts[1:]:
        current = current / name
        try:
            if current.is_symlink():
                return True
        except OSError:
            return False
        if not current.exists():
            return False
    return False


def _component_writable(path: Path) -> bool:
    """True when ``path`` or any parent through ``/`` is group- or world-writable."""
    current = Path(path.anchor)
    try:
        if os.lstat(current).st_mode & 0o022:
            return True
    except OSError:
        return True
    for name in path.parts[1:]:
        current = current / name
        try:
            if os.lstat(current).st_mode & 0o022:
                return True
        except OSError:
            return True
    return False


def _lib_forbidden(resolved: Path) -> str | None:
    roots = (
        (Path('/tmp'), 'under-tmp'),
        (Path('/var/tmp'), 'under-var-tmp'),
        (Path('/dev/shm'), 'under-dev-shm'),
        (PROJ_DIR, 'under-projects'),
        (BUILDS, 'under-builds'),
    )
    for root, reason in roots:
        try:
            resolved.relative_to(Path(root).resolve())
        except (OSError, ValueError):
            continue
        return reason
    return None


def _qemu_extra_lib_dirs(env) -> list[str]:
    """Accepted directories from ``SIM_QEMU_LIB_DIRS``.

    Each entry is absolute, has no ``..`` and no symlink component, and its
    real path is a root-owned directory whose parents through ``/`` are not
    group- or world-writable. ``/tmp``, ``/var/tmp``, ``/dev/shm``, the
    projects directory, and the build directory are refused. A ``:`` is the
    separator, so it cannot occur inside an entry; a control character is
    refused and logged with ``repr`` on one line.
    """
    raw = (env.get('SIM_QEMU_LIB_DIRS') or '') if env else ''
    good: list[str] = []
    for part in raw.split(os.pathsep):
        if part == '':
            continue
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in part) or (os.pathsep != ':' and ':' in part):
            _lib_log('bad-character', part)
            continue
        path = Path(part)
        if not path.is_absolute() or '..' in path.parts:
            _lib_log('not-absolute', part)
            continue
        if _symlink_component(path):
            _lib_log('symlink', part)
            continue
        try:
            resolved = path.resolve()
        except OSError:
            _lib_log('missing', part)
            continue
        forbidden = _lib_forbidden(resolved)
        if forbidden:
            _lib_log(forbidden, part)
            continue
        if not resolved.is_dir():
            _lib_log('missing', part)
            continue
        if _component_writable(resolved):
            _lib_log('writable', part)
            continue
        try:
            uid = resolved.stat().st_uid
        except OSError:
            _lib_log('missing', part)
            continue
        if uid != 0:
            _lib_log('not-root', part)
            continue
        directory = str(resolved)
        if directory not in good:
            good.append(directory)
    return good


def qemu_run_env(env=None, romdir=None, qemu_bin=None) -> dict[str, str]:
    """Environment for the QEMU process inside the sandbox.

    The bwrap process itself uses ``host_sandbox_env()`` (``PATH`` and
    ``LANG`` only). QEMU's environment is passed with ``--setenv`` and is
    only the keys copied here. ``LD_PRELOAD``, ``LD_AUDIT``, ``LD_LIBRARY_PATH``
    inherited from the server, and every other ``LD_*`` loader variable are
    left out. The library path is QEMU's own library directories, then the
    accepted ``SIM_QEMU_LIB_DIRS`` entries. The xtensa toolchain lib is not
    added. ``SIM_TOKEN`` is not copied.
    """
    src = os.environ if env is None else env
    out: dict[str, str] = {}
    for key in (
        'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE',
        'TMPDIR', 'TMP', 'TEMP',
        'XDG_RUNTIME_DIR', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
        'QEMU_MODULE_DIR',
    ):
        if key.startswith('LD_'):
            continue
        value = src.get(key)
        if value:
            out[key] = value
    lib_parts: list[str] = []
    for directory in _qemu_private_lib_dirs(qemu_bin):
        if directory not in lib_parts:
            lib_parts.append(directory)
    for directory in _qemu_extra_lib_dirs(src):
        if directory not in lib_parts:
            lib_parts.append(directory)
    if lib_parts:
        out['LD_LIBRARY_PATH'] = os.pathsep.join(lib_parts)
    rom = str(romdir).strip() if romdir else ''
    if not rom:
        rom = (src.get('QEMU_ROM_DIR') or '').strip()
    if rom:
        out['QEMU_ROM_DIR'] = rom
    return out


def _check_fresh(at, ok, refresh: bool) -> bool:
    if not at:
        return False
    if time.monotonic() - at >= 60:
        return False
    if not ok and refresh:
        return False
    return True


def qemu_selfcheck_failed() -> bool:
    """A failed ``--version`` blocks runs of that same binary only."""
    return bool(
        _qemu_check['done'] and not _qemu_check['ok'] and _qemu_check.get('bin') == QEMU)


def qemu_ready(*, refresh: bool = False) -> bool:
    """``--version`` with the spawn env. A success is reused for 60s; a failure is retried on the next run."""
    same = _qemu_check.get('bin') == QEMU
    if same and _qemu_check.get('done') and _check_fresh(_qemu_check.get('at') or 0, _qemu_check.get('ok'), refresh):
        return bool(_qemu_check['ok'])
    return run_qemu_selfcheck()


def run_qemu_selfcheck(qemu_bin=None, romdir=None, env=None) -> bool:
    """Run ``<qemu_bin> --version`` once with the run spawn environment.

    A failure is logged as ``ERROR qemu selfcheck failed rc=… stderr=…``.
    The stderr is not copied into ``/health``. A later run then fails with
    ``QEMU_FAIL_MSG`` and does not start a machine.
    """
    binary = qemu_bin or QEMU
    rom = ROMDIR if romdir is None else romdir
    spawn = qemu_run_env(env=env, romdir=rom, qemu_bin=binary)
    rc = 127
    err = ''
    try:
        proc = subprocess.run(
            [binary, '--version'], env=spawn,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
        rc = proc.returncode
        err = (proc.stderr or b'').decode(errors='replace')
        if not err.strip():
            err = (proc.stdout or b'').decode(errors='replace')
    except subprocess.TimeoutExpired as exc:
        rc = 124
        raw = exc.stderr or b''
        err = raw.decode(errors='replace') if isinstance(raw, bytes) else str(raw)
        if not err.strip():
            err = 'timeout'
    except OSError as exc:
        rc = 127
        err = str(exc)
    ok = rc == 0
    _qemu_check['done'] = True
    _qemu_check['ok'] = ok
    _qemu_check['rc'] = rc
    _qemu_check['at'] = time.monotonic()
    _qemu_check['bin'] = binary
    if not ok:
        flat = ' '.join((err or '').split())
        print('ERROR qemu selfcheck failed rc=%s stderr=%s' % (rc, flat[:500]))
    return ok


def _popen_qemu(args, env, pass_fds=()):
    """Start QEMU without asyncio's child watcher.

    The run loop is uvicorn's thread. ``asyncio.create_subprocess_exec`` registers
    the child with the process-wide watcher, and a later ``asyncio.run`` on the
    main thread (the toolchain test's websocket client) can reattach that watcher.
    The spawn then never returns, the chardev sockets never connect, and
    ``qemu-last.log`` is never created. ``Popen`` does not use the watcher.
    ``pass_fds`` is the seccomp program bwrap reads.
    """
    return subprocess.Popen(
        list(args), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        pass_fds=tuple(pass_fds), close_fds=True, start_new_session=True)


def _mount_ro(argv: list, path: Path, seen: set) -> None:
    if not path.exists():
        return
    key = str(path)
    if key in seen:
        return
    seen.add(key)
    argv += ['--ro-bind', key, key]


def qemu_dgram_supported(binary, env) -> bool:
    """QEMU 9.2 has ``-netdev dgram``. An older binary cannot replace the UDP tap."""
    binary = str(binary)
    if binary in _dgram_cache:
        return _dgram_cache[binary]
    try:
        proc = subprocess.run(
            [binary, '-netdev', 'help'], env=env,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=15)
        text = (proc.stdout or b'').decode(errors='replace')
        ok = 'dgram' in text
    except (OSError, subprocess.SubprocessError):
        ok = False
    _dgram_cache[binary] = ok
    return ok


# QEMU 9.2's main-loop thread pool defaults to 64 workers, which is the whole
# SIM_SANDBOX_NPROC budget. One more pthread then fails with
# qemu_thread_create: Resource temporarily unavailable (exit 134). Eight
# workers leaves room for QEMU's own threads under that cap.
QEMU_THREAD_POOL_MAX = 8
_thread_pool_kind: dict = {}


def qemu_thread_pool_kind(binary) -> str:
    """'main-loop' when that object accepts thread-pool-max, else 'iothread' or ''.

    A missing binary, or a help probe that prints nothing, keeps 'main-loop':
    the bundled Espressif QEMU is 9.2.2 and that object is the cap. A help
    listing that names neither object returns '' so we do not pass a flag
    the binary would reject.
    """
    binary = str(binary or '')
    cached = _thread_pool_kind.get(binary)
    if cached is not None:
        return cached
    kind = 'main-loop'
    path = Path(binary)
    if binary and path.is_file() and os.access(binary, os.X_OK):
        try:
            proc = subprocess.run(
                [binary, '-object', 'help'],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=8)
            text = (proc.stdout or b'').decode('utf-8', 'replace').lower()
        except (OSError, subprocess.SubprocessError):
            text = ''
        if 'main-loop' in text and 'thread-pool-max' in text:
            kind = 'main-loop'
        elif 'iothread' in text and 'thread-pool-max' in text:
            kind = 'iothread'
        elif text.strip() and 'main-loop' not in text:
            kind = ''
        else:
            kind = 'main-loop'
    _thread_pool_kind[binary] = kind
    return kind


def qemu_thread_pool_args(binary=None) -> list:
    """QEMU argv that caps the worker thread pool. Empty when no object fits."""
    kind = qemu_thread_pool_kind(binary or QEMU)
    if kind == 'main-loop':
        return ['-object', 'main-loop,id=ml,thread-pool-max=%d' % QEMU_THREAD_POOL_MAX]
    if kind == 'iothread':
        return ['-object', 'iothread,id=ml,thread-pool-max=%d' % QEMU_THREAD_POOL_MAX]
    return []


def qemu_sandbox_argv(cmd: list[str], env: dict, rundir) -> tuple[list[str] | None, tuple]:
    """bwrap argv for a QEMU run, and the seccomp fd the caller must pass and close.

    When ``SIM_COMPILE_SANDBOX=off`` the sandbox is disabled for both compile
    and run; the command is returned unchanged with no seccomp fd.

    ``--unshare-all`` includes ``--unshare-net``, so the namespace has only
    ``lo`` and slirp has no route to the host. Host ``/proc`` is not mounted:
    QEMU 9.2.2's esp32 machine, chardevs, slirp, and the unix dgram netdev
    start without it. The run directory is a private 0700 host directory
    bind-mounted read-write, because the host listens on the chardev sockets
    and QEMU connects to them. ``/tmp`` is otherwise a fresh tmpfs. The
    published flash image is not mounted; the mtd drive is a private copy in
    the run directory because the firmware writes NVS into that file.

    ``sys.executable``'s prefix and ``relay.py`` are read-only so slirp's
    guestfwd command can run. The QEMU prefix, ROM directory, and library
    directories are read-only too. ``--tmpfs /tmp`` is applied before those
    binds, so a prefix or ``relay.py`` that lives under the temp directory
    is not covered by the tmpfs.
    """
    if compileguard.sandbox_choice() == 'off':
        return list(cmd), ()
    rundir = Path(rundir)
    argv = ['bwrap', '--die-with-parent', '--unshare-all', '--new-session']
    # Fresh /tmp before every bind. A --ro-bind of a path under the temp
    # directory (a venv, relay.py, the QEMU prefix) is hidden if it is
    # applied first and the tmpfs lands on top of it.
    argv += ['--tmpfs', '/tmp']
    seen: set = set()
    for path in ('/usr', '/bin', '/lib', '/lib64'):
        _mount_ro(argv, Path(path), seen)
    for name in ('null', 'zero', 'full', 'random', 'urandom', 'tty'):
        node = Path('/dev') / name
        if node.exists():
            argv += ['--dev-bind', str(node), str(node)]
    binary = Path(cmd[0])
    try:
        prefix = binary.resolve().parent
    except OSError:
        prefix = binary.parent
    if prefix.name == 'bin':
        prefix = prefix.parent
    _mount_ro(argv, prefix, seen)
    rom = env.get('QEMU_ROM_DIR') or ''
    if rom:
        _mount_ro(argv, Path(rom), seen)
    for part in (env.get('LD_LIBRARY_PATH') or '').split(os.pathsep):
        if not part:
            continue
        _mount_ro(argv, Path(part), seen)
    _mount_ro(argv, Path(sys.prefix), seen)
    # The path a guestfwd command actually execs, plus the resolved binary
    # when a venv symlink points outside that prefix.
    exe = Path(sys.executable)
    try:
        resolved = exe.resolve()
    except OSError:
        resolved = exe
    for one in (exe, resolved):
        text = str(one)
        if not one.exists():
            continue
        if any(text == root or text.startswith(root + os.sep) for root in seen):
            continue
        seen.add(text)
        argv += ['--ro-bind', text, text]
    relay = HERE / 'relay.py'
    relay_text = str(relay)
    if relay.exists() and not any(relay_text == root or relay_text.startswith(root + os.sep) for root in seen):
        argv += ['--ro-bind', relay_text, relay_text]
    argv += ['--bind', str(rundir), str(rundir)]
    argv.append('--clearenv')
    for key, value in env.items():
        if not value or (key.startswith('LD_') and key != 'LD_LIBRARY_PATH'):
            continue
        if any(ord(ch) < 32 for ch in key) or any(ord(ch) < 32 for ch in str(value)):
            continue
        argv += ['--setenv', key, str(value)]
    argv += ['--', *list(cmd)]
    launched, fds = compileguard.attach_seccomp(argv)
    if launched is not None:
        launched = compileguard.limit_argv(launched)
    return launched, fds


class _QemuProc:
    """The bits of an asyncio subprocess this run uses, over a ``Popen``."""

    def __init__(self, popen):
        self._p = popen
        self.pid = popen.pid
        self.stdout = self

    @property
    def returncode(self):
        return self._p.returncode

    def kill(self):
        """SIGKILL this QEMU session's process group, then the direct child.

        The spawn is its own session, so the group is QEMU and whatever it
        started. The server's group is never signalled.
        """
        pid = self.pid
        if pid and pid > 0:
            try:
                pgid = os.getpgid(pid)
            except ProcessLookupError:
                pgid = 0
            if pgid > 0 and pgid != os.getpgrp():
                try:
                    os.killpg(pgid, signal.SIGKILL)
                except ProcessLookupError:
                    return
                except OSError:
                    pass
        try:
            self._p.kill()
        except ProcessLookupError:
            pass

    def _close_stdout(self):
        stream = self._p.stdout
        if stream is not None and not stream.closed:
            stream.close()

    async def wait(self):
        rc = await asyncio.to_thread(self._p.wait)
        self._close_stdout()
        return rc

    async def read(self, n):
        return await asyncio.to_thread(self._p.stdout.read, n)

@app.websocket('/api/run/{bid}')
async def run(ws: WebSocket, bid: str):
    if not _authed(ws.query_params, ws.cookies):
        await ws.close(code=4401); return
    # A simulation has to name its parts. Code-only is a compile, not a run.
    # Missing parts, or a type outside the starter set, is the same 403 body
    # the compile route returns. The socket is accepted so the page can read it.
    named = ws.query_params.get('parts')
    denied = guestparts.reject(
        {'parts': named} if named else None, ws.cookies, require_named=True)
    if denied is not None:
        await ws.accept()
        await ws.send_json({
            't': 'error', 'ok': False, 'error': 'guest_parts',
            'reason': 'guest_parts', 'message': guestparts.MESSAGE,
        })
        await ws.close(code=4403)
        return
    await ws.accept()
    sid = ws.query_params.get('sid')
    if sid:   # resume an existing session
        link = SESSIONS.get(sid)
        if not link or link.done:
            await ws.send_json({'t': 'error', 'msg': 'run session expired (QEMU was stopped)', 'expired': 1}); await ws.close(); return
        try: since = int(ws.query_params.get('since') or 0)
        except ValueError: since = 0
        try: await link.attach(ws, since)
        except Exception: link.detach(ws); return
        await link.read(ws); return
    img, why = _build_image(bid)
    if why == 'bad_build_id':
        # No path is built for a value that is not 16 lowercase hex characters.
        print('run rejected reason=bad_build_id')
        await ws.send_json({'t': 'error', 'msg': BAD_BUILD_MSG, 'reason': 'bad_build_id'})
        await ws.close(code=4400); return
    if img is not None and _is_uf2(img):
        # A Pico build runs in the browser's emulator. QEMU here is the ESP32 only.
        print('run rejected reason=pico_build')
        await ws.send_json({'t': 'error', 'msg': 'This build is for the Raspberry Pi Pico. It runs in the browser, not in QEMU.', 'reason': 'pico_build'})
        await ws.close(code=4400); return
    if why == 'unknown' or img is None:
        # The log keeps a reason code. The page shows RUN_EXPIRED_MSG.
        print('run rejected reason=unknown')
        await ws.send_json({'t': 'error', 'msg': RUN_EXPIRED_MSG, 'reason': 'unknown'})
        await ws.close(); return
    if not compileguard.sandbox_ok_for_run():
        problem = compileguard.sandbox_problem() or 'unavailable'
        print('run rejected reason=infra sandbox ' + problem)
        await ws.send_json({'t': 'error', 'msg': compileguard.SANDBOX_MSG, 'reason': 'infra'})
        await ws.close(); return
    if not qemu_ready(refresh=bool(_qemu_check.get('done') and not _qemu_check.get('ok'))):
        # The log keeps the reason code and the selfcheck rc. The page shows QEMU_FAIL_MSG.
        print('run rejected reason=infra qemu rc=%s' % _qemu_check['rc'])
        await ws.send_json({'t': 'error', 'msg': QEMU_FAIL_MSG, 'reason': 'infra', 'rc': _qemu_check['rc']})
        await ws.close(); return
    if len(runs) >= MAX_RUNS:   # make room by ending runs whose browser is gone (waiting out their resume grace)
        for l_ in sorted((l_ for l_ in SESSIONS.values() if l_.ws is None and not l_.done and (l_.soft or time.monotonic() - l_.detached_at > EVICT_AFTER)), key=lambda l_: l_.detached_at):
            if len(runs) < MAX_RUNS: break
            await l_.q.put({'t': 'stop', 'why': 'evicted for a new run (MAX_RUNS)'})
            for _ in range(50):
                if l_.done: break
                await asyncio.sleep(0.1)
    if len(runs) >= MAX_RUNS:
        await ws.send_json({'t': 'error', 'msg': 'too many concurrent runs'}); await ws.close(); return
    # One address may not hold every slot. Its own abandoned runs are ended first, so a visitor who
    # closed a tab is not locked out by the run that tab left behind.
    client = accesslimits.bucket(https.client_ip(ws.scope))
    cap = accesslimits.per_ip_cap(MAX_RUNS)
    for l_ in accesslimits.to_evict(SESSIONS.values(), client, cap, time.monotonic(), accesslimits.own_evict_after()):
        await l_.q.put({'t': 'stop', 'why': 'evicted for a new run from the same address'})
        for _ in range(50):
            if l_.done: break
            await asyncio.sleep(0.1)
    if accesslimits.over_cap(SESSIONS.values(), client, cap):
        print('run rejected reason=per_client cap=%d' % cap)
        await ws.send_json({'t': 'error', 'msg': accesslimits.PER_CLIENT_MSG, 'reason': 'per_client'}); await ws.close(); return
    if len(runs) >= MAX_RUNS:   # ending this address's old runs took time; another run may have started meanwhile
        await ws.send_json({'t': 'error', 'msg': 'too many concurrent runs'}); await ws.close(); return
    sid = secrets.token_hex(8); link = SESSIONS[sid] = Link(sid); link.ip = client
    try:
        await link.send_json({'t': 'session', 'sid': sid, 'grace_s': RESUME_GRACE, 'cap_s': RUN_CAP})
        await link.attach(ws, 0)
    except Exception as e:
        # The browser went away before the run began. Nothing was started, so the session is dropped
        # now; left behind, it would count against this address for ever.
        link.done = True; SESSIONS.pop(sid, None)
        print('run abandoned before start:', repr(e))
        try: await ws.close()
        except Exception: pass   # it is already gone
        return
    task = asyncio.create_task(session_main(link, bid, img))
    link.task = task
    await link.read(ws)

async def session_main(ws, bid, img):
    link = ws
    try: await _session_main(link, bid, img)
    except Exception as e: print('session error:', repr(e), flush=True)
    finally:
        link.done = True
        try: await link.close()
        except Exception: pass
        async def _forget():
            await asyncio.sleep(RESUME_GRACE or 600); SESSIONS.pop(link.sid, None)
        asyncio.ensure_future(_forget())

async def _session_main(ws, bid, img):
    """One QEMU run. The private flash copy is removed when this returns, including a failed start."""
    safe = bid if isinstance(bid, str) and _BUILD_ID.fullmatch(bid) else ''
    if safe: _live_images.add(safe)
    tmp = Path(tempfile.mkdtemp(prefix='esp32run-'))
    hold = {}
    try:
        await _qemu_session(ws, bid, img, tmp, hold)
    finally:
        proc = hold.get('proc')
        if proc is not None and proc.returncode is None:
            try: proc.kill()
            except ProcessLookupError: pass
            try: await proc.wait()
            except Exception: pass
        runs.pop(id(ws), None)
        compileguard.release_pids_cgroup(hold.get('cgroup'))
        for srv in (hold.get('gsrv'), hold.get('ssrv')):
            if srv is not None:
                try: srv.close()
                except Exception: pass
        for h_ in hold.get('hsrvs') or []:
            try: h_.close()
            except Exception: pass
        for t_ in hold.get('taps') or []:
            try: t_.close()
            except Exception: pass
        udp_taps.pop(id(ws), None)
        _live_images.discard(safe)
        shutil.rmtree(tmp, ignore_errors=True)

def qemu_net_restrict(env=None) -> bool:
    """Slirp ``restrict=on``. Default on. ``SIM_QEMU_NET_RESTRICT=0`` is the old open network."""
    env = os.environ if env is None else env
    return env.get('SIM_QEMU_NET_RESTRICT', '1') != '0'

def user_net_arg(forwards, env=None) -> str:
    """``-net user,...`` with only the simulator guest-forwards, plus ``restrict=on`` by default.

    Guest forwards are ``guestfwd=tcp:10.0.2.100:<port>-cmd:...`` (the mock devices).
    No ``hostfwd``. ``restrict=on`` stops the guest reaching the host at 10.0.2.2,
    link-local 169.254.0.0/16, RFC1918 via the host, and the public internet.
    Explicit guestfwd rules still reach the virtual devices.
    """
    checked = []
    for item in forwards:
        if not re.match(r'^guestfwd=tcp:10\.0\.2\.100:\d+-cmd:.+', item):
            raise ValueError('refusing network forward')
        if 'hostfwd' in item or item.count('guestfwd') != 1:
            raise ValueError('refusing network forward')
        checked.append(item)
    parts = []
    if qemu_net_restrict(env):
        parts.append('restrict=on')
    parts.extend(checked)
    return 'user,' + ','.join(parts) if parts else 'user'

def lwip_nic_args(forwards, qemu_path, srv_path, env=None) -> list:
    """open_eth and slirp on hub 0, plus a unix datagram tap on that same hub.

    QEMU binds ``qemu_path``. The server already bound ``srv_path``. There is
    no ``127.0.0.1`` socket: the guest's frames never use the host network.
    """
    dgram = (
        'dgram,id=tap0,local.type=unix,local.path=%s,remote.type=unix,remote.path=%s'
        % (qemu_path, srv_path))
    return ['-net', 'nic,model=open_eth', '-net', user_net_arg(forwards, env),
            '-netdev', dgram,
            '-netdev', 'hubport,id=tap0hub,hubid=0,netdev=tap0']

async def _qemu_session(ws, bid, img, tmp, hold):
    if qemu_selfcheck_failed():
        print('run rejected reason=infra qemu rc=%s' % _qemu_check['rc'])
        await ws.send_json({'t': 'error', 'msg': QEMU_FAIL_MSG, 'reason': 'infra', 'rc': _qemu_check['rc']})
        return
    link = ws
    flash = tmp / 'flash.bin'; shutil.copy(img, flash)      # private copy (NVS writes)
    gsock, ssock = str(tmp / 'gpio.sock'), str(tmp / 'uart.sock')
    # eFuse image (BLK0..3 = 124 bytes). BLK0 word4 bits[12:8] = ADC_VREF (sign-magnitude, 7 mV steps from 1100 mV):
    # a "burned" Vref lets ESP-IDF's line-fitting ADC calibration (analogReadMilliVolts) work like on real silicon.
    efuse = tmp / 'efuse.bin'; eb = bytearray(124); eb[16:20] = (EFUSE_VREF_CODE << 8).to_bytes(4, 'little'); efuse.write_bytes(bytes(eb))
    conns = {}
    # n increments on every accept. A chardev that drops and connects again
    # must not end the run: the browser would see the websocket close and
    # report a normal QEMU session as an error.
    gpio_gen = {'n': 0, 'event': asyncio.Event()}
    uart_gen = {'n': 0, 'event': asyncio.Event()}
    ready = asyncio.Event()
    async def on_gpio(r, w):
        conns['g'] = (r, w); gpio_gen['n'] += 1; gpio_gen['event'].set()
        if 's' in conns: ready.set()
    async def on_uart(r, w):
        conns['s'] = (r, w); uart_gen['n'] += 1; uart_gen['event'].set()
        if 'g' in conns: ready.set()
    netmode = (img.parent / 'net.txt').read_text().strip() if (img.parent / 'net.txt').exists() else ''
    pending = {}; nid = [0]; hsrvs = []; taps = []; hold['hsrvs'] = hsrvs; hold['taps'] = taps
    nl_on = [NETLOG]; t_run = time.time()
    def nlog(k, msg, ok=True, **kw):
        if not nl_on[0]: return
        try: asyncio.ensure_future(ws.send_json({'t': 'netlog', 'ts': round(time.time() - t_run, 3), 'k': k, 'msg': msg, 'ok': ok, **kw}))
        except Exception: pass
    def http_handler(port):
        async def h(r, w):
            try:
                head = await asyncio.wait_for(r.readuntil(b'\r\n\r\n'), 10)
                lines = head.decode('latin-1').split('\r\n'); method, path, _ = (lines[0].split(' ') + ['', ''])[:3]
                hdrs = {}
                for l in lines[1:]:
                    if ':' in l: k, v = l.split(':', 1); hdrs[k.strip()] = v.strip()
                n = int(next((v for k, v in hdrs.items() if k.lower() == 'content-length'), '0') or 0)
                body = (await r.readexactly(n)).decode('latin-1') if n else ''
                host = next((v for k, v in hdrs.items() if k.lower() == 'host'), f'host.sim.internal:{port}')
                t1 = time.time(); nlog('http', f'HTTP {method} {host} {path} (guest TCP :{port}, {n} B body)', method=method, host=host, path=path)
                nid[0] += 1; i = nid[0]; fut = asyncio.get_event_loop().create_future(); pending[i] = fut
                await ws.send_json({'t': 'net', 'id': i, 'k': 'http', 'via': 'lwip', 'method': method, 'url': f'http://{host}{path}', 'headers': hdrs, 'body': body})
                try: code, rb = await asyncio.wait_for(fut, 10)
                except asyncio.TimeoutError:
                    nlog('http', f'HTTP {method} {host}{path} -> no answer from browser devices in 10 s (is the page open?)', ok=False); raise
                ms = round((time.time() - t1) * 1000)
                nlog('http', f'HTTP {method} {host}{path} -> ' + (f'{code} ({len(rb)} B, {ms} ms)' if code > 0 else f'no virtual device at this address -> connection closed ({ms} ms)'), ok=0 < code < 400, status=code, ms=ms)
                if code > 0:
                    rb = rb.encode('latin-1', errors='replace')
                    w.write(f'HTTP/1.1 {code} {"OK" if code == 200 else "Error"}\r\nContent-Type: application/json\r\nContent-Length: {len(rb)}\r\nConnection: close\r\n\r\n'.encode() + rb)
                    await w.drain()
            except Exception as e:
                print('http bridge:', repr(e))
                if not isinstance(e, asyncio.TimeoutError): nlog('http', f'HTTP bridge error on :{port}: {type(e).__name__}', ok=False)
            finally:
                w.close()
        return h
    nic = ['-nic', 'none']
    if netmode == 'lwip':
        fw = []
        for port in (8080, 8060, 80):
            sp = str(tmp / f'http{port}.sock'); hsrvs.append(await asyncio.start_unix_server(http_handler(port), sp))
            fw.append(f'guestfwd=tcp:10.0.2.100:{port}-cmd:{sys.executable} {HERE / "relay.py"} {sp}')
        # hub 0: open_eth + slirp guestfwd + a unix datagram tap. QEMU binds qemu.dgram;
        # the server binds srv.dgram first so the remote path exists. No host UDP.
        qemu_path = str(tmp / 'qemu.dgram')
        srv_path = str(tmp / 'srv.dgram')
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        sock.bind(srv_path)
        sock.setblocking(False)
        tap = FrameTap(ws, nlog)
        tap.peer = qemu_path
        loop = asyncio.get_running_loop()
        tr, _ = await loop.create_datagram_endpoint(lambda: tap, sock=sock)
        taps.append(tr); udp_taps[id(ws)] = tap
        nic = lwip_nic_args(fw, qemu_path, srv_path)
    gsrv = await asyncio.start_unix_server(on_gpio, gsock); hold['gsrv'] = gsrv
    ssrv = await asyncio.start_unix_server(on_uart, ssock); hold['ssrv'] = ssrv
    args = [QEMU, *qemu_thread_pool_args(QEMU), '-display', 'none', '-machine', 'esp32', '-drive', f'file={flash},if=mtd,format=raw', *nic,
            '-chardev', f'socket,id=ser,path={ssock}', '-serial', 'chardev:ser',
            '-chardev', f'socket,id=gp,path={gsock}', '-global', 'driver=esp32.gpio,property=chardev,value=gp',
            '-drive', f'file={efuse},if=none,format=raw,id=efuse', '-global', 'driver=nvram.esp32.efuse,property=drive,value=efuse',
            '-L', ROMDIR, '-monitor', 'none']
    if ICOUNT: args += ['-icount', ICOUNT]
    if bid in runs: pass
    # The private flash copy is ``tmp/flash.bin``, not the published image.
    # The mtd device writes NVS, so that copy lives in the read-write run
    # directory. The published file is not mounted into the sandbox. ``-L`` is ROMDIR.
    spawn_env = qemu_run_env(romdir=ROMDIR, qemu_bin=args[0])
    log_path = BUILDS / 'qemu-last.log'
    if netmode == 'lwip' and not qemu_dgram_supported(args[0], spawn_env):
        print('run rejected reason=infra qemu netdev dgram unsupported')
        await ws.send_json({'t': 'error', 'msg': QEMU_FAIL_MSG, 'reason': 'infra', 'rc': None})
        return
    if not compileguard.sandbox_ok_for_run():
        problem = compileguard.sandbox_problem() or 'unavailable'
        print('run rejected reason=infra sandbox ' + problem)
        await ws.send_json({'t': 'error', 'msg': compileguard.SANDBOX_MSG, 'reason': 'infra'})
        return
    launched, seccomp_fds = qemu_sandbox_argv(args, spawn_env, tmp)
    if launched is None:
        compileguard.close_fds(seccomp_fds)
        print('run rejected reason=infra sandbox seccomp')
        await ws.send_json({'t': 'error', 'msg': compileguard.SANDBOX_MSG, 'reason': 'infra'})
        return
    run_limits = compileguard.job_limits()
    run_cgroup = compileguard.prepare_pids_cgroup(run_limits['nproc'])
    hold['cgroup'] = run_cgroup
    try:
        qemu_env = spawn_env if compileguard.sandbox_choice() == 'off' else compileguard.host_sandbox_env()
        popen = await asyncio.to_thread(
            _popen_qemu, launched, qemu_env, seccomp_fds)
        compileguard.assign_pids_cgroup(run_cgroup, popen.pid)
    except OSError as exc:
        try:
            log_path.write_text('qemu spawn failed: %s\n' % exc)
        except OSError:
            pass
        print('run rejected reason=infra qemu rc=spawn')
        await ws.send_json({'t': 'error', 'msg': QEMU_FAIL_MSG, 'reason': 'infra', 'rc': None})
        return
    finally:
        compileguard.close_fds(seccomp_fds)
    proc = _QemuProc(popen)
    hold['proc'] = proc; runs[id(ws)] = proc
    link.qemu = proc

    async def pump_qemu():
        # Open the log before the chardev handshake. A QEMU that rejects
        # ``-icount`` or cannot load a library exits before those sockets
        # exist; waiting for them used to leave this file missing.
        # Captured stdout is capped. The process is still drained so a full
        # pipe cannot stall it.
        limit = run_limits['output_bytes']
        note = ('\nOutput truncated: the sandbox stopped capturing after %d bytes.\n' % limit).encode()
        written = 0
        with open(log_path, 'wb') as f:
            while True:
                d = await proc.stdout.read(4096)
                if not d:
                    break
                if written < limit:
                    room = limit - written
                    f.write(d[:room])
                    written += min(len(d), room)
                    if written >= limit:
                        f.write(note)
                    f.flush()
        await proc.wait()

    pump_task = asyncio.create_task(pump_qemu())
    await ws.send_json({'t': 'status', 'msg': 'qemu started', 'pid': proc.pid, 'cap_s': RUN_CAP})
    nlog('wifi', 'network: ' + ('open_eth NIC + slirp (DHCP 10.0.2.x, virtual devices at 10.0.2.100:80/8060/8080, LAN UDP via frame tap)' if netmode == 'lwip' else 'UART shim' if netmode else 'no network library in this sketch'))
    connect_task = asyncio.create_task(ready.wait())
    await asyncio.wait({connect_task, pump_task}, timeout=10, return_when=asyncio.FIRST_COMPLETED)
    if not ready.is_set():
        connect_task.cancel()
        try:
            await connect_task
        except (asyncio.CancelledError, Exception):
            pass
        if proc.returncode is None:
            proc.kill()
        if not pump_task.done():
            try:
                await asyncio.wait_for(pump_task, 2)
            except (asyncio.TimeoutError, asyncio.CancelledError, Exception):
                pump_task.cancel()
        runs.pop(id(ws), None)
        # The log keeps the reason code and qemu's rc. The page shows QEMU_FAIL_MSG.
        print('run rejected reason=infra qemu rc=%s' % proc.returncode)
        await ws.send_json({'t': 'error', 'msg': QEMU_FAIL_MSG, 'reason': 'infra', 'rc': proc.returncode})
        return
    gr, gw = conns['g']; sr, sw = conns['s']
    # Nested tasks read these. A reconnected chardev replaces the pair in place
    # so a GPIO reply still reaches the live QEMU socket.
    sock = {'gr': gr, 'gw': gw, 'sr': sr, 'sw': sw}

    def drop_writer(writer):
        transport = getattr(writer, 'transport', None)
        try:
            if transport is not None:
                transport.abort()
            elif writer is not None:
                writer.close()
        except Exception:
            pass

    def write_pipe(which, data):
        """A dropped chardev must not end the run. The reply is for the live socket."""
        try:
            sock[which].write(data)
        except (ConnectionError, OSError, RuntimeError):
            pass

    async def drain_pipe(which):
        try:
            await sock[which].drain()
        except (ConnectionError, OSError, RuntimeError):
            pass
    gc = {'on': GPIO_CACHE, 'cache': {}, 'ep': 0, 'muxver': 0, 'S': None, 'seq': 0, 'pend': {}, 'out': None, 'hits': 0,
          'i2cfast': False, 'i2cack': {}, 'i2cpend': None, 'lastI': (0, 0), 'bwait': False}
    t0 = time.monotonic()
    def pending_req():
        out = []
        if gc['out'] is not None and gc.get('outm') and gc['outm'].get('q') == gc['out']: out.append({k: v for k, v in gc['outm'].items() if k != '_n'})
        if gc.get('adcq'): out.append(gc['adcq'])
        return out
    link.pending_req = pending_req
    async def watchdog():
        k = 0
        while True:
            await asyncio.sleep(1); k += 1
            if k % 4 == 0: await link.ping()
            g_ = CLOSED_GRACE if link.soft else RESUME_GRACE
            if g_ and link.ws is None and time.monotonic() - link.detached_at > g_:
                print(f'run {link.sid}: no browser for {g_:.0f}s ({"tab closed" if link.soft else "resume grace"}), stopping QEMU'); return
            wall = compileguard.run_wall_s()
            cap = RUN_CAP if RUN_CAP and 0 < RUN_CAP < wall else wall
            if cap and time.monotonic() - t0 > cap:
                which = 'SIM_RUN_CAP' if RUN_CAP and 0 < RUN_CAP <= wall else 'SIM_RUN_WALL_S'
                await ws.send_json({'t': 'error', 'msg': f'session time cap reached ({cap:.0f}s, {which})'}); return
    async def pump_gpio():
        spib = []   # coalesced SPI write-only bytes (TFT pixel streams): one ws message per burst
        i2cb = []   # coalesced I2C write bytes (fast path only)
        async def flush_i2c():
            if i2cb:
                await ws.send_json({'t': 'i2c', 'op': 'W', 'a': list(i2cb)}); i2cb.clear()
        async def flush_spi():
            if spib:
                await ws.send_json({'t': 'spi', 'bus': spib[0][0], 'r': 0, 'hex': ''.join(h for _, h in spib)}); spib.clear()
        seen_g = gpio_gen['n']
        while True:
            try:
                line = await sock['gr'].readline()
            except (ConnectionError, OSError, asyncio.IncompleteReadError):
                line = b''
            if not line:
                # EOF on this socket is not QEMU exiting. Ending the run here
                # closed the browser websocket before the last frames were read,
                # and that normal close surfaced as an error.
                proc._p.poll()
                if proc.returncode is not None:
                    break
                print(f'run {link.sid}: gpio socket closed, qemu still running')
                while gpio_gen['n'] == seen_g and proc.returncode is None:
                    gpio_gen['event'].clear()
                    if gpio_gen['n'] != seen_g:
                        break
                    try:
                        await asyncio.wait_for(gpio_gen['event'].wait(), 0.2)
                    except asyncio.TimeoutError:
                        proc._p.poll()
                if gpio_gen['n'] == seen_g or proc.returncode is not None:
                    break
                old = sock['gw']
                sock['gr'], sock['gw'] = conns['g']
                seen_g = gpio_gen['n']
                drop_writer(old)
                continue
            p = line.decode().split()
            if not p:
                continue
            ts = time.monotonic() - t0
            if p[0] == 'J' and gc['i2cfast'] and len(p) > 2 and p[1] == 'W':
                i2cb.append(int(p[2]))
                if len(i2cb) < 4096 and len(getattr(sock['gr'], '_buffer', b'')) > 0: continue
                await flush_i2c(); continue
            await flush_i2c()
            if p[0] == 'U' and p[2] == '0' and len(p) > 3:
                if spib and spib[0][0] != int(p[1]): await flush_spi()
                spib.append((int(p[1]), p[3]))
                if len(spib) < 2000 and len(getattr(sock['gr'], '_buffer', b'')) > 0: continue
                await flush_spi(); continue
            await flush_spi()
            if p[0] == 'U':
                await ws.send_json({'t': 'spi', 'bus': int(p[1]), 'r': int(p[2]), 'hex': p[3] if len(p) > 3 else ''})
            elif p[0] in ('S', 'M', 'R'):
                if p[0] == 'S': gc['S'] = tuple(p[1:5]); m = {'t': 'gpio', 'ts': ts, 'out': int(p[1]), 'out1': int(p[2]), 'en': int(p[3]), 'en1': int(p[4])}
                else: gc['muxver'] += 1; m = {'t': 'mux' if p[0] == 'M' else 'rtc', 'ts': ts, 'off': int(p[1]), 'v': int(p[2])}
                gc['seq'] += 1; q = m['q'] = gc['seq']; key = (gc['S'], gc['muxver'])
                hit = gc['cache'].get(key) if gc['on'] else None
                if hit is not None:
                    write_pipe('gw', f"I {hit[0]} {hit[1]}\n".encode()); gc['lastI'] = hit; m['fast'] = 1; gc['hits'] += 1; gc['out'] = None
                else:
                    gc['pend'][q] = (key, gc['ep']); gc['out'] = q; gc['outm'] = m
                    if len(gc['pend']) > 512: gc['pend'].clear()
                await ws.send_json(m)
            elif p[0] == 'F':
                await ws.send_json({'t': 'fsel', 'ts': ts, 'pin': int(p[1]), 'sig': int(p[2])})
            elif p[0] == 'T':
                await ws.send_json({'t': 'rmt', 'ts': ts, 'ch': int(p[1]), 'tick_ns': int(p[2]), 'car_hi': int(p[3]), 'car_lo': int(p[4]), 'car_en': int(p[5]), 'items': p[6:]})
            elif p[0] == 'P':
                await ws.send_json({'t': 'pwm', 'ts': ts, 'ch': int(p[1]), 'duty': int(p[2]), 'res': int(p[3]), 'div': int(p[4])})
            elif p[0] == 'J':
                m = {'t': 'i2c', 'op': p[1], 'a': [int(x) for x in p[2:]]}
                if p[1] == 'S' and gc['i2cfast']:
                    k_ = tuple(p[2:4]); hit = gc['i2cack'].get(k_)
                    if hit is not None:
                        li = gc['lastI']; write_pipe('gw', f"K {hit}\nI {li[0]} {li[1]}\n".encode()); m['fast'] = 1; gc['i2cpend'] = None
                    else: gc['i2cpend'] = (k_, gc['ep'])
                if (p[1] == 'S' and not m.get('fast')) or p[1] == 'R': gc['bwait'] = True   # QEMU now blocks for K/B (+ I)
                await ws.send_json(m)
            elif p[0] == 'Q':
                gc['adcq'] = {'t': 'adcq', 'ts': ts, 'u': int(p[1]), 'ch': int(p[2])}; gc['bwait'] = True
                await ws.send_json({'t': 'adcq', 'ts': ts, 'u': int(p[1]), 'ch': int(p[2])})
            elif p[0] == 'X':
                await ws.send_json({'t': 'reset', 'ts': ts})
    ubuf = ['']
    async def pump_uart():
        seen_s = uart_gen['n']
        while True:
            try:
                d = await sock['sr'].read(4096)
            except (ConnectionError, OSError, asyncio.IncompleteReadError):
                d = b''
            if not d:
                proc._p.poll()
                if proc.returncode is not None:
                    break
                print(f'run {link.sid}: uart socket closed, qemu still running')
                while uart_gen['n'] == seen_s and proc.returncode is None:
                    uart_gen['event'].clear()
                    if uart_gen['n'] != seen_s:
                        break
                    try:
                        await asyncio.wait_for(uart_gen['event'].wait(), 0.2)
                    except asyncio.TimeoutError:
                        proc._p.poll()
                if uart_gen['n'] == seen_s or proc.returncode is not None:
                    break
                old = sock['sw']
                sock['sr'], sock['sw'] = conns['s']
                seen_s = uart_gen['n']
                drop_writer(old)
                continue
            txt = d.decode('latin-1')
            await ws.send_json({'t': 'uart', 'd': txt})
            if nl_on[0]:
                ubuf[0] += txt
                *lines, ubuf[0] = ubuf[0].split('\n'); ubuf[0] = ubuf[0][-2000:]
                for ln in lines:
                    ln = ln.strip()
                    if ln.startswith('[qemu-eth]'):
                        b_ = ln[10:].strip(); k_ = 'dns' if b_.startswith('DNS') else 'tcp' if b_.startswith('connect') else 'wifi'
                        nlog(k_, b_, ok='fail' not in b_.lower())
                    elif ln.startswith('[net]'): nlog('fw', ln[5:].strip(), ok=not re.search(r'fail|error|-\d+\b|no reply|timeout', ln, re.I))
    async def pump_ws():
        while True:
            m = await ws.receive_json()
            t = m.get('t')
            if t == 'in' and 'q' in m:      # reply to a specific S/M/R request (see GPIO_CACHE)
                v = (int(m.get('in', 0)) & 0xffffffff, int(m.get('in1', 0)) & 0xff)
                pe = gc['pend'].pop(int(m['q']), None)
                if pe and pe[1] == gc['ep'] and gc['on']:
                    if len(gc['cache']) > 4096: gc['cache'].clear()
                    gc['cache'][pe[0]] = v
                if gc['out'] == int(m['q']) or not gc['on']:
                    gc['out'] = None; write_pipe('gw', f"I {v[0]} {v[1]}\n".encode()); gc['lastI'] = v; await drain_pipe('gw')
            elif t == 'inv':
                gc['ep'] += 1; gc['cache'].clear(); gc['i2cack'].clear(); gc['i2cpend'] = None
                await ws.send_json({'t': 'invack'})
            elif t == 'gcache':
                gc['on'] = GPIO_CACHE and bool(m.get('on', True)); gc['cache'].clear(); gc['ep'] += 1
            elif t == 'in':
                gc['ep'] += 1; gc['cache'].clear()
                gc['lastI'] = (int(m.get('in', 0)) & 0xffffffff, int(m.get('in1', 0)) & 0xff)
                # QEMU is blocked on a GPIO/pin-config request: let the page's own (q) answer release it. Answering with
                # these inputs would hand the firmware a value computed before the page saw that request (e.g. a DHT22
                # bit clocked by the pull-up toggle); the q answer is computed later and includes this input change too.
                if gc['out'] is not None: continue
                # QEMU's sync_wait() returns on the first I line: an unsolicited input update (button press) arriving while it
                # waits for an I2C ACK / read byte / ADC value would end the wait early (I2C NACK -> lost byte). Hold it; the
                # page's i2cr/adc answer is always followed by a fresh 'in', which delivers these inputs.
                if gc['bwait']: continue
                # An unsolicited I can still sit unread in QEMU's socket when the firmware starts its next I2C transfer;
                # sync_wait() would then take it as the answer with the ACK flag still at "NACK" and the byte is lost
                # (fatal for an HD44780 nibble stream). Prefixing "K 0" makes such a stale answer an ACK (the page's own
                # answer for that start follows and is equally harmless if it lands on a later wait).
                write_pipe('gw', f"K 0\nI {gc['lastI'][0]} {gc['lastI'][1]}\n".encode()); await drain_pipe('gw')
            elif t == 'netr':
                f = pending.pop(int(m.get('id', 0)), None)
                if f and not f.done(): f.set_result((int(m.get('code', -1)), str(m.get('body', ''))))
            elif t == 'udpr':
                tp = udp_taps.get(id(ws))
                if tp: tp.reply(m)
            elif t == 'i2cfast':
                gc['i2cfast'] = I2C_FAST and bool(m.get('on', True)); gc['i2cack'].clear(); gc['i2cpend'] = None
            elif t == 'i2cr':
                gc['bwait'] = False
                if 'ack' in m:
                    write_pipe('gw', f"K {int(m['ack'])}\n".encode())
                    pe = gc['i2cpend']; gc['i2cpend'] = None
                    if pe and pe[1] == gc['ep'] and gc['i2cfast']: gc['i2cack'][pe[0]] = int(m['ack'])
                if 'b' in m: write_pipe('gw', f"B {int(m['b']) & 0xff}\n".encode())
                await drain_pipe('gw')
            elif t == 'spir':
                write_pipe('gw', f"V {''.join(c for c in str(m.get('hex', '')) if c in '0123456789abcdefABCDEF')[:128]}\n".encode()); await drain_pipe('gw')
            elif t == 'spicfg':
                write_pipe('gw', f"Z {int(m.get('mask', 0)) & ((1 << 40) - 1)}\n".encode()); await drain_pipe('gw')
            elif t == 'adc':
                gc['adcq'] = None; gc['bwait'] = False
                write_pipe('gw', f"A {int(m.get('u', 0))} {int(m.get('ch', 0))} {int(m.get('v', 0)) & 0xffff}\n".encode()); await drain_pipe('gw')
            elif t == 'uart':
                write_pipe('sw', m.get('d', '').encode('latin-1', errors='replace')); await drain_pipe('sw')
            elif t == 'sync':
                write_pipe('gw', b'Y 1\n' if m.get('on') else b'Y 0\n'); await drain_pipe('gw')
            elif t == 'netlog':
                nl_on[0] = NETLOG and bool(m.get('on', True))
            elif t == 'stop' and m.get('why') == 'pagehide':   # tab closing/reloading: short grace instead of an instant kill
                link.soft = True; print(f'run {link.sid}: tab closed/reloaded -> {CLOSED_GRACE:.0f}s grace')
            elif t == 'stop':
                print(f'run {link.sid}: stop requested by browser ({m.get("why", "user")})'); break
    tasks = [
        asyncio.create_task(pump_gpio()), asyncio.create_task(pump_uart()),
        asyncio.create_task(pump_ws()), pump_task, asyncio.create_task(watchdog())]
    try:
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in done:
            print(f'run {link.sid}: ended ({["gpio","uart","ws/stop","qemu-exit","watchdog"][tasks.index(t)]}) qemu rc={proc.returncode}')
            if t.exception() and not isinstance(t.exception(), WebSocketDisconnect): print('run error:', repr(t.exception()))
    finally:
        # Let an in-flight frame finish, then send exit, then the caller closes
        # the socket. The exit frame is how a normal end stays an end, not an error.
        # A return code that is already set means QEMU died on its own. A Stop
        # or a watchdog still has a live process, which we kill below.
        qemu_died = proc.returncode is not None
        for t in tasks:
            if t is not pump_task:
                t.cancel()
        if proc.returncode is None:
            proc.kill()
            try:
                await proc.wait()
            except Exception:
                pass
        if not pump_task.done():
            pump_task.cancel()
        done, pending = await asyncio.wait(tasks, timeout=2)
        for t in pending:
            t.cancel()
        for t in done:
            if not t.cancelled():
                t.exception()
        runs.pop(id(ws), None)
        drop_writer(sock.get('gw'))
        drop_writer(sock.get('sw'))
        gsrv.close(); ssrv.close()
        for h_ in hsrvs: h_.close()
        for t_ in taps: t_.close()
        udp_taps.pop(id(ws), None)
        shutil.rmtree(tmp, ignore_errors=True)
        nlog('wifi', 'session ended: link down')
        try:
            payload = {'t': 'exit', 'code': proc.returncode}
            # qemu_died is set before we kill a process that was still running.
            # A browser Stop kills QEMU on purpose and is not an unexpected death.
            if qemu_died:
                payload['unexpected'] = True
                payload['msg'] = SIM_STOPPED_MSG
            await ws.send_json(payload)
        except Exception:
            pass

# ---------------- optional server-side project copies (My Projects "server copy") ----------------
PROJ_DIR = Path(os.environ.get('SIM_PROJECT_DIR', HOME / '.esp32lab/projects')); PROJ_MAX = sharedprojects.MAX_PROJECTS
def _pid(i): return i if re.fullmatch(r'[A-Za-z0-9_-]{1,40}', i or '') else None
def _projects_off():
    """The 404 the shared server copy answers with unless SIM_PUBLIC_PROJECTS is on."""
    if accesslimits.public_projects_enabled(features.overlay_env()):
        return None
    return JSONResponse({'error': 'server copy is off', 'reason': 'public_projects_off'}, 404)
@app.get('/api/projects')
def proj_list():
    off = _projects_off()
    if off is not None: return off
    if sharedprojects.enabled():
        try:
            return sharedprojects.listing()
        except sqlite3.Error:
            return JSONResponse({'error': 'project store unavailable'}, 503)
    out = []
    if PROJ_DIR.exists():
        for f in sorted(PROJ_DIR.glob('*.json'), key=lambda f: -f.stat().st_mtime)[:PROJ_MAX]:
            try: out.append({'id': f.stem, 'name': json.loads(f.read_text()).get('name', f.stem), 'updated': int(f.stat().st_mtime * 1000)})
            except Exception: pass
    return out
@app.get('/api/projects/{pid}')
def proj_get(pid: str):
    off = _projects_off()
    if off is not None: return off
    i = _pid(pid)
    if not i: return JSONResponse({'error': 'not found'}, 404)
    if sharedprojects.enabled():
        try:
            found = sharedprojects.fetch(i)
        except sqlite3.Error:
            return JSONResponse({'error': 'project store unavailable'}, 503)
        if found is None: return JSONResponse({'error': 'not found'}, 404)
        return JSONResponse(found)
    f = PROJ_DIR / f'{i}.json'
    if not f.exists(): return JSONResponse({'error': 'not found'}, 404)
    return JSONResponse(json.loads(f.read_text()))
@app.put('/api/projects/{pid}')
async def proj_put(pid: str, request: Request):
    off = _projects_off()
    if off is not None: return off
    i = _pid(pid); body = await request.body()
    if not i: return JSONResponse({'error': 'bad id'}, 400)
    if len(body) > MAX_BODY: return JSONResponse({'error': 'too large'}, 413)
    try: o = json.loads(body); assert isinstance(o, dict) and isinstance(o.get('parts'), list)
    except Exception: return JSONResponse({'error': 'not a project'}, 400)
    # Reject before any write. An existing file is left as it is.
    denied = guestparts.reject(o, request.cookies)
    if denied is not None:
        return denied
    if sharedprojects.enabled():
        try:
            if not sharedprojects.save(i, o):
                return JSONResponse({'error': 'project limit'}, 507)
        except sqlite3.Error:
            return JSONResponse({'error': 'project store unavailable'}, 503)
        return {'ok': True, 'id': i}
    PROJ_DIR.mkdir(parents=True, exist_ok=True)
    if len(list(PROJ_DIR.glob('*.json'))) >= PROJ_MAX and not (PROJ_DIR / f'{i}.json').exists(): return JSONResponse({'error': 'project limit'}, 507)
    tmp = PROJ_DIR / f'.{i}.tmp'; tmp.write_text(json.dumps(o)); tmp.replace(PROJ_DIR / f'{i}.json')
    return {'ok': True, 'id': i}
@app.delete('/api/projects/{pid}')
def proj_del(pid: str):
    off = _projects_off()
    if off is not None: return off
    i = _pid(pid)
    if sharedprojects.enabled():
        try:
            if i:
                sharedprojects.remove(i)
        except sqlite3.Error:
            return JSONResponse({'error': 'project store unavailable'}, 503)
        return {'ok': True}
    if i and (PROJ_DIR / f'{i}.json').exists(): (PROJ_DIR / f'{i}.json').unlink()
    return {'ok': True}

_NOT_FOUND_PAGE = (
    '<!doctype html>\n'
    '<html lang="en"><head><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
    '<title>Page not found — Open Source Box</title>'
    '<style>html,body{margin:0;background:#08090b;color:#e6e8eb;'
    "font-family:system-ui,-apple-system,'Segoe UI',sans-serif}"
    'main{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;'
    'text-align:center;padding:24px;box-sizing:border-box}'
    'h1{font-size:22px;font-weight:650;margin:0 0 8px}'
    'p{margin:0 0 18px;line-height:1.45}'
    'a{display:inline-block;box-sizing:border-box;min-height:36px;line-height:36px;padding:0 16px;'
    'border-radius:8px;background:#22d3ee;color:#04161a;font-weight:650;text-decoration:none}'
    'a:focus-visible{outline:2px solid #fff4d4;outline-offset:3px}'
    '</style></head><body><main>'
    '<h1>Page not found</h1>'
    "<p>That page isn't part of Open Source Box.</p>"
    '<a href="/">Go to Open Source Box</a>'
    '</main></body></html>\n'
)
# The same page in the Afterglow skin (SIM_THEME=afterglow): same words, same link, same CSP.
_NOT_FOUND_AFTERGLOW = (
    '<!doctype html>\n'
    '<html lang="en" data-skin="afterglow"><head><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
    '<title>Page not found — Open Source Box</title>'
    '<style>html,body{margin:0;background:#06080d;color:#eef1f6;'
    "font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}"
    'body{background:radial-gradient(120% 80% at 70% 30%,#111827 0%,#06080d 60%)}'
    'main{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;'
    'text-align:center;padding:24px;box-sizing:border-box}'
    '.k{font:11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#a6afbd;margin:0 0 14px}'
    '.k b{color:#ffb24a;font-weight:600}'
    'h1{font-size:34px;font-weight:300;letter-spacing:-.02em;margin:0 0 10px}'
    'p{margin:0 0 22px;line-height:1.5;color:#c0c8d4}'
    'a{display:inline-flex;align-items:center;box-sizing:border-box;min-height:44px;padding:0 20px;'
    'border-radius:999px;background:#eef1f6;color:#07090e;font-weight:600;text-decoration:none}'
    'a:hover{box-shadow:0 0 0 6px rgba(255,178,74,.16),0 0 40px rgba(255,178,74,.35)}'
    'a:focus-visible{outline:2px solid #ffb24a;outline-offset:3px}'
    '</style></head><body><main>'
    '<p class="k"><b>404</b> · signal lost</p>'
    '<h1>Page not found</h1>'
    "<p>That page isn't part of Open Source Box.</p>"
    '<a href="/">Go to Open Source Box</a>'
    '</main></body></html>\n'
)
_NOT_FOUND_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'"

@app.exception_handler(404)
async def page_not_found(request: Request, exc):
    path = request.url.path or '/'
    if path == '/api' or path.startswith('/api/'):
        return JSONResponse({'error': 'not found'}, status_code=404)
    resp = HTMLResponse(_NOT_FOUND_AFTERGLOW if theme_skin() == 'afterglow' else _NOT_FOUND_PAGE, status_code=404)
    resp.headers['Content-Security-Policy'] = _NOT_FOUND_CSP
    resp.headers['X-Content-Type-Options'] = 'nosniff'
    return resp

@app.get('/robots.txt')
def robots_txt():
    if staging.staging_on():
        return PlainTextResponse(staging.ROBOTS, media_type='text/plain')
    found = SITE / 'robots.txt'
    if found.is_file():
        return FileResponse(found)
    raise HTTPException(status_code=404)
# Site-wide schematic switch. Read on each page load so a restart picks it up
# with no second request. Only "0" turns it off; the file is served unchanged otherwise.
SCHEMATIC_META = b'<meta name="schmatch" content="0">'
AUTH_META = b'<meta name="cl-auth" content="1">'
# Compile hints and the status strip default off. Only an explicit on value
# injects the meta and the script. With sign-in off and the schematic switch
# on, the file is served byte-for-byte.
COMPILE_HINTS_META = b'<meta name="compilehints" content="1">'
STATUS_STRIP_META = b'<meta name="statusstrip" content="1">'
UI2_META = b'<meta name="ui2" content="1">'
UI4_META = b'<meta name="ui4" content="1">'
UI6_META = b'<meta name="ui6" content="1">'
PICO_META = b'<meta name="pico" content="1">'
PICO_OFF_META = b'<meta name="pico" content="0">'
MISSIONS_META = b'<meta name="missions" content="1">'
LESSONS_META = b'<meta name="lessons" content="1">'
QUIZ_META = b'<meta name="quiz" content="1">'
COMPARE_META = b'<meta name="compare" content="1">'
_PICO_OFF = {'0', 'false', 'no', 'off'}
COMPILE_HINTS_SCRIPT = b'<script src="js/compilehints.js?v=4"></script>'
STATUS_STRIP_SCRIPT = b'<script src="js/statusstrip.js?v=7"></script>'
GUEST_PARTS_SCRIPT = b'<script src="js/guestparts.js?v=6"></script>'
_COMPILE_HINTS_ON = {'1', 'true', 'yes', 'on'}
def schematic_match_enabled(env=None):
    env = os.environ if env is None else env
    return str(env.get('SCHEMATIC_MATCH_LAYOUT', '1')).strip() != '0'
def compile_hints_enabled(env=None):
    env = features.overlay_env() if env is None else env
    return str(env.get('COMPILE_HINTS_ENABLED', '0')).strip().lower() in _COMPILE_HINTS_ON
def status_strip_enabled(env=None):
    env = features.overlay_env() if env is None else env
    return str(env.get('STATUS_STRIP_ENABLED', '0')).strip().lower() in _COMPILE_HINTS_ON
def ui2_enabled(env=None):
    env = features.overlay_env() if env is None else env
    return str(env.get('UI2', '0')).strip().lower() in _COMPILE_HINTS_ON
def ui4_enabled(env=None):
    """True only when SIM_UI4 is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_UI4', '0')).strip().lower() in _COMPILE_HINTS_ON
def ui6_enabled(env=None):
    """True only when SIM_UI6 is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_UI6', '0')).strip().lower() in _COMPILE_HINTS_ON
# Afterglow skin (SIM_THEME=afterglow). Off by default; off serves every page byte-for-byte unchanged.
SKINS = ('afterglow',)
SKIN_CSS_VERSION = '11'
def theme_skin(env=None):
    """The skin name when SIM_THEME names a known skin, else ''. Default ''."""
    env = os.environ if env is None else env
    raw = str(env.get('SIM_THEME', '') or '').strip().lower()
    return raw if raw in SKINS else ''
TELBAR_META = b'<meta name="telemetry-bar" content="1">'
TELBAR_TAIL = (b'<link rel="stylesheet" href="css/telemetry_bar.css?v=1">\n'
               b'<script src="js/telemetry_bar.js?v=1" defer></script>\n')
def telemetry_bar_enabled(env=None):
    """Docked telemetry bar above the circuit. An explicit SIM_TELEMETRY_BAR wins (1/true/yes/on or 0/false/no/off);
    when it is unset the bar is on only with a skin theme (staging), so a plain server sends the page unchanged."""
    env = os.environ if env is None else env
    raw = str(env.get('SIM_TELEMETRY_BAR', '') or '').strip().lower()
    if raw in _COMPILE_HINTS_ON:
        return True
    if raw in _PICO_OFF:
        return False
    return bool(theme_skin(env))
def skin_meta(skin):
    return b'<meta name="skin" content="' + skin.encode() + b'">'
def skin_head_tail(skin, prefix=''):
    """Stylesheet and loader that go last in <head>, after every other stylesheet."""
    v = SKIN_CSS_VERSION.encode()
    s = skin.encode()
    pre = prefix.encode()
    return (b'<link rel="stylesheet" data-skin-css="' + s + b'" href="' + pre + b'css/' + s + b'/' + s + b'.css?v=' + v + b'">\n'
            b'<script src="' + pre + b'js/' + s + b'/skin.js?v=' + v + b'"></script>\n')
def skin_page(raw, skin, prefix=''):
    """A static HTML page with the skin meta first in <head> and its stylesheet last. Unchanged when skin is ''."""
    if not skin or b'<head>' not in raw or b'</head>' not in raw or b'name="skin"' in raw:
        return raw
    body = raw.replace(b'<head>', b'<head>\n' + skin_meta(skin), 1)
    return body.replace(b'</head>', skin_head_tail(skin, prefix) + b'</head>', 1)
def pico_enabled(env=None):
    """True unless SIM_PICO is an explicit kill switch (0, false, no, off)."""
    env = features.overlay_env() if env is None else env
    if 'SIM_PICO' not in env:
        return True
    raw = str(env.get('SIM_PICO') or '').strip().lower()
    if raw == '':
        return True
    return raw not in _PICO_OFF
def missions_enabled(env=None):
    """True only when SIM_MISSIONS is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_MISSIONS', '0')).strip().lower() in _COMPILE_HINTS_ON
def lessons_enabled(env=None):
    """True only when SIM_LESSONS is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_LESSONS', '0')).strip().lower() in _COMPILE_HINTS_ON
def quiz_enabled(env=None):
    """True only when SIM_QUIZ is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_QUIZ', '0')).strip().lower() in _COMPILE_HINTS_ON
def compare_enabled(env=None):
    """True only when SIM_COMPARE is an explicit on value. Default off."""
    env = features.overlay_env() if env is None else env
    return str(env.get('SIM_COMPARE', '0')).strip().lower() in _COMPILE_HINTS_ON
def lab_page(env=None):
    """Lab HTML and whether it is the file unchanged.

    SCHEMATIC_MATCH_LAYOUT=0 adds schmatch first. Sign-in on adds cl-auth.
    Compile hints and the status strip add their meta and their script only
    when that flag is on. The defaults return the file bytes unchanged.
    """
    raw = (SITE / 'index.html').read_bytes()
    if b'<head>' not in raw:
        return raw, True
    body = raw
    head = []
    if not schematic_match_enabled(env) and SCHEMATIC_META not in body:
        head.append(SCHEMATIC_META)
    if auth.enabled() and AUTH_META not in body:
        head.append(AUTH_META)
    # Same switch as cl-auth: the global flag, which apply_env set from the
    # process environment. A dict passed to lab_page still selects the list.
    guest_meta = b''
    if auth.enabled() and guestparts.enabled(env):
        guest_meta = guestparts.meta_content(env).encode()
    if guest_meta and b'name="guestparts"' not in body:
        head.append(b'<meta name="guestparts" content="' + guest_meta + b'">')
    auth_base = b''
    try:
        auth_base = auth.mount_path().encode()
    except Exception:
        auth_base = b''
    if auth.enabled() and auth_base and b'name="cl-auth-base"' not in body:
        head.append(b'<meta name="cl-auth-base" content="' + auth_base + b'">')
    if compile_hints_enabled(env) and COMPILE_HINTS_META not in body:
        head.append(COMPILE_HINTS_META)
    if status_strip_enabled(env) and STATUS_STRIP_META not in body:
        head.append(STATUS_STRIP_META)
    if ui2_enabled(env) and UI2_META not in body:
        head.append(UI2_META)
    if ui4_enabled(env) and UI4_META not in body:
        head.append(UI4_META)
    if ui6_enabled(env) and UI6_META not in body:
        head.append(UI6_META)
    if accesslimits.public_projects_enabled(features.overlay_env() if env is None else env) and accesslimits.PUBLIC_PROJECTS_META not in body:
        head.append(accesslimits.PUBLIC_PROJECTS_META)
    if not pico_enabled(env) and b'<meta name="pico"' not in body:
        head.append(PICO_OFF_META)
    if missions_enabled(env) and b'<meta name="missions"' not in body:
        head.append(MISSIONS_META)
    if lessons_enabled(env) and b'<meta name="lessons"' not in body:
        head.append(LESSONS_META)
    if quiz_enabled(env) and b'<meta name="quiz"' not in body:
        head.append(QUIZ_META)
    if compare_enabled(env) and b'<meta name="compare"' not in body:
        head.append(COMPARE_META)
    # Client-side switches ride in one meta tag, and only when an admin has moved one off its default,
    # so a server with no saved choices still sends the file unchanged.
    switches = features.client_meta_if_changed(env)
    if switches and b'<meta name="features"' not in body:
        head.append(b'<meta name="features" content="' + switches + b'">')
    skin = theme_skin(env)
    if skin and b'<meta name="skin"' not in body:
        head.append(skin_meta(skin))
    tb = telemetry_bar_enabled(env) and b'name="telemetry-bar"' not in body
    if tb:
        head.append(TELBAR_META)
    if head:
        body = body.replace(b'<head>', b'<head>\n' + b'\n'.join(head), 1)
    if tb and b'</head>' in body:
        body = body.replace(b'</head>', TELBAR_TAIL + b'</head>', 1)
    if skin and b'data-skin-css=' not in body and b'</head>' in body:
        body = body.replace(b'</head>', skin_head_tail(skin) + b'</head>', 1)
    if skin:
        # The skin never shows Inter, so preload its own face instead (flag off keeps the Inter preload).
        body = body.replace(b'href="fonts/Inter-var.woff2"', b'href="fonts/HankenGrotesk-var.woff2"')
    scripts = []
    if guest_meta and b'js/guestparts.js' not in body:
        scripts.append(GUEST_PARTS_SCRIPT)
    if compile_hints_enabled(env) and b'js/compilehints.js' not in body:
        scripts.append(COMPILE_HINTS_SCRIPT)
    if status_strip_enabled(env) and b'js/statusstrip.js' not in body:
        scripts.append(STATUS_STRIP_SCRIPT)
    marker = b'<script src="js/app.js'
    if scripts and marker in body:
        body = body.replace(marker, b'\n'.join(scripts) + b'\n' + marker, 1)
    if brand.brand_name(env):
        body = brand.lab_page(body)
    if body == raw:
        return raw, True
    return body, False
# ---- admin: feature switches (features.py). Everything here is a 404 to anyone who is not an admin. ----
ADMIN_PAGE_DIR = HERE / 'adminpage'
ADMIN_ASSETS = {'admin.js': 'text/javascript; charset=utf-8', 'admin.css': 'text/css; charset=utf-8'}
ADMIN_HEADERS = {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'}
ADMIN_BODY_MAX = 2048
def _admin_identity(request: Request):
    """The signed-in admin behind this request, or None."""
    if not auth.enabled():
        return None
    ident = auth.session_identity(auth.session_cookie(request.scope))
    if not ident or not features.is_admin(ident.get('email')):
        return None
    return ident
def _admin_not_found():
    # Raised, not returned: the answer is then byte-for-byte the one any unknown path gets.
    raise HTTPException(404)
def _admin_json(ok, data=None, error=None, status=200):
    return JSONResponse({'ok': ok, 'data': data, 'error': error}, status_code=status, headers=ADMIN_HEADERS)
def _admin_view(ident):
    data = features.describe()
    data['csrf'] = ident['csrf']
    data['admin'] = ident['email']
    data['staging'] = bool(getattr(staging, 'STAGING', False))
    # A sign-in method that this server has no credentials for cannot be switched on from the page.
    for row in data['features']:
        for name, key in features.PROVIDER_KEYS.items():
            if row['key'] == key and not auth.provider_configured(name):
                row['note'] = 'Not set up on this server.'
    return data
@app.get('/admin')
def admin_page(request: Request):
    if _admin_identity(request) is None:
        return _admin_not_found()
    return HTMLResponse((ADMIN_PAGE_DIR / 'index.html').read_bytes(), headers=ADMIN_HEADERS)
@app.get('/admin-assets/{name}')
def admin_asset(name: str, request: Request):
    if name not in ADMIN_ASSETS or _admin_identity(request) is None:
        return _admin_not_found()
    return Response((ADMIN_PAGE_DIR / name).read_bytes(), media_type=ADMIN_ASSETS[name], headers=ADMIN_HEADERS)
@app.get('/api/admin/features')
def admin_features(request: Request):
    ident = _admin_identity(request)
    if ident is None:
        return _admin_not_found()
    return _admin_json(True, _admin_view(ident))
@app.post('/api/admin/features')
async def admin_set_feature(request: Request):
    try:
        declared = int(request.headers.get('content-length') or 0)
    except ValueError:
        declared = ADMIN_BODY_MAX + 1
    raw = b'' if declared > ADMIN_BODY_MAX else await request.body()
    return await run_in_threadpool(_admin_apply, request, raw, declared > ADMIN_BODY_MAX)
def _admin_apply(request: Request, raw: bytes, too_large: bool):
    ident = _admin_identity(request)
    if ident is None:
        raise HTTPException(405)   # what an unknown /api path answers to a POST
    if auth.cross_site(request.scope) or not auth.token_matches(ident['csrf'], request.headers.get('x-csrf-token')):
        return _admin_json(False, error='This page is out of date. Reload it and try again.', status=403)
    if too_large or len(raw) > ADMIN_BODY_MAX:
        return _admin_json(False, error='That request is too large.', status=413)
    try:
        payload = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        payload = None
    if not isinstance(payload, dict):
        return _admin_json(False, error='That request could not be read.', status=400)
    try:
        ok, why = features.set_feature(payload.get('key'), payload.get('value'), ident['email'], providers_ready=auth.provider_configured)
    except (OSError, sqlite3.Error) as err:
        print('features save failed: %s' % type(err).__name__, flush=True)
        return _admin_json(False, error='The change could not be saved on the server. Try again.', status=500)
    if not ok:
        return _admin_json(False, error=why, status=400)
    return _admin_json(True, _admin_view(ident))
@app.api_route('/', methods=['GET', 'HEAD'])
@app.api_route('/index.html', methods=['GET', 'HEAD'])
def index():
    body, plain = lab_page()
    if plain:
        return FileResponse(SITE / 'index.html')
    # Injected bytes, so the validators cover that body. Last-Modified stays
    # the file's mtime; ETag changes with the injection.
    stat = (SITE / 'index.html').stat()
    etag = '"' + hashlib.sha256(body).hexdigest() + '"'
    return HTMLResponse(body, headers={
        'ETag': etag,
        'Last-Modified': formatdate(stat.st_mtime, usegmt=True),
    })
_SITE_STATIC = StaticFiles(directory=str(SITE))
_SKIN_PAGE_HEADERS = {'Cache-Control': 'no-cache'}
async def _skinned_static(request: Request, rel: str, prefix: str, page_rel: str = ''):
    """A static page, with the skin added when SIM_THEME names one. Off: exactly what the static mount sends."""
    skin = theme_skin()
    path = SITE / (page_rel or rel)
    if skin and rel.endswith('.html') and '..' not in rel and path.is_file():
        try:
            path.resolve().relative_to(SITE.resolve())
            body = skin_page(path.read_bytes(), skin, prefix)
        except (OSError, ValueError):
            body = None
        if body is not None:
            return HTMLResponse(body, headers=_SKIN_PAGE_HEADERS)
    return await _SITE_STATIC.get_response(rel, request.scope)
@app.api_route('/help/{page:path}', methods=['GET', 'HEAD'])
async def help_page(request: Request, page: str):
    rel = 'help/' + page
    page_rel = rel + 'index.html' if rel.endswith('/') else rel
    return await _skinned_static(request, rel, '../', page_rel)
@app.api_route('/notices.html', methods=['GET', 'HEAD'])
async def notices_page(request: Request):
    return await _skinned_static(request, 'notices.html', '')
@app.api_route('/afterglow/{page:path}', methods=['GET', 'HEAD'])
async def afterglow_landing(request: Request, page: str):
    """The Afterglow landing (web/afterglow/, shown over the home page by js/afterglow/skin.js). Only while
    SIM_THEME=afterglow; with the flag off the folder is not served at all."""
    if theme_skin() != 'afterglow':
        raise HTTPException(status_code=404)
    if brand.brand_name() and page in ('', 'index.html') and not brand.query_off(request.query_params.get('brand')):
        try:
            body = brand.landing_page((SITE / 'afterglow' / 'index.html').read_bytes())
        except OSError:
            body = None
        if body is not None:
            return HTMLResponse(body, headers=_SKIN_PAGE_HEADERS)
    return await _SITE_STATIC.get_response('afterglow/' + (page or 'index.html'), request.scope)
app.mount('/', StaticFiles(directory=str(SITE)), name='site')
auth.set_logger(print)
https.set_logger(print)
auth.apply_env()
auth.set_provider_gate(features.provider_allowed)
https.apply_env()
app.add_middleware(auth.AuthMiddleware)
app.add_middleware(staging.StagingMiddleware)
refresh_health_cache()

# Finished bwrap children get reparented here when this process is PID 1
# (the container has no init) or a child subreaper. A SIGCHLD handler that
# waitpid(-1) would steal the status from subprocess and asyncio, which then
# report the wrong exit code. This thread only collects pids those callers
# do not own, and it leaves their zombies for them.
_REAP_GRACE = 0.5
_REAP_INTERVAL = 0.25
_reap_lock = threading.Lock()
_reap_owned = set()
_reap_seen = {}
_reap_installed = False
_reap_popen_init = subprocess.Popen.__init__
_reap_handle_exit = subprocess.Popen._handle_exitstatus


def _reap_note_popen(self, *args, **kwargs):
    _reap_popen_init(self, *args, **kwargs)
    pid = getattr(self, 'pid', None)
    if not pid:
        return
    with _reap_lock:
        _reap_owned.add(pid)
        _reap_seen.pop(pid, None)


def _reap_note_exit(self, sts, *args, **kwargs):
    _reap_handle_exit(self, sts, *args, **kwargs)
    pid = getattr(self, 'pid', None)
    if not pid:
        return
    try:
        with _reap_lock:
            _reap_owned.discard(pid)
            _reap_seen.pop(pid, None)
    except Exception:
        pass


def _reap_drop_collected():
    """Forget pids subprocess or asyncio has already collected."""
    with _reap_lock:
        pids = list(_reap_owned)
    gone = []
    for pid in pids:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            gone.append(pid)
        except OSError:
            pass
    if not gone:
        return
    with _reap_lock:
        for pid in gone:
            _reap_owned.discard(pid)
            _reap_seen.pop(pid, None)


def reap_orphans():
    """Collect exited children that subprocess is not waiting on.

    Owned pids stay zombies until Popen or the asyncio watcher collects
    them, so their exit status is unchanged. A pid that has only just
    appeared waits out the grace period, which is long enough for Popen
    to record it.
    """
    skipped = set()
    while True:
        try:
            info = os.waitid(os.P_ALL, 0, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        except ChildProcessError:
            return
        except OSError:
            return
        if info is None:
            return
        pid = int(getattr(info, 'si_pid', 0) or 0)
        if pid <= 0 or pid in skipped:
            return
        now = time.monotonic()
        with _reap_lock:
            owned = pid in _reap_owned
            seen = _reap_seen.get(pid)
            if not owned and seen is None:
                _reap_seen[pid] = now
                seen = now
        if owned or now - seen < _REAP_GRACE:
            skipped.add(pid)
            continue
        try:
            got, _sts = os.waitpid(pid, os.WNOHANG)
        except ChildProcessError:
            with _reap_lock:
                _reap_seen.pop(pid, None)
            continue
        if got != pid:
            skipped.add(pid)
            continue
        with _reap_lock:
            _reap_seen.pop(pid, None)


def _reap_loop():
    while True:
        try:
            _reap_drop_collected()
            reap_orphans()
        except Exception:
            pass
        time.sleep(_REAP_INTERVAL)


def _enable_child_subreaper():
    """Orphans of our descendants come back here, including when we are not PID 1."""
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl.argtypes = [ctypes.c_int, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]
        libc.prctl.restype = ctypes.c_int
        # PR_SET_CHILD_SUBREAPER
        if libc.prctl(36, 1, 0, 0, 0) != 0:
            return False
    except (OSError, AttributeError):
        return False
    return True


def install_child_reaper():
    """Start the orphan reaper once. Safe to call again."""
    global _reap_installed
    if _reap_installed:
        return
    _reap_installed = True
    subprocess.Popen.__init__ = _reap_note_popen
    subprocess.Popen._handle_exitstatus = _reap_note_exit
    _enable_child_subreaper()
    threading.Thread(target=_reap_loop, name='child-reaper', daemon=True).start()


install_child_reaper()

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--port', type=int, default=8765); ap.add_argument('--host', default='127.0.0.1')
    a = ap.parse_args()
    print(f'QEMU={QEMU}\nROMDIR={ROMDIR}\nCLI={CLI}\nFQBN={FQBN}')
    uvicorn.run(app, host=a.host, port=a.port, log_level='warning', proxy_headers=False, forwarded_allow_ips='')
