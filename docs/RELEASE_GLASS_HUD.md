# Glass HUD release notes: operations, rollback, security

Branch `release/glass-hud`, on top of `73eb652` (`release/warm-workbench`). Written 2026-12-02 with Phase 5.

## What ships

A new interface, the Glass HUD, behind a flag. With the flag off the page requests none of its files and behaves as it did on the base commit.

| Route | What it is |
|---|---|
| `?ui=6#boards` | Procedural 3D board explorer (ESP32 DevKit V1, Pico) |
| `?ui=6#workbench` | The existing editor with four views (2D, Sch, 3D, Breadboard), instrument drawer, sensor stimulus |
| `?ui=6#learn` | Pinout, power path, and "what is emulated" beside the 3D board |
| `?ui=6#quiz` | Find the Part, and Assemble & Solder |
| `?ui=6#compare` | Board comparison |

Changes that also reach visitors who never open the HUD:

- **Security response headers** from the server (below).
- **Project file import limits** on both import buttons: 5 MB, 400 parts, 1000 wires, 64 bends per wire. A refused file says why.
- **Stop** now resets the Pico runtime as well as the ESP32's, so a Pico's LED no longer stays lit after Stop.
- **Starting a Pico mission** tags the mission only after its project is open.
- A `Content-Length` that is not a number gets `400` instead of an unhandled error.
- **The shared server copy of projects is off by default** (`SIM_PUBLIC_PROJECTS`, below). This is a behaviour change for any instance that relied on it.
- **One client address can no longer hold every run slot** (`SIM_MAX_RUNS_PER_IP`, below).

## Turning it on and off

| Switch | Effect |
|---|---|
| `?ui=6` in the URL | The HUD for that page load |
| `SIM_UI6=1` on the server | The HUD by default. `?ui=0`, `2`, `3`, or `4` still wins for a page load |
| `SIM_UI6` unset or `0` | Default. No HUD file is requested |
| `?gl3d=soft` or `?gl3d=hw` | Force the software or hardware lighting path, for diagnosis |

**To take the HUD away from everyone at once:** unset `SIM_UI6` and restart the server process. No data migration is involved: the HUD keeps no storage of its own, and projects are the same objects in the same place.

## Rollback

1. **Flag rollback (seconds):** unset `SIM_UI6`, restart. Use this first.
2. **Access-limit rollback:** `SIM_PUBLIC_PROJECTS=1` restores the shared server copy; `SIM_MAX_RUNS_PER_IP=0` removes the per-address run limit.
3. **Header rollback:** `SIM_SECURITY_HEADERS=0` removes every header this release adds. `SIM_CSP=off` removes only the content security policy.
4. **Code rollback:** redeploy the previous image or `git checkout 73eb652`. Nothing in this release changes a stored format, so older code reads everything newer code wrote.

Before replacing the live container, save its settings as the README already says: `docker inspect esp32lab > /home/opc/esp32lab-inspect-pre-glasshud.json`.

## The shared server copy: `SIM_PUBLIC_PROJECTS`

"Server copy" in My Projects stored projects in one directory shared by every visitor, with no sign-in. Anyone who could reach the site could list, read, overwrite, or delete any of them.

| Value | Effect |
|---|---|
| unset or `0` (default) | `/api/projects` answers 404. The page does not show "server copy" or "From server…", and pushes nothing even if a browser has the old setting saved |
| `1` | As before. Use only where every visitor is trusted: a token-gated staging copy, or a single-user local install |

Projects saved to a signed-in account use the account routes and are not affected. Files already in the project directory are left where they are; nothing is deleted.

**On deploy:** the live site will stop offering the shared copy. A visitor who used it keeps the copy in their own browser. If the staging container should keep it, add `-e SIM_PUBLIC_PROJECTS=1` to its `docker run`.

**Rollback:** `SIM_PUBLIC_PROJECTS=1` and restart.

## Per-address run limit: `SIM_MAX_RUNS_PER_IP`

| Value | Effect |
|---|---|
| unset (default) | One fewer than `SIM_MAX_RUNS`, and at least 1. With the default of 4 runs, one address may hold 3 |
| a number | That many runs per address |
| `0` | No per-address limit |

When an address asks for one run too many, its own abandoned runs (a closed tab still inside its resume time) are ended first. If it is still at the limit, the run is refused with a message saying so.

The address is the TCP peer, or the client named by a proxy listed in `TRUSTED_PROXY_IPS`. **If the server is behind a proxy that is not listed there, every visitor shares the proxy's address and the limit applies to all of them together.** Production lists its proxy. A classroom behind one public address is also one address: raise the value, or set `0`, for that case.

**Rollback:** `SIM_MAX_RUNS_PER_IP=0` and restart.

## Security headers

Sent on every response that passes through the HTTP middleware, including refusals. Not sent on WebSocket upgrades or on an unhandled server error.

| Header | Value | Switch |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | `SIM_SECURITY_HEADERS=0` removes all three |
| `X-Frame-Options` | `SAMEORIGIN` | |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | |
| `Content-Security-Policy-Report-Only` | see `web/server/secheaders.py` | `SIM_CSP=report` (default), `enforce`, or `off` |

The policy is **report-only by default**: browsers log what it would block in the console and block nothing. It has not been run against production traffic. To enforce it, set `SIM_CSP=enforce` on staging first, do a compile and a run in each supported browser (the run socket is the thing to watch in older Safari), then set it on the live process.

Known limits of the policy, stated plainly: it has to allow inline scripts and `eval`, because the page has inline loader scripts and the in-browser sketch runtime builds sketches with `new Function`. So it does not stop an injected inline script. What it does stop is third-party script, plugin, and socket origins, framing by another site, form posts to another site, and a changed `<base>`. There is no report endpoint; violations are visible only in the browser console. `Strict-Transport-Security` belongs on the reverse proxy and is not set here.

## Container limits

`docker/amd64/start.sh` now starts the local container with `--memory 6g --pids-limit 2048` (override with `ESP32LAB_MEMORY`, `ESP32LAB_CPUS`, `ESP32LAB_PIDS`; empty leaves a limit off).

**The production container has not been changed.** It runs with no memory, CPU, or pids limit (checked 2026-12-02). Adding limits means recreating it, which is a deliberate operation: choose values for that host, apply them on staging, confirm `/api/health` still reports the compile sandbox as working, then recreate the live container. Per-job limits inside the sandbox (4 GiB address space, 64 processes, 300 s compile, 1800 s run) are unchanged and already apply.

## Security checklist: compiler and API

From a read of the code on 2026-12-02. "Verified" means the control was found at the place given. Nothing here was tested against the live server.

| Item | Status | Where |
|---|---|---|
| Compile sandbox on by default, fails closed | Verified | `compileguard.py`, `server.py` (only the literal `off` disables it) |
| arduino-cli run as an argument list, no shell | Verified | `server.py` (`create_subprocess_exec`) |
| Source file names restricted, no path separators | Verified | `server.py` (`[A-Za-z0-9_.-]+\.(h\|hpp\|c\|cpp\|ino)`) |
| Compile limits: memory, file size, processes, wall clock, output | Verified | `compileguard.py` (4 GiB, 256 MiB, 64, 300 s, 1 MiB) |
| QEMU sandbox, private run directory | Verified | `server.py` (`--unshare-all`) |
| Guest network restricted, no host forwarding | Verified | `server.py` (slirp `restrict=on`) |
| Concurrent runs capped, run wall clock | Verified | `server.py` (default 4, hard cap 6, 1800 s) |
| Access token compared in constant time; cookie HttpOnly, Secure, SameSite=Lax | Verified | `server.py` |
| `X-Forwarded-For` trusted only from listed proxies | Verified | `https.py` (`TRUSTED_PROXY_IPS`) |
| Build-cache disk bounds and low-disk refusal | Verified | `diskkeep.py` |
| `/server` not served | Verified | `server.py` |
| Request size limit | Partial | Checked from `Content-Length` and again after reading the body. A chunked request is buffered before the second check. Limit body size at the reverse proxy |
| Compile rate limiting | Partial | One global lock and a queue. Per-tab identity is a client-sent header. No per-IP limit |
| CSRF protection | Partial | Present on the sign-in and account routes. Not on `/api/compile` or `/api/projects` |
| Compile log scrubbing | Partial | Build and home paths are masked in compile logs. Other error paths were not traced |
| Per-address run limit | Added in this release | `accesslimits.py`, `server.py` run socket (`SIM_MAX_RUNS_PER_IP`) |
| Shared `/api/projects` closed by default | Added in this release | `accesslimits.py`, `server.py` (`SIM_PUBLIC_PROJECTS`). When turned on it still has no per-user authorization |
| WebSocket `Origin` check on `/api/run` | Not found | The token gate applies when a token is set |

### Two items that predated this branch, closed in this release

1. **`/api/projects` had no per-user authorization.** It is now off unless `SIM_PUBLIC_PROJECTS=1`. The routes themselves are unchanged, so turning it on brings the old exposure back for that instance.
2. **There was no per-client limit on runs.** One address is now limited by `SIM_MAX_RUNS_PER_IP`.

## Verification commands

```bash
npm run typecheck
npm run test:core
(cd web && for t in ui6_flag_test secheaders_test accesslimits_test; do python3 tests/$t.py; done)
PLAYWRIGHT_BROWSER_CHANNEL=chromium npm run test:hud
PLAYWRIGHT_BROWSER_CHANNEL=chromium npm run test:smoke
```

Inherited test failures and how they are marked: `docs/KNOWN_FAILURES.md`.

## What was measured, and where

All browser measurements are from headless Chromium with software GL on a development machine. **Nothing has been measured on a physical GPU or a phone.** Evidence files are written to `hud-evidence/` (not committed) by `npm run test:hud`.

## Not in this release

- BH1750 and water-level sensor emulation (deferred by decision until after Phase 5).
- Bloom in the 3D views (off until the blank-render bug in the legacy 3D view is root-caused; ADR-0002).
- Phone layouts for the 3D workbench view and the environment panel: a phone keeps the legacy phone layout in the workbench.
