# Open Source Box — local microcontroller + electronics simulator

Open Source Box: build & simulate microcontroller circuits in your browser. It supports ESP32 and Raspberry Pi Pico, with more boards planned.

It runs real ESP32 firmware: sketches are compiled by arduino-cli (esp32 core 3.3.12) and executed in Espressif's QEMU, with a patch that bridges the chip's pins to a circuit solver running in the browser.

## Quick start (your own machine: Linux, macOS or WSL2)
    ./setup.sh            # installs arduino-cli + the esp32 core, builds patched QEMU, creates a Python venv, starts the server
    ./setup.sh --start    # later runs
Then open http://127.0.0.1:8765/

Everything installs under `~/.esp32lab`. You need about 3 GB of disk; the first QEMU build takes 10–30 minutes.

Manual start, if the dependencies are already installed:

    QEMU_BIN=... QEMU_ROM_DIR=... python3 server/server.py --port 8765

`GET /api/compile/progress` is one learner's build, not a shared log. The page sends `X-Client-Id`. The server makes the compile id (`secrets.token_urlsafe(16)`, at least 22 characters) and returns it as JSON `compile_id` and the `X-Compile-Id` header. An id the client sends is ignored. Polls before that response use only `X-Client-Id`. After it, progress sends the server id in the query string or `X-Compile-Id`. The log is returned only when that record's client matches `X-Client-Id`. Anyone else, including a guessed id, gets HTTP 200 with `{"active":false,"elapsed":0,"log":"","stage":""}` — the same body as an unknown id. A queued tab still gets its own `wait` message. Records are capped at 20 KB and dropped 15 minutes after the build finishes.

A successful compile also returns `net_blocked_notice` (boolean). It is true when the include scan sees a network header such as `WiFi.h`, `HTTPClient.h`, or `WiFiClient*.h`, and `SIM_NET_NOTICE` is on (the default). Blink is false. The page then shows one status line: the sketch can reach the simulated devices in Open Source Box, but not the internet.

`?ex=blink|button|pot|potjs|rc|transistor|remote|blank` opens an example directly.

The shared workbench uses warm ivory surfaces, charcoal controls and teal focus/selection
accents. First visits default to light; the existing `esp32lab.theme` preference and
light/dark control still take precedence. Board previews reuse the simulator's SVG
renderers, not additional board models. **Open editor** bypasses the entry screen.
On phones, Circuit / Parts / Run / Code / More open the existing editor and drawers;
Code, Serial, Network and Scope remain available in the output drawer. Existing
interface choices (`?ui=2`, `3`, `4`) retain their behavior and saved layouts.
The desktop toolbar always keeps **More** visible. **More > Interface** opens
Studio Dark, and **Switch back** returns to the current interface; these switch
layouts, not the shared warm design.

`?missions=1` (also `true`, `yes`, or `on`) opens the Missions panel for that visit. `SIM_MISSIONS=1` (also `true`, `yes`, or `on`) writes `<meta name="missions" content="1">` on the lab page, which is the same switch for every visit. Unset, `0`, or any other value serves `index.html` unchanged and the panel stays out. The panel lists guided builds for the board chosen in the picker (ESP32 or Pico). Each step says which part to seat, which breadboard holes it uses, and which pins to wire. The check uses the circuit solver: the part has to be present and those pins have to share a net. **Wire it for me** builds the current step. On the classic canvas toolbar the Missions button sits clear of the top bar. At phone width that toolbar is hidden, so a floating Missions button sits clear of the top bar and the bottom controls, and Missions is also in the More menu. Studio Dark keeps its rail button and its floating button. Closing the panel and opening it again returns to the current step. Choosing that same mission again does not replace the wiring or the code. **Edit code** opens the sketch, and on a phone it opens the code sheet. **Start over** asks first and keeps the code. **Run** uses the JavaScript sketch already in the editor, which stays editable, and reports whether the LED blinks, the button lights it, the pot changes its brightness, the serial line appears, the buzzer beeps, or the light sensor moves the reading. Guests can open the missions that use only the starter parts. A mission that needs a locked part uses the same sign-in rule as the parts list. The schematic still opens on Tidy.

`?lessons=1`, `?quiz=1`, and `?compare=1` (each also `true`, `yes`, or `on`) turn on board lessons, the find-the-part quiz, and the ESP32 versus Pico comparison for that visit. `SIM_LESSONS`, `SIM_QUIZ`, and `SIM_COMPARE` write the matching meta tag. Each one is off unless it is set, and a flag that is off does not load its script. With all three off, `index.html` is unchanged. On the board picker, a board card gains **Learn this board** and **Quiz** only for the flags that are on, and **Compare** sits above the cards. A lesson has a short summary, the spec cards, the main parts labeled on the board, a pin guide (power, GPIO, ADC, PWM, and I2C, SPI, and UART labels), common pitfalls, a first sketch, and links to the matching examples and missions. The quiz asks about six clicks per board, with Hint, Skip, and a score that counts only a correct click on the first try. Choosing a column in the comparison selects that board and opens its examples. Tidy stays the schematic default.

Raspberry Pi Pico is on unless you turn it off. With no `pico` query and no meta tag, the page loads the board. `?pico=0` (also `false`, `no`, or `off`) is the kill switch and skips `pico.js`. `SIM_PICO=0` (also `false`, `no`, or `off`) puts `<meta name="pico" content="0">` on the lab page, which is the same kill switch for every visit. Unset `SIM_PICO` leaves the file unchanged and the board on. A saved Pico project or `?ex=pico-blink`, `pico-button`, or `pico-pot` still loads the board when the kill switch is on. `?ui=3` is Studio Dark. It does not change the Pico switch. The first screen asks you to pick ESP32 DevKit or Raspberry Pi Pico, then lists only that board’s examples. `?board=esp32` or `?board=pico` opens that list, and the last choice is remembered. With the kill switch on, the picker is skipped and the page matches the ESP32-only start. The Pico is in the classic palette and in the Studio Dark palette, including the phone parts sheet, and a Pico schematic opens in the Tidy arrangement. The sketch is JavaScript with arduino-pico pin numbers: the onboard LED is GP25 (pin 64 on Pico W), Pico Blink also drives an external LED from GP15, and `analogRead` is 10-bit by default. It is not MicroPython, and QEMU stays ESP32-only.

## What is emulated
| Stage | Status |
|---|---|
| 1. Compile, run, UART serial, digital GPIO (OUT, IN, enable, pull-ups via IO_MUX/RTCIO), RMT IR TX | ✅ works with unmodified Blink and Button |
| 2. SAR ADC (`analogRead`), LEDC PWM (`analogWrite`/`ledcWrite`), timers | ✅ ADC: the chip is modelled as the exact inverse of ESP-IDF's line-fitting calibration (eFuse Vref 1100 mV burned in the QEMU eFuse image, plus the IDF high-range LUT), i.e. a typical chip's non-linear response. `analogRead` gives the raw code a real chip would and `analogReadMilliVolts` is within ±1 mV up to the 3.13 V ceiling. LEDC duty, frequency and hardware fades (`ledcFade`, fade-end interrupt) drive the pin |
| 3. Networking | ✅ `WiFi.begin()` brings up real lwIP over QEMU's open_eth NIC with slirp. The real HTTPClient runs over TCP to the mock devices. UDP (`WiFiUDP`) is real lwIP too: frames go over a QEMU hub to the server and back to the mock devices (the remote's Kasa Eco toggle). There is no 802.11 radio. Sketches can reach the simulated devices in Open Source Box, but not the internet, which is blocked for safety. Requests to real websites will fail even if your code is fine. |
| 4. I²C | ✅ The emulated ESP32 I²C controller is bridged transaction by transaction to virtual parts: SSD1306 128×64 OLED (shows the real framebuffer), BME280 and MPU6050 (sliders in the Inspector). Unmodified Adafruit libraries work. SDA=21, SCL=22, VCC must be powered |
| 5. SPI | ✅ SPI2/SPI3 (HSPI/VSPI) user transactions are bridged to virtual parts: ILI9341 240×320 TFT (CASET/RASET/RAMWR, MADCTL rotations, rendered on a canvas), MCP3008 8-channel ADC (bit-level protocol) and a microSD card (SPI-mode SDHC, 64 MB sparse FAT16 image with HELLO.TXT, read and write). Unmodified Adafruit_ILI9341, Adafruit_MCP3008 and the core SD library work. Write-only traffic (TFT pixels) is streamed and coalesced; when a CS of a MISO-driving part is low the transaction runs in lock-step |
| Not yet | Bluetooth, 802.11, deep sleep, SPI DMA (`spi_master` with DMA buffers), ST7789. A client must answer ADC/I²C requests in lock-step, otherwise the firmware waits |

The circuit solver uses modified nodal analysis with Newton–Raphson, and backward-Euler for transients. It models R, C, LED/IR LED (with burn-out), diode, zener, NPN/PNP, MOSFET, buttons, switches, pot, LDR, LDO, battery and supplies, buzzer, volt- and ammeters, and a 4-channel scope.

## Examples, My Projects and wiring
- With the workbench enabled (`UI2=1` or `?ui=2`), first-time visitors are offered Guided Blink first. **Getting started** in the menu reopens the choices; starting a new guide saves the outgoing project first and keeps it untouched if saving fails. The five-step guide defaults to GPIO 2 but lets learners select any output-capable GPIO exposed on this ESP32 board. The circuit banner and Code lesson share the selection, which is locked while running. Choosing a pin updates the wiring instructions, complete `LED_PIN` sketch reference, and validation without changing the learner's code or wires; input-only pins are excluded. The lesson explains moving the ESP32 end of the resistor wire, declaring or updating `LED_PIN`, `pinMode(..., OUTPUT)`, HIGH/LOW, and changing both delays. Completion requires the selected GPIO to be configured as an output and the external LED to turn on and off through a valid series resistor path; changing GPIO resets previous evidence. The lesson uses the normal Code-panel scroll area on phones. **Review code** reopens the instructions; dismissing the guide or changing projects removes the lesson, and starting a new guide defaults to GPIO 2 again.
- The code panel names execution choices **Arduino C++ (ESP32)**, **JavaScript (browser)**, and **Circuit only (no code)**. Compiler definitions remain available under **Advanced**. On phones, Run/Stop is available in the code panel and bottom navigation; **Fit** frames the circuit without overriding a manually panned/zoomed view on resize.
- Part-editing shortcuts leave focused controls alone. Arrow keys switch focused view, side-panel, and part-set buttons instead of moving circuit parts; the parts search also has an accessible label.
- Examples (`?ex=…`) open **read-only**. "Make a copy" (or simply editing code, defines, parts or wires) copies it into **📁 My Projects**, which auto-saves to localStorage and opens with `?p=<id>`. My Projects: open, rename, duplicate, delete, export/import JSON, and an optional **server copy** (`/api/projects`, stored in `SIM_PROJECT_DIR`, default `~/.esp32lab/projects`).
  Local edits are saved after 600 ms and flushed before opening another project/example or importing, when the page becomes hidden, and on page exit. "Not saved" means the latest edits have not been written; "Saved locally" does not confirm a server or account copy. A failed save keeps the current project open and exportable, blocks replacement, and can be retried with Save after freeing storage. Browsers do not guarantee exit events on a forced close. Account downloads preserve both versions when any durable project content differs, including headers, defines, runtime mode and device settings.
- Wiring: click a pin, then click the target pin (dragging works too). A preview follows the cursor, pins snap from a few pixels away, hovering shows the pin name (e.g. "ESP32 GPIO4") and highlights everything on the same net (breadboard strips too). Clicking empty space adds a bend, Esc cancels, and "right-angle wires" routes with L bends. Select a wire and press Delete/Backspace to remove it; right-click it for delete, colour or bends; double-click it to add a bend and drag the white handles. Ctrl+Z/Ctrl+Y undo and redo. Labelled key shortcuts only press keys while the sketch is running.

## Network log and virtual devices (Wi-Fi remote)
- **Network tab** (next to Serial): timestamped WiFi/DHCP/DNS/TCP connect/HTTP (method, host:port, path, status, bytes, latency, errors) and UDP send/recv of the emulated ESP32, decoded by the server from the QEMU network hub and the slirp guest-forwards, plus the virtual devices' reactions (`DEV`) and firmware `[net]` lines (`FW`). Filter box (`http`, `udp`, `8060`, `errors`…), Copy and Clear. Turn off with `?netlog=0` (browser) or `SIM_NETLOG=0` (server).
- **Virtual devices** (Devices tab, `js/devices.js`): Sony Bravia (IRCC SOAP + JSON-RPC `setPowerStatus`, `X-Auth-PSK`, default PSK `0000`), Roku ECP (`POST :8060/keypress/<Key>`), Eco Plug (legacy UDP 80 and KAB UDP 1022). Addresses that reach them from the emulated ESP32:
  - `host.sim.internal` (any `*.sim.internal`; legacy `*.wokwi.internal` still accepted) → 10.0.2.100, ports 80, 8060, 8080 (the `-DSIM` build: Sony `host.sim.internal:8080`, Roku `:8060`, Eco `10.13.37.2`).
  - Real LAN addresses also work: TCP to 192.168.x.x / 172.16–31.x.x / 10.x.x.x (not 10.0.2.x) on ports 80/8060/8080 is redirected to the virtual devices, and UDP to any non-slirp address goes to them. So the firmware's real targets (Sony 192.168.1.50, Roku 192.168.1.60:8060, Eco 192.168.1.70) behave the same when those addresses are in the sketch. Set a text value at the top of the sketch, for example `#define SIM_SONY_HOST "192.168.1.50"`. The Defines box still accepts a simple quoted address such as `SIM_SONY_HOST="192.168.1.50"` or `SIM_SONY_HOST="host.sim.internal"` (letters, digits, `.`, `_`, `:`, and `-`, up to 64 characters, no spaces or slashes, and no leading `-`) so older projects keep building. Anything else belongs in the sketch as `#define`. Simple names such as `SIM` and `SIM_NO_LAN_REMAP` stay valid (the bundled remote example posts `SIM` only). Build with `SIM_NO_LAN_REMAP` in Defines to switch the LAN redirect off.
  - **Real devices**: the emulator cannot reach your home LAN (slirp NAT on the server). Flash `firmware/remote.ino` to a real ESP32 **without** `SIM`, set `WIFI_SSID`/`WIFI_PASS`, `SONY_IP` + `SONY_PSK` (TV: Network > IP control > Authentication "Normal and Pre-Shared Key"), `ROKU_IP` (Roku: Settings > System > Advanced > Control by mobile apps = Enabled/Permissive) and `ECO_IPS`, and give each device a DHCP reservation. Serial shows the same `[net]` diagnostics.
- Key taps are held until the firmware has had time to scan and debounce them, and the server caches GPIO-input answers per pad state (`SIM_GPIO_CACHE=0` / `?gcache=0` to disable) so lock-step keyboard scanning stays fast through a tunnel.

## How it fits together
- `server/server.py`: FastAPI. `/api/compile` runs arduino-cli. `WS /api/run/{id}` starts QEMU and relays the GPIO bridge, UART and the HTTP guest-forward. `server/diskkeep.py` bounds the disk those two use.
- `server/qemu-patch/`: the QEMU patch plus its BASE_COMMIT.
- `server/shims/QemuEth`: the open_eth + lwIP WiFi replacement, with a DNS hook for `*.sim.internal` (and legacy `*.wokwi.internal`).
- `server/shims/QemuNet`: a UART-only fallback, used when the request asks for `"net":"shim"`.
- `js/`: the editor, solver, parts, the runtime bridge and the mock devices.

## Disk

`/api/compile` shells out to `arduino-cli compile` (not esp-idf). A warm Blink compile used to leave about **66.3 MiB** (69,523,776 bytes) behind, which matches the production drop from ~940 MB free to ~877 MB during ordinary use. Measured with arduino-cli 1.5.1, esp32 core 3.3.12, FQBN `esp32:esp32:esp32doit-devkit-v1`, and `web/examples/Blink.ino`, after the core archive already existed. The first compile on an empty cache also writes the core archive below (2,794,876 bytes) and a slightly larger sketch tree (28,087,018 bytes).

What one warm compile used to keep, and where:

1. `{SIM_BUILD_DIR}/esp32sim-builds/<16-hex id>/` — **47,665,946 bytes**. `SIM_BUILD_DIR` defaults to the system temp dir (so this is `/tmp/esp32sim-builds/`). `setup.sh` uses `~/.esp32lab/builds`. The Docker image uses `/home/sim/builds`.

    | File | Bytes |
    |---|---:|
    | `sketch/sketch.ino` | 707 |
    | `sketch/build/esp32.esp32.esp32doit-devkit-v1/sketch.ino.map` | 11,483,387 |
    | `sketch/build/.../sketch.ino.elf` | 5,704,084 |
    | `sketch/build/.../sketch.ino.merged.bin` | 4,194,304 |
    | `sketch/build/.../sketch.ino.bin` | 257,840 |
    | `sketch/build/.../sdkconfig` | 113,980 |
    | `sketch/build/.../sketch.ino.bootloader.bin` | 23,488 |
    | `sketch/build/.../boot_app0.bin` | 8,192 |
    | `sketch/build/.../sketch.ino.partitions.bin` | 3,072 |
    | `sketch/build/.../build.options.json`, `partitions.csv`, `flash_args` | 905 |
    | `out/sketch.ino.map` | 11,483,387 |
    | `out/sketch.ino.elf` | 5,704,084 |
    | `out/sketch.ino.merged.bin` | 4,194,304 |
    | `out/sketch.ino.bin` | 257,840 |
    | `out/sketch.ino.bootloader.bin` | 23,488 |
    | `out/sketch.ino.partitions.bin` | 3,072 |
    | `flash.bin` (the image QEMU boots) | 4,194,304 |
    | `log.txt` (verbose log; 56 lines for Blink) | 15,508 |
    | `net.txt` | 0 |

    The `sketch/build/` tree is the ESP32 "export binaries" hook. `out/` is a second copy from `--output-dir`. `flash.bin` is a third copy of the merged image. Nothing deleted these except a compile timeout, which removed only this directory.

2. `~/.cache/arduino/sketches/<MD5 of the sketch path>/` — **21,857,830 bytes**. Same elf, map, and merged image again, plus `sdkconfig`, `includes.cache`, `compile_commands.json`, and a small `sketch/` preprocess dir. The directory name is the uppercase MD5 of the absolute sketch path (a different directory for every distinct sketch). arduino-cli 1.5.1's purge still scans `$TMP/arduino` (empty in this measurement) and only drops entries older than 30 days, so this tree was never removed. `$XDG_CACHE_HOME/arduino` is used instead of `~/.cache/arduino` when that variable is set.

One core archive is created on the first compile and then reused, which is what keeps the next Blink fast: `~/.cache/arduino/cores/esp32_esp32_esp32doit-devkit-v1_<hash>/core.a` (2,794,876 bytes). Installed cores and libraries (`~/.arduino15`, `~/Arduino`, or `ARDUINO_DIRECTORIES_DATA` / `ARDUINO_DIRECTORIES_USER`) are a separate, much larger tree and are not a per-compile leak.

A QEMU run copies `flash.bin` to `$TMPDIR/esp32run-<random>/flash.bin` (4,194,304 bytes) plus `efuse.bin` (124 bytes) and the gpio/uart sockets. That directory was removed when a run ended normally. It was left behind if QEMU failed to connect, or if the process was killed before the cleanup at the end of the session.

What happens now:

- Each compile uses a fresh `esp32build-*` directory for the sketch and for `--output-dir`. It is deleted in a `finally` block after `flash.bin` is published, or the compile fails, or it times out. The matching `sketches/<MD5>` tree is deleted in that same `finally`. `--build-path` is not passed: on arduino-cli 1.x that flag turns off the core cache and rebuilds the ESP32 core every time.
- The published entry is only `flash.bin`, `log.txt`, and `net.txt` (about 4.2 MB for Blink). Repeat runs of the same source are still a cache hit. The build log for a hit is only this request's line, for example `[0.0s] cached (originally built in 41.4 s)`. It does not replay the stored `[41.4s] compile` line or the stage lines from that build (`Building network stack...`, `Compiling sketch...`, `Linking...`).
- The core archive stays. It is capped by size and age, least-recently-used, and the newest archive is kept even when it is the only one over the cap. Compiled library archives under the same cache (`libraries/`), if present, are capped the same way. The installed core and library sources are never deleted.
- A network sketch (QemuEth + the Arduino `Network`, `HTTPClient` and `NetworkClientSecure` objects) used to recompile those files on every edit. arduino-cli puts them in the sketch tree, and that tree is deleted after each compile, so the ~40 s cost came back on every cache miss. The first such compile now archives those objects as `<arduino-cache>/netstack/<key>/libnetstack.a` (about 2.6 MB) plus the `libraries.cache` include list. A later edit links that archive (`--skip-libraries-discovery`) instead of rebuilding it. The key is the toolchain version and path, the esp32 core version, the FQBN, the `-D` defines, and a hash of the QemuEth sources, so a compiler or shim change misses. Defines stay in the key: `-DSIM_NO_LAN_REMAP` changes `qemu_eth.cpp`, so a different define list is a different archive. On startup the server builds the archive in the background for the defines the Wi-Fi remote example posts (`SIM`, read from `js/examples.js` and run through the same sanitizer as `/api/compile`). It skips that build when the archive is already present. `SIM_NETSTACK_WARM=0` turns the warm-up off; the default is on. Sketch deletion, firmware reclaim, and the orphan sweep leave `netstack/` in place. It has its own size and age cap; the newest archive is kept when the cap is tight, same as `core.a`.
- On startup, orphan `esp32build-*`, `esp32run-*`, and `arduino-sketch-*` directories older than an hour are removed, and existing `out/` and `sketch/` directories left by older servers are stripped off any published image. That reclaims the historical leak without throwing away `flash.bin`.
- QEMU's private directory is removed when the run ends: stop, QEMU exit, the resume grace after a disconnect, or a failed start. It is not removed while QEMU is still running for a reconnect, because the drive file has to stay.
- If free space on the build or cache filesystem is under `SIM_MIN_FREE_MB`, the server drops firmware images and sketch trees (and extra core archives) first. A filesystem smaller than that floor, such as a small `/tmp` tmpfs, only has to keep 32 MB free. If the disk is still short, `/api/compile` returns `low disk: … Compile was not started.` and does not launch arduino-cli.

On this machine the same Blink took 7.8 s with an empty core cache, 4.2 s once `core.a` existed, and 4.1 s when the sketch trees had been deleted first. Deleting the per-compile trees does not change the warm time. The server's ~8 s cold Blink is the same `arduino-cli compile` invocation as before.

| Variable | Default | Meaning |
|---|---|---|
| `SIM_BUILD_DIR` | system temp dir | Parent of `esp32sim-builds/`. Images land in `<dir>/esp32sim-builds/<id>/`. |
| `SIM_BUILD_CACHE_DIR` | (discovered) | arduino-cli build cache to cap. Also reads `ARDUINO_BUILD_CACHE_PATH`, `build_cache.path` in `arduino-cli.yaml`, `$XDG_CACHE_HOME/arduino` or `~/.cache/arduino`, and always checks `$TMP/arduino`. |
| `SIM_MIN_FREE_MB` | `300` | Free-space floor on the build and cache disks. Below it, caches are evicted and the compile is refused if still short. |
| `SIM_ORPHAN_MAX_AGE_S` | `3600` | Startup sweep age for `esp32build-*`, `esp32run-*`, and `arduino-sketch-*`. |
| `SIM_IMAGE_CACHE_MAX_MB` | `128` | Cap on published `flash.bin` entries. Live runs are not evicted. |
| `SIM_IMAGE_CACHE_MAX_AGE_S` | `604800` | Max age of a published image (7 days). |
| `SIM_SKETCH_CACHE_MAX_MB` | `0` | Cap on `sketches/` trees. `0` deletes them (they are keyed by a temp path and are not reused). Set a positive value only to keep trees for incremental rebuilds. |
| `SIM_SKETCH_CACHE_MAX_AGE_S` | `3600` | Max age of a sketch tree when the byte cap is non-zero. |
| `SIM_CORE_CACHE_MAX_MB` | `512` | Cap on `cores/` and compiled `libraries/` archives. The newest archive is always kept. |
| `SIM_CORE_CACHE_MAX_AGE_S` | `2592000` | Max age of a core archive (30 days). The newest one is kept past this age. |
| `SIM_NETSTACK_CACHE_DIR` | `<arduino-cache>/netstack` | Prebuilt QemuEth/lwIP archive. Not deleted by the sketch wipe or the orphan sweep. |
| `SIM_NETSTACK_CACHE_MAX_MB` | `64` | Cap on `netstack/<key>/` entries. The newest archive is always kept. |
| `SIM_NETSTACK_CACHE_MAX_AGE_S` | `2592000` | Max age of a network-stack archive (30 days). The newest one is kept past this age. |
| `SIM_NETSTACK_WARM` | `1` | At startup, build the network archive for the defines the browser posts (`SIM` on the Wi-Fi remote). Skips when that archive is already present. `0` turns it off. |
| `SIM_COMPILE_QUEUE` | `1` | Different browser tabs wait in a FIFO for the one compiler instead of getting HTTP 429. `0` restores the old gate: a second user compile is 429, and a compile that arrives during the startup warm-up waits on that task. |
| `SIM_PUBLIC_PROJECTS` | `0` | The shared, sign-in-free server copy of projects (`/api/projects`). Off, those routes answer 404 and the page does not offer "server copy". Every visitor shares one directory there, so turn it on only where every visitor is trusted. Account snapshots are not affected. |
| `SIM_MAX_RUNS_PER_IP` | one fewer than `SIM_MAX_RUNS`, at least 1 | QEMU runs one client address may hold at once. `0` is no per-address limit. The address is the TCP peer, or the client named by a proxy in `TRUSTED_PROXY_IPS`. |
| `SIM_SECURITY_HEADERS` | `1` | `0` removes `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and the content security policy. |
| `SIM_CSP` | `report` | `report` sends the content security policy as report-only, `enforce` enforces it, `off` leaves it out. |
| `SIM_COMPILE_QUEUE_MAX` | `4` | How many compiles may wait behind the one that is running. Past that, `/api/compile` is 429: `Server busy, N builds queued — try again shortly`. |
| `SIM_COMPILE_QUEUE_TIMEOUT_S` | `120` | How long a queued compile waits for the compiler. Past that, 429: `Timed out waiting for a build slot after N s — try again shortly`. |
| `COMPILE_HINTS_ENABLED` | `0` | Plain-language compile errors. Unset, `0`, or any value other than `1`, `true`, `yes`, or `on` serves `index.html` unchanged, and a failed compile still opens the build log. `1` writes `<meta name="compilehints" content="1">` and `compilehints.js` into the lab page (`/` and `/index.html`) so the editor shows one sentence, highlights the line, and keeps the raw compiler output behind "Show full compiler output". Set it back to `0` and restart to roll the behaviour out. The meta rides in the page itself; there is no extra request. |
| `SPONSOR_UI` | `0` | Default for the Support and social links switch (`sponsor` at `/admin`). `1`, `true`, `yes` or `on` shows the Support link and the social links; an admin's choice overrides it. See Feature switches. |
| `SUPPORT_CTA` | `1` | Default for the Support call to action switch (`supportcta` at `/admin`). `0`, `false`, `no` or `off` removes the top-bar Support button, the menu entries and the once-only note; an admin's choice overrides it. See Feature switches. |
| `SCHEMATIC_EDIT` | `0` | Default for the Schematic editing switch (`schedit` at `/admin`). `1`, `true`, `yes` or `on` lets visitors move and turn parts in the schematic view; an admin's choice overrides it. See Feature switches. |
| `STATUS_STRIP_ENABLED` | `0` | Compile-timeout copy and the build-server line. Unset, `0`, or any value other than `1`, `true`, `yes`, or `on` leaves a timeout on the status chip, the serial line, and a toast, and a missing backend on the connection dot. `1` writes `<meta name="statusstrip" content="1">` and `statusstrip.js` into the lab page. A timeout then shows one sentence on the compile card, and adds "It's saved." only when this visitor already has a project copy. A build server that is down or missing its tools shows "Can't reach the build server right now. Your work is safe; Run will work again when it's back." next to Run after one failed `/api/health`, and removes that line when a later check succeeds. A healthy tab checks every 30 s with ±20% jitter. After a failure the waits are 5 s, 10 s, 20 s, 40 s, then 60 s, and a recovery returns to the healthy interval. A hidden tab sends nothing. Focus, becoming visible, or Run checks once immediately. Set it back to `0` and restart to roll the behaviour out. |
| `SCHEMATIC_MATCH_LAYOUT` | `1` | The schematic opens on the Tidy column layout. Like breadboard is opt-in, remembered per saved project in `localStorage` as `esp32lab.schLayout.<id>`. Each unsaved draft gets its own `esp32lab.schLayout.draft.<draftId>` (recorded in `esp32lab.schLayout.draftIndex`). The stored value is the plain text `board` or `tidy`, or JSON `{"mode":"board"|"tidy","lastSeen":<ms>}`; a plain value still selects that mode. `lastSeen` is refreshed while the owning tab is open, on `visibilitychange` and `pagehide` and at most once a minute. That tab records its draft ids in sessionStorage `esp32lab.schLayout.tabDrafts`. The first save copies the mode onto `esp32lab.schLayout.<id>` as plain text, deletes the draft key, and drops that id from the index and from this tab's session list. Draft ids are `[A-Za-z0-9_-]{1,40}`. A sweep deletes only this tab's drafts that were saved or discarded, plus orphans whose `lastSeen` is older than 24 hours (`DRAFT_TTL_MS`). A key this tab still owns, a key with a fresh `lastSeen`, and a plain `board` or `tidy` value are left in place, so another open tab's draft is never deleted. Project keys and example keys are never removed. The retired shared `esp32lab.schLayout.unsaved` key is still removed. Download adds `schLayout` to the file the same way Export does, and Import of that file restores the choice. A missing choice is not written, so the sheet stays Tidy. Duplicate and Import copy an explicit `board` or `tidy` onto the new id (Import reads `schLayout` from the JSON, then drops that field so it is not stored on the project). Make a copy does the same, and also copies an example's tab choice from `sessionStorage` `esp32lab.schLayout.ex.<example>` onto the new project's local key. A read-only example remembers the choice only for this tab; a new visit or another example opens on Tidy. `0` writes `<meta name="schmatch" content="0">` into the lab page (`/` and `/index.html`) so every visitor gets the column layout and the Breadboard / Tidy choice is hidden, and `?schmatch=` on that page is ignored. Any other value, including unset, serves `index.html` unchanged and `?schmatch=0` or `?schmatch=1` applies for that visit. The meta rides in the page itself; there is no extra request. |
| `SIM_COMPILE_SANDBOX` | on | Run the include check and `arduino-cli` inside bubblewrap so the compiler cannot read the rest of the host. Bubblewrap is the only sandbox. The only unsandboxed value is the literal `off`. `SIM_SANDBOX=off` is the same switch when `SIM_COMPILE_SANDBOX` is unset. Unset, `0`, `1`, `auto`, and any other value keep the sandbox on. If `bwrap` is missing, its probe fails, or the seccomp filter cannot load, every compile and every run is refused with `reason=infra`. On the page the learner sees "The simulator couldn't start. Try again in a minute. Your sketch is fine and saved." A failed probe is remembered for 60 seconds and keeps blocking; it is never treated as a pass. There is no unsandboxed fallback. A typo in the sketch is still `reason=scan`. The compile sandbox does not mount `/proc`. The shared Arduino cache is read-only inside the sandbox. Each build gets a private scratch directory, deleted when the build finishes. Live must never set `off`. Startup logs `compile sandbox OFF (unsafe, dev only)` when it is set. |
| `SIM_COMPILE_SANDBOX_IMAGE` | (unset) | Ignored. Docker is not a compile or run backend. |
| `SIM_QEMU_NET_RESTRICT` | `1` | QEMU user-net gets `restrict=on`. The guest keeps DHCP and the existing `guestfwd` to `10.0.2.100` (ports 80, 8060, 8080). `0` is the old open slirp network. Every run, Blink included, is inside `bwrap --unshare-all`, so slirp has no host route and `restrict=on` is a second line. A blocked TCP connect returns within 3 s (`connect_failfast` in the QemuEth shim). |
| `SIM_QEMU_LIB_DIRS` | (unset) | Optional `os.pathsep`-separated list of absolute directories appended after QEMU's own lib dirs on `LD_LIBRARY_PATH` only. Each entry is realpath'd, must be a root-owned directory, and no component up to `/` may be group- or world-writable. `/tmp`, `/var/tmp`, `/dev/shm`, the projects directory, and the build directory are refused, as are a symlink component, `..`, and a control character (logged with `repr` on one line). An inherited `LD_LIBRARY_PATH` is not copied onto QEMU or onto the host `bwrap` process. `LD_PRELOAD`, `LD_AUDIT`, and any other `LD_*` are not passed either. |
| `SIM_NET_NOTICE` | `1` | When a sketch includes a network header, `POST /api/compile` sets `net_blocked_notice` to true and the page shows the one-time network status line. `0` leaves the field false. |
| `SIM_SANDBOX_WALL_S` | `300` | Wall-clock cap for a sandboxed compile, in seconds. `SIM_COMPILE_TIMEOUT`, when set lower, wins. |
| `SIM_RUN_WALL_S` | `1800` | Wall-clock cap for a sandboxed QEMU session, in seconds. A positive `SIM_RUN_CAP` that is lower wins. |
| `SIM_SANDBOX_AS_BYTES` | `4294967296` | `RLIMIT_AS` for a sandboxed compile and a sandboxed run (4 GiB). |
| `SIM_SANDBOX_FSIZE_BYTES` | `268435456` | `RLIMIT_FSIZE` for those jobs (256 MiB per file). |
| `SIM_SANDBOX_OUTPUT_BYTES` | `1048576` | Stdout and stderr kept from those jobs (1 MiB). The rest is dropped with `Output truncated: the sandbox stopped capturing after N bytes.` |
| `SIM_SANDBOX_NPROC` | `64` | `RLIMIT_NPROC` for those jobs. When the host can create a pids cgroup, the same number is written to `pids.max` for that job only. QEMU's main-loop thread pool is capped at 8 (`-object main-loop,id=ml,thread-pool-max=8`) so the default pool of 64 workers cannot use up this whole budget and abort with `qemu_thread_create: Resource temporarily unavailable`. |

Sketches can reach the simulated devices in Open Source Box, but not the internet, which is blocked for safety. Requests to real websites will fail even if your code is fine.

Under `restrict=on` a sketch still has DHCP, the explicit `guestfwd` TCP listeners on `10.0.2.100` ports 80, 8060 and 8080 (the Sony, Roku and Eco bridge), DNS names ending in `.sim.internal` rewritten to that address, the firmware LAN remap of other private addresses on those ports onto the same bridge (unless the sketch is built with `SIM_NO_LAN_REMAP`), and the unix-datagram frame tap (`-netdev dgram` on the same hub, not a `127.0.0.1` UDP socket). The only sketch that uses this is the Wi-Fi/IR TV remote. Its HTTP goes guestfwd to `relay.py` and a unix socket in the run directory; its Eco UDP is a frame on that tap. Nothing in that path needs the host network. `restrict=on` omits the DHCP router option, so the QemuEth shim sets the gateway to `10.0.2.2` and the Eco frame can leave the guest. The guest still cannot open TCP to `10.0.2.2` or to the public internet. `restrict=on` does not remove an explicit `guestfwd`. QEMU does not get a host `/proc` mount.

`tests/sketches/egress_probe/egress_probe.ino` checks that. Build it with compiler defines `SIM` and `SIM_NO_LAN_REMAP` (a `#define` in the sketch does not affect `qemu_eth.cpp`). Optional quoted define: `SIM_EGRESS_HOST="10.0.0.1"`. A pass is five lines, `EGRESS <ip>:<port> BLOCKED`, then `EGRESS DONE`. The five targets are `169.254.169.254:80`, `10.0.2.2:8765`, `10.0.0.1:80`, `192.168.1.1:80` and `1.1.1.1:80`. Without `SIM_NO_LAN_REMAP`, the two private addresses on port 80 are rewritten to `10.0.2.100` and look open.

A repeated Run from the **same tab** (the `X-Client-Id` sent from that tab's `sessionStorage`) is still 429 with `Retry-After: 3` while that tab's compile is in flight. A different tab waits. The page polls `/api/compile/progress` and, while it is queued, shows `Waiting for another build to finish…` (with the queue position) on the status line, in the build log, and in the Serial pane. The Run button stays disabled and spinning, labelled `Waiting…`. A compile queued on the startup network warm-up says `Preparing network stack (first run after restart), about 40 s…` instead. The server logs `waited X.X s for warm-up` or `waited X.X s for build`. A firmware-cache hit returns before the queue and stays instant.

With `SIM_COMPILE_ENFORCE_TIMEOUT` left at its default, a compile that runs past `SIM_COMPILE_TIMEOUT` returns HTTP 504 and does not stay on Building…. The status line, on the desktop and on the phone, shows exactly `Your sketch took too long to build. It's saved. Try Run again, and if it keeps happening, make the sketch smaller.` The Run button is enabled again and its label is Run. An aborted compile fetch, or a fetch that times out in the browser, does the same for the button. The page does not retry that 504 (it still retries a 502 or 503 gateway drop).

| Variable | Default | Meaning |
|---|---|---|
| `SIM_COMPILE_ENFORCE_TIMEOUT` | `1` | Safe default. The compiler runs in its own session. Past `SIM_COMPILE_TIMEOUT` the server signals that whole process group (SIGTERM, then SIGKILL after `SIM_COMPILE_KILL_GRACE_S`), releases the queue slot, and `/api/compile` returns HTTP 504 with `reason` `timeout`. Only the exact value `0` turns this off and leaves the compile wait unbounded. Any other value, including empty or non-numeric, stays on. |
| `SIM_COMPILE_TIMEOUT` | `300` | Seconds one compile may run while enforcement is on. A non-numeric, NaN, or non-positive value uses 300. |
| `SIM_COMPILE_KILL_GRACE_S` | `2` | How long the compiler is given to exit after SIGTERM before the process group is SIGKILL'd. Values above 30 are capped at 30. A bad value uses 2. |

`/api/health` keeps `ok` (still a boolean), `qemu`, `arduino_cli`, `fqbn`, `runs`, and `notes` as they are. While enforcement is on (the default), it also reports the compile worker. With `SIM_COMPILE_ENFORCE_TIMEOUT=0` the deadline is not armed, so `compile_ok` stays true and `degraded` stays false.

| Worker | `compile_ok` | `degraded` | `compile_timeout_at` |
|---|---|---|---|
| Idle, or a compile still inside its deadline | `true` | `false` | unix time of the last timeout, or `null` if there has not been one |
| Still held at or past the deadline, including the kill grace | `false` | `true` | set when the timeout is recognized |
| Slot released after the timeout or a finished compile | `true` | `false` | unchanged |

`ok` does not flip because a compile is stuck.

## Staging copy

The public server stays the live lab. In Docker the live container is on the default bridge, so `127.0.0.1` inside it is the live container itself. The only upstream the env var accepts is `http://esp32lab-staging:8765` on an internal network. A loopback URL is refused. With the flag empty or rejected, `/staging` and `/staging/*` are 404 and every other response is unchanged. A rejected value never proxies. Unit tests that need a local upstream call `set_test_upstream`; that override is not an environment variable.

| Variable | Default | Meaning |
|---|---|---|
| `SIM_STAGING` | `0` | On the test-copy process, `1` adds `X-Robots-Tag: noindex, nofollow` to every response, serves `User-agent: *` / `Disallow: /` at `/robots.txt`, and marks the page `data-cl-env="staging"` so the banner and the `esp32lab-staging:` storage prefix are on at first paint. `/api/health` includes `"staging": true` only then. |
| `SIM_ACCESS_TOKEN` | empty (off) | On the test-copy process. A request without the token is 401: `This is a private test copy of Open Source Box.` Open `/?t=<token>` (through the live prefix, `/staging/?t=<token>`). The server sets cookie `cl_stage` (an HMAC of the token, not the token) `HttpOnly; SameSite=Lax; Secure`, no `Domain`, and redirects to the same URL without `t`. Lax is required so the cookie is still sent when Google or GitHub redirects back. Later requests, including the WebSocket upgrade, send that cookie. Comparison is constant-time. The log line is only `stage_auth=ok` or `stage_auth=denied`. |
| `SIM_STAGING_UPSTREAM` | empty (off) | On the live process. The only accepted value is `http://esp32lab-staging:8765` (a trailing `/` is allowed). The name is scheme `http`, host exactly `esp32lab-staging`, port `8765`, with no userinfo, no other path, no query, and no fragment. Any other hostname, any IP literal including `http://127.0.0.1:<port>`, `https`, or a path is logged once as `staging_proxy error: SIM_STAGING_UPSTREAM must be http://esp32lab-staging:8765; pass-through off` and the pass-through stays off. A redirect from the upstream is returned as received and is not followed. If the name does not resolve or the connection fails before the first byte, the response is the existing 502 page and the log is `staging_proxy status=502 ms=<n> reason=upstream_unreachable`. A timeout before that first byte uses `reason=upstream_timeout` and the same 502 page. A bug after the response has started is a 500. `/staging/<rest>` is forwarded to `<upstream>/<rest>` with the method, query, body and safe headers. Hop-by-hop headers are dropped. `X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `X-Forwarded-Host`, `X-Forwarded-Proto`, and `X-Client-IP` are stripped before the upstream request, in any letter case, including every duplicate. The proxy then sets one `X-Forwarded-For` from the connection peer only. The process is started with `proxy_headers=False` and `forwarded_allow_ips=""` so those inbound headers are never the client address. A `/staging` path is percent-decoded at most twice and answered 404 (`reason=bad_path`) with no upstream request when it contains a backslash, NUL, another control character, or a `.` or `..` segment, including a leftover escape that would decode to one of those. A clean path is forwarded as the server's normalized path. `/staging` redirects to `/staging/`. WebSocket `/staging/api/run/*` is bridged both ways, including binary frames and close codes. Timeout is 30 seconds. Body limit is the same `MAX_BODY` as live (200 KiB). The bytes are counted as they arrive, including a chunked body, and a `Content-Length` that understates the body is not trusted. Over the limit the response is `413 request too large` and nothing is forwarded. If the upstream is down, or it times out before the first byte, the response is 502. Both use the same static page as the 401, with `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`. The page does not include the request path, a request header, or the upstream address. The log line is `staging_proxy status=<code> ms=<n>` with no body, token or query string. |
| `SIM_BASE_PATH` | `/staging` when `SIM_STAGING=1`, otherwise empty | Public path of the test copy. The access cookie uses `Path=<base>/` (so `Path=/staging/` by default). Redirects after `?t=` use the same prefix, which keeps the browser on the live origin. Set `SIM_BASE_PATH=/` only when the test copy is opened directly, with no live prefix. |
| `SIM_PROJECT_DIR` | `~/.esp32lab/projects` | Give the test copy its own directory, for example `/data/staging-projects`. |
| `SIM_COMPILE_QUEUE_MAX` | `4` | Set `1` on the test copy so it cannot queue a pile of compiles. |

`SIM_TOKEN` (cookie `simtok`) is unchanged and is checked first. Leave it unset on the test-copy process. The two tokens are independent: the live `t` query and the staging `t` query are not the same secret.

Both processes share the browser origin, so the storage prefix is mandatory whenever `SIM_STAGING=1`. `js/storage.js` is the only module that reads `localStorage` or `sessionStorage`. With the page flag off, keys are exactly the live keys.

The test-copy process can be started on its own, from `web/`. `SIM_STAGING_UPSTREAM=http://127.0.0.1:8766` is refused, so a second local process does not receive `/staging/` traffic. Tests that need that hop call `set_test_upstream(('127.0.0.1', port))`.

```
SIM_STAGING=1 SIM_ACCESS_TOKEN=test123 SIM_PROJECT_DIR=/tmp/staging-projects \
  SIM_COMPILE_QUEUE_MAX=1 python3 server/server.py --port 8766
```

Checks against that process:

```
curl -sI 'http://127.0.0.1:8766/?t=test123'               # 302 Location: /staging/  and Set-Cookie cl_stage; Path=/staging/
curl -sI http://127.0.0.1:8766/api/health                 # 401, plain private-copy page
curl -sI -H "Cookie: cl_stage=<value>" http://127.0.0.1:8766/api/health   # 200, X-Robots-Tag: noindex, nofollow
```

On the live process, leave `SIM_STAGING_UPSTREAM` empty and `http://127.0.0.1:8765/staging/` is 404. Forwarding is the container name in the run steps below.

## Test-copy container

The live container is on Docker's default bridge, so a loopback upstream would hit the live container and every `/staging` request would be 502. The test copy is its own container on an internal network, reached by name. It has its own data volume, a half CPU, and one compile and one run at a time. This server has no `SIM_MAX_CONCURRENT`; `SIM_COMPILE_QUEUE_MAX=0` refuses a second compile while one is running, and `SIM_MAX_RUNS=1` is the run cap. The image command already listens on `0.0.0.0:8765` inside the container. Publish nothing on the host. Do not use `--network host`. Pass the token with `-e` and do not commit it. Cap the logs.

Save the live container before replacing it: `docker inspect esp32lab` written to `/home/opc/esp32lab-inspect-pre-v65.json`, and do that before `docker rm`.

```
docker network create --internal circuitlab-staging
docker run -d --name esp32lab-staging --network circuitlab-staging --cpus 0.5 \
  --log-opt max-size=10m --log-opt max-file=5 \
  -e SIM_STAGING=1 -e SIM_ACCESS_TOKEN \
  -e SIM_BASE_PATH=/staging \
  -e SIM_PROJECT_DIR=/data/staging-projects \
  -e SIM_COMPILE_QUEUE_MAX=0 -e SIM_MAX_RUNS=1 \
  -v esp32lab-staging:/data/staging-projects \
  esp32-lab
```

`SIM_ACCESS_TOKEN` with no value in that line is a reminder to set it in the environment you launch from (`-e SIM_ACCESS_TOKEN`), not a token written into the repo. Recreate `esp32lab` from v65 using that saved inspect, adding `-e SIM_STAGING_UPSTREAM=http://esp32lab-staging:8765` and `--log-opt max-size=10m --log-opt max-file=5`, then `docker network connect circuitlab-staging esp32lab`.

Verify on the live origin: `/api/health` is 200, `/staging/` with the `cl_stage` cookie is 200, `/staging/` without the cookie is 401 (the cookie gate is unchanged), and one compile on the main site succeeds.

Rollback: recreate `esp32lab` from the saved inspect without `SIM_STAGING_UPSTREAM`, or from the v64 image `65ffe4981b43` (main `21340d3`) plus `/home/opc/backup-v64`. Then `docker rm -f esp32lab-staging` and `docker network rm circuitlab-staging`. `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8765/staging/` is 404.

## Sign-in

Off unless `AUTH_ENABLED=1`. With the flag unset, `/auth` and `/auth/*` are the same 404 as any other unknown path, including POST, and the page does not request `/auth/session`. Google and GitHub each need their own flag and both client values. `AUTH_GOOGLE=0` removes the Google button; enable it only after the Google consent screen is ready for the intended audience. Email-code sign-in is separately opt-in, as described below.

With `AUTH_ALLOWED_ORIGINS` unset, the callback is `AUTH_BASE_URL` plus `/auth/google/callback` or `/auth/github/callback`. The Host header is not an input. Google's scope is `openid email profile`. GitHub's scope is `read:user user:email`. The session cookie is `cl_session`: HttpOnly, SameSite=Lax, no Domain. It is marked Secure on a direct https connection, or when the TCP peer is in `TRUSTED_PROXY_IPS` and sends `X-Forwarded-Proto: https`. A spoofed proto from any other peer is ignored. Sign-out is `POST /auth/logout` with the CSRF token. An `Origin` or `Referer` from another site is rejected even when the token is present.

### Two public hostnames

`AUTH_ALLOWED_ORIGINS` is optional. Leave it unset and sign-in stays on `AUTH_BASE_URL` alone: callbacks, the Origin/Referer check, and the "Enter it at …" line in the sign-in email all ignore the request host. That is the off path. Unset the variable and restart to roll back.

Set it to a comma-separated list of origins, for example `https://esp32lab.duckdns.org,https://opensourcebox.com`. For each request the app builds an origin from the host the request came in on. That host is the `Host` header, unless the TCP peer is in `TRUSTED_PROXY_IPS`, in which case it is a single `X-Forwarded-Host` and the scheme follows `X-Forwarded-Proto` (`https` or `http` only). A direct https connection stays https. A repeated header, a comma-separated list, or any value that is not one host is ignored, and a host that is not on the list is ignored. In every ignored case the request keeps `AUTH_BASE_URL`. The value is never copied into a redirect just because a client sent it.

The proxy in front of the app must send one `X-Forwarded-Host` (the public hostname, no port when it is the default) and `X-Forwarded-Proto: https`, and its own address must be in `TRUSTED_PROXY_IPS`. `www.opensourcebox.com` is redirected to the apex by that proxy, so the app only sees `opensourcebox.com`.

On that path:

- The OAuth `redirect_uri` is the request's origin plus `/auth/google/callback` or `/auth/github/callback`.
- `Origin` or `Referer` must be that same origin. Another origin on the list is still refused, because it is not the host this request came in on.
- The sign-in email says to enter the code at that same origin.

Register these callback URLs. Google allows both on one client, so `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` stay shared:

- `https://esp32lab.duckdns.org/auth/google/callback`
- `https://opensourcebox.com/auth/google/callback`

GitHub allows one callback URL per OAuth app. The app for `AUTH_BASE_URL` keeps `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, with callback `https://esp32lab.duckdns.org/auth/github/callback`. The app for the other host uses a pair named from that hostname: dots and hyphens become underscores, and the suffix is uppercase.

| Variable | Purpose |
|---|---|
| `AUTH_ALLOWED_ORIGINS` | Comma-separated origins. Unset is the off path. |
| `GITHUB_CLIENT_ID__OPENSOURCEBOX_COM` | Client id of the GitHub OAuth app whose callback is `https://opensourcebox.com/auth/github/callback`. |
| `GITHUB_CLIENT_SECRET__OPENSOURCEBOX_COM` | Client secret of that same app. |

Both values must be set or the pair is ignored. The `AUTH_BASE_URL` host uses its pair when both are set, and otherwise the default `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`. Any other host does not borrow the default app, because that app's callback URL would not match. A host with no usable GitHub credentials does not show the GitHub button, and `/auth/github` is 404 there. Google is hidden only when Google itself is off or has no client values. The same rule is what `/auth/session`'s `providers` object already tells the page, so the buttons follow the host without a page change.

`opensourcebox.com` is a live host, with `esp32lab.duckdns.org`. `AUTH_TEST_IDP` is refused when either one is `AUTH_BASE_URL` or on the allowlist.

Account data is `<SIM_PROJECT_DIR>/accounts/auth.sqlite` (directory `0700`, database and SQLite sidecars `0600`). `TRUSTED_PROXY_IPS` is a comma-separated list of exact IPs, with no ranges or wildcards. Empty trusts nobody. Production uses `172.30.0.250`. `X-Forwarded-For` changes the sign-in rate-limit address only when the direct peer is in that list, and the address used is the rightmost one that is not itself a trusted proxy.

The first successful sign-in creates an account; returning with the same provider identity reopens it. Google, GitHub, and email identities are **separate accounts**, even when their email address matches. They are never automatically linked.

After sign-in, if this device has N local projects, the page asks "Save your N projects to your account?". **Not now** is focused. Saving requires an explicit choice and keeps the prompt open on failures, with progress and **Try again**. Requests are split at the server's count and byte limits; retries are idempotent. Canceling stops further requests, but an already submitted request may finish. Originals always stay on the device.

**Save current project to account** remains available later in My Projects and the workbench account/More menu, including after choosing Not now. It saves the latest local edits as an account snapshot and shows the server save time. Further edits and the ordinary Save action remain local until another explicit account save; this is **not continuous cloud sync**. Changed snapshots preserve earlier account versions. The older **server copy** checkbox uses the separate, token-gated `/api/projects` storage and is not account saving.

`GET /auth/projects` lists that account's snapshots (name and last saved). `GET /auth/projects/<id>` returns one of them. Both are 401 when signed out, and neither returns another user's project. Opening one in My Projects saves a local copy and does not replace a different local project. `POST /auth/projects/import` returns `imported`, `unchanged`, `rejected` (id, name, reason), and `last_saved`. A partial save is HTTP 207; all-rejected input is 422. Limits are 40 projects and 1,000,000 request bytes per batch, 100,000 stored JSON bytes per project, and 500 snapshots per account. Invalid, oversized, full-account, and identifier-conflict cases are reported rather than silently skipped. A larger project can still be kept locally and exported as JSON.

Account projects are archived, not deleted. `POST /auth/projects/archive`, `/restore`, `/purge` (delete for good, archived projects only), `/copy` and `/zip` take `{"ids": [...], "csrf": "..."}` as JSON, at most 100 ids, and need the same token as the import. An archived project is kept 30 days and the archive holds 50 per account; when archiving would push older archived projects out, the answer is 409 `archive_full` with `would_drop` and nothing changes until the same request is sent with `"confirm": true`. Archived projects count towards the 500 an account may hold. Expired projects are removed by a sweep that runs at most once an hour on the back of an account request. `GET /auth/projects?archived=1` lists the archive (with `days_left`), and `?bodies=1&offset=&limit=` returns the projects themselves in pages of at most 24, for pictures. Every list and action answer carries `live_total` and `archived_total`. Saving an archived project again brings it back, counted as `restored` in the import answer. The logic is in `server/accountprojects.py`.

The workbench displays the current account and provider, places account actions first on phones, and restores focus to the actual sign-in trigger after dismissing the dialog. A failed `/auth/session` keeps a visible sign-in/retry entry without blocking guest work. A sign-out cancelled by navigation is ignored. A 429 from the sign-in rate limit logs one line, `auth rate_limit status=429 client=<prefix> source=peer|forwarded`, with IPv4 cut to /24 and IPv6 cut to /48. `TRUSTED_PROXY_IPS` logs one warning at startup when a value is not an exact IP, and that warning does not include the value.

Rollback: set `AUTH_ENABLED=0` and restart. The database file stays on the projects volume and is not read.

`GUEST_PARTS_LIMIT` defaults on when `AUTH_ENABLED=1` and off otherwise. `0`, `false`, `no`, or `off` turns the limit off while sign-in stays on. A signed-out visitor may place and run only the starter parts: `esp32`, `breadboard`, `led`, `resistor`, `pushbutton`, `potentiometer`, `buzzer`, `pico` (Raspberry Pi Pico and Pico W, the same part), and `key` (the push button in the Pico button example), plus the schematic symbols `ground`, `vcc33` (3.3 V), `vcc5` (5 V), and `label` (a net label). Those four symbols are not real components, so Pot, Fade, and Pot (JS) stay open. The Pico Blink, button, and pot examples use only this set, so a guest can run them. `GUEST_PARTS` is an optional comma list that replaces that set. Locked parts and locked examples show "Sign in free to use this part" and open the sign-in window. A saved project that already uses other parts still opens, and its saved data is not rewritten, but Run is refused until the visitor signs in. `POST /api/compile` allows a body that does not name parts (a code-only compile). A named circuit with a locked part is HTTP 403 `{"ok":false,"error":"guest_parts",...}`. `GET` is not used. The run socket requires `?parts=` for a guest and sends the same error when the list is missing or locked. Signed-in sessions are not limited. With `AUTH_ENABLED=0` the page is unchanged and every part is open.

Sign-in links, the "Try again" link on a provider error, and the callback redirect stay under `AUTH_BASE_URL`'s path. On staging that is `/staging/auth/...`, not `/auth/...` on the live site. The page reads `<meta name="cl-auth-base">` for the same prefix.

### Email signup and login

Email uses a **six-digit, one-time code**, not a password. Requesting a code does not create an account; successful verification does. Existing Google/GitHub behavior is unchanged.

Configure these values through the server environment or its protected OAuth env file. Do not commit credentials or paste them into chat.

| Variable | Default | Purpose |
|---|---|---|
| `AUTH_EMAIL` | `0` | Set to `1` to enable email when delivery is configured. Requires `AUTH_ENABLED=1` and a valid `AUTH_BASE_URL`. |
| `AUTH_SMTP_HOST` | empty | SMTP hostname, without a URL scheme. |
| `AUTH_SMTP_SECURITY` | `starttls` | `starttls` or `ssl`; plaintext SMTP is not supported. TLS certificates and hostnames are verified. |
| `AUTH_SMTP_PORT` | `587` (`465` for `ssl`) | SMTP submission port. |
| `AUTH_SMTP_FROM` | empty | Verified sender mailbox accepted by your mail provider. |
| `AUTH_SMTP_USER`, `AUTH_SMTP_PASSWORD` | empty | Set both for authenticated submission. Leaving both empty is only for a TLS relay you control. |

With missing/invalid delivery configuration, email is not offered and its endpoints return 404. There is no debug-code response, production mailbox, or insecure-delivery fallback. Configure the sender domain and permitted outbound SMTP access, then verify actual delivery before enabling the feature for users.

`POST /auth/email/start` accepts JSON `{email, next}` and returns a browser-bound `challenge`, pre-login `csrf`, `expires_in`, and `resend_after`. The code is emailed only; the database stores a code HMAC and challenge hash, not either raw value. This tab retains the challenge metadata in session storage so the code form can survive a reload; it never stores the entered six-digit code. `POST /auth/email/verify` accepts `{challenge, csrf, code}` plus `X-CSRF-Token` and the same session cookie. Both endpoints require an Origin or Referer for the host this request came in on (`AUTH_BASE_URL` when `AUTH_ALLOWED_ORIGINS` is unset), JSON bodies, and the existing authentication rate limit. The mailed code names that same host.

Codes expire after 10 minutes, can be used once, and allow five incorrect attempts. Resending invalidates the previous code, requires a 60-second cooldown, and is limited to five deliveries per address and thirty per client IP per hour. SMTP failures are explicit and revoke the pending code. Verification and session rotation are atomic. Logout clears the authenticated session. No passwords, mail credentials, or sign-in codes are logged.

Focused backend coverage can run without starting QEMU or the emulator server:

```
python -m unittest discover -s web/tests -p auth_email_test.py
npx playwright test --config web/tests/e2e/playwright.config.ts auth-workbench.spec.ts auth-off.spec.ts
npx playwright test --config web/tests/auth_e2e/playwright.email.config.ts
```

Install `web/tests/requirements.txt` in the test Python environment. Set `PLAYWRIGHT_PYTHON` to that environment's Python executable when it is not `python3`. The final browser command starts a loopback-only auth app with a fake `example.test` mailbox and exercises the real code-verification, cookie, snapshot, ownership, and logout endpoints.

The backend tests use an in-process auth ASGI app, fake mail delivery, and loopback Google/GitHub provider stand-ins. None of these tests prove production SMTP delivery or complete a real provider consent flow.

## Feature switches (admin page)

Every feature that can be turned on or off is listed once, in `server/features.py`. An admin flips them at `/admin`; a change applies on the next page load, with no redeploy.

- **Who is an admin:** signed-in accounts whose verified email is in `SIM_ADMIN_EMAILS` (comma separated). Sign-in must be on. With the list empty there are no admins. Everyone else gets the same 404 as any unknown page.
- **Defaults:** the older variables (`SIM_UI6`, `SIM_MISSIONS`, `SIM_LESSONS`, `SIM_QUIZ`, `SIM_COMPARE`, `SIM_PICO`, `SIM_PUBLIC_PROJECTS`, `STATUS_STRIP_ENABLED`, `COMPILE_HINTS_ENABLED`, `AUTH_GOOGLE`, `AUTH_GITHUB`, `AUTH_EMAIL`) are still the defaults. An admin's choice overrides one until it is reset on the page.
- **Where choices are kept:** `<SIM_PROJECT_DIR>/admin/features.json` (0600), on the data volume, so they survive a deploy. Staging and live keep separate choices as long as they have separate project directories. Deleting the file returns everything to its default.
- **What "off" means:** the older flags and the sign-in methods are refused by the server. The newer ones (Help links, Scope and Logic, Network and Devices, Parts list, Amazon links, 3D and Schematic views, example levels, bench circuits, Assemble & solder) hide the feature in the Glass HUD and the classic look; they are not a security boundary.
- **Home page** (`home`, off by default): with it on, visitors land on the Open Source Box home page (`js/home.js`, `js/home/*.js`, `css/home.css`) in the Glass HUD and the classic look, and reach the editor from it. Links that name an example or mission (`?ex=`, `?missions=`) or another mode (`#learn`, `#boards`, …) still open it directly. A reload in the editor (`#workbench`) stays in the editor; the first page load of a browser tab lands on the home. The home's files load only when the switch is on.
- **Projects screen** (`projbrowser`, off by default): the Projects button opens a full screen of project tiles with circuit pictures (`js/projects/model.js`, `js/projects/browser.js`, `css/projects-browser.css`). A tile opens a box with Open, Rename, Make a copy, Download and Delete. Delete moves the project to an Archive view, where it is kept 30 days (at most 50 projects) and can be restored or deleted for good. With the switch off the older Projects window is unchanged. Signed in, a "This device / Your account" switch shows the account's projects with the same tiles, box, ticks and archive (`js/projects/account.js`, through `clAuth.account` in `js/auth.js`); the list is one request and pictures load a page of 24 at a time as tiles scroll into view, because the account service is rate-limited. Account projects have no Rename: saving again under a new name does that.
- **Examples browser** (`exbrowser`, off by default): the shared Examples dialog (`js/examples/model.js`, `js/examples/browser.js`, `css/examples-browser.css`) with real circuit previews, search, board tabs and a level filter. The home page always uses it. With the switch on, the classic header's Examples button, the Glass HUD's Examples button and the start screen's "Browse examples" button open it too, in place of the small list and the start-screen cards; with it off those stay exactly as before. The dialog takes the theme of the surface it opens over. Older looks keep their own lists.
- **Support and social links** (`sponsor`, off by default; `SPONSOR_UI=1` in the environment turns it on): a Support link (https://buymeacoffee.com/opensourcebox) and YouTube, X, Reddit, Hackster and contact links. They sit in the page footer (classic, Night Bench, Glass HUD), in the Glass HUD top bar as a heart beside Help on screens 1280px and wider, in the phone's More sheet, and in the home page footer. The list is one array, `LINKS` in `js/sponsor.js`: add an entry (`id`, `label`, `href`, optional `icon`) to add Instagram, Discord or GitHub. Icons are inline SVG; nothing is loaded from another site. `?sponsor=1` shows them and `?sponsor=0` hides them for that page load only; nothing is stored. With the switch off the page has no support or social markup at all.
- **Schematic editing** (`schedit`, off by default; `SCHEMATIC_EDIT=1` in the environment turns it on): in the schematic view's Tidy arrangement, drag a part to move it, press R to turn it (boards and chips stay upright), use the arrow keys to nudge, and Shift-click or Shift-drag a box to select several. The breadboard view and the schematic are one circuit: a hand-set position is an optional `sch: { x, y, r }` field on the part, saved with the project, undone by the same Undo, and ignored by builds without the feature. "Re-tidy" removes every hand-set position and the sheet is the Tidy layout again. A project with no hand-set position opens in Tidy exactly as before, and with the switch off the schematic is view-only and ignores the field. `?schedit=1` or `?schedit=0` in the address decides for one page load. Code in `js/schedit/`. Wiring: click a pin, then another pin, to connect them (a dashed line follows the pointer, the pins it may end on are ringed, a click on the sheet adds a corner, Esc cancels). The connection is an ordinary project wire whose ends are on the two pins, so the breadboard view, the netlist and the simulator see it, and wires drawn in the breadboard view show in the schematic as before. Delete while a pin is picked takes the wires off that pin (on a breadboard: the wires in its row); a click on a drawn wire selects its net and Delete removes that net's wires. Pins that share a breadboard row stay joined until one is moved in the breadboard view. With the switch on, a wire that ends on a loose part's pin goes with the part when it is dragged in the breadboard view. Parts: with the schematic open, pick a part in the parts list and click the sheet where it should go (Esc cancels), or drag it from the list onto the sheet. It is an ordinary project part: in the breadboard view it is seated where it touches nothing (an empty row, or beside the board) until it is wired. Delete removes the selected symbols and the wires that would lead nowhere; Ctrl/Cmd+D duplicates the selection, Ctrl/Cmd+C then V copies it, Ctrl/Cmd+A selects every symbol; the Inspector edits the selected part as in the breadboard view. Breadboards and text labels have no symbol and are added in the breadboard view. Keyboard and touch: every symbol is a Tab stop (Enter selects, Shift+Enter adds), the pins of a selected symbol are Tab stops (Enter starts and ends a wire, Delete takes the wires off), focus is kept through redraws, and changes are announced in a polite live region. An action bar (Turn, Duplicate, Delete, Multi-select; Disconnect, Delete wires, Cancel) appears for what is selected or in hand, for phones that have no R, Delete, Shift or Esc; a touch picks the nearest pin within reach. Help: "Edit in the schematic" in `docs/help/03-building-circuits.md`. Saved corners: the corners clicked while drawing a wire are an optional field on that wire, `sch: [{ x, y }, …]` in sheet units, and the wire is drawn through them. They are used only on a sheet with hand-set positions, and only for a connection whose wires with corners reach every one of its pins (any other connection is routed automatically); ground connections stay ground symbols. **Re-tidy** clears corners with positions. Loose wires: deleting a part leaves its wires, as the breadboard view does; a wire with no pin past one of its ends (`SchEditOps.loose`) is drawn as a dashed red stub on the pin it hangs from and can be deleted or carried to another pin. Only wires left touching no pin at all are removed with the part.
- **Support call to action** (`supportcta`, on by default; `SUPPORT_CTA=0` in the environment turns it off): Buy Me a Coffee's yellow "Buy me a coffee" button in the top bar (Glass HUD and home page; a yellow square with the cup alone where the bar is tight, and in the classic header), "Buy me a coffee" as the first entry of the home page's More menu and the phone's More sheet (the pictures are `img/bmc-button.png` and `img/bmc-cup.svg`, served from this site; see `notices.html`), and a note shown once per browser after a visitor's first run has stopped ("Enjoying Open Source Box? Help keep it free → Support"). Add `?supportcta=0` or `?supportcta=1` to the address to try either state for one page load. With it off none of this markup exists. The footer links stay under `sponsor`.
- **Sign-in methods** can be switched off here but not on: a method needs its credentials in the environment first. The last working method cannot be switched off.
- **Adding a switch:** add a `Feature(...)` row in `server/features.py`; for a browser-side one also add its key to `KEYS` in `js/features.js` (a test compares the two) and hide its controls in `css/features.css` or ask `Features.on('key')`.

Tests: `cd web/tests && python3 -m unittest features_test`, `node --test tests/features.test.js`, and `web/tests/e2e/features.spec.ts`.

## Tests
- `node --test tests/*.test.js`: solver, JS-sketch runner, remote logic and the network log.
- From the repository root, `npm run test:core` runs the initially gated core regressions and `npm run test:smoke` runs static, mocked browser persistence checks. See `tests/README` for scope, dependencies and known wider-suite failures.
- `python3 tests/diskkeep_test.py`: firmware-image reclaim, sketch/core LRU eviction, orphan sweep, the low-disk guard, the network-stack cache (it survives sketch cleanup and the orphan sweep, the size cap evicts the oldest entry, a shim-hash change misses, a firmware-cache hit is only the `[0.0s] cached` line, and the startup warm-up uses the browser's `SIM` define so its key matches a browser compile), and the compile-queue flags.
- `python3 -m unittest tests/compile_queue_test.py` (from `web/`): two clients compile at once and the second waits, the same tab is still rate-limited, the queue cap and the timeout answer 429, a warm-up wait is logged, `SIM_COMPILE_QUEUE=0` restores the old 429, and a cache hit does not wait.
- `python3 -m unittest tests/auth_test.py` (from `web/`): both providers, PKCE, cancel, the save-on-request import, CSRF, the exact-IP proxy, the account database under `SIM_PROJECT_DIR/accounts`, and flag-off parity. Browser: `npx playwright test --config web/tests/auth_e2e/playwright.config.ts` and `npx playwright test --config web/tests/auth_e2e/playwright.github-only.config.ts`. Sign-in off: `web/tests/e2e/auth-off.spec.ts` in the main e2e config.
- `python3 -m unittest tests/compile_timeout_test.py` (from `web/`): a compiler that sleeps past the deadline returns 504 with `reason` `timeout` within the timeout plus the kill grace, the next compile runs because the slot was released, no child process is left behind, and `/api/health` is degraded while the worker is stuck and healthy again once the slot is free.
- `python3 -m unittest tests/staging_test.py` (from `web/`): noindex and the page flag only when `SIM_STAGING=1`, the access-token 401 / cookie / redirect, a WebSocket upgrade without the cookie, `/staging` 404 when the upstream is empty, a rejected upstream URL, `http://esp32lab-staging:8765` accepted and a wrong port, a lookalike host, userinfo, `https`, an IP literal, and a path refused, a patched resolver that fails the name, a refused connection, and a blackholed address that times out, each answered with the 502 page (`reason=upstream_unreachable` or `reason=upstream_timeout`), an upstream 302 returned without a second request, prefix stripping, `X-Forwarded-For` / `Forwarded` / `X-Real-IP` / `X-Forwarded-Host` / `X-Forwarded-Proto` / `X-Client-IP` dropped (including mixed case and duplicates) and replaced with one peer `X-Forwarded-For`, a rotating `X-Forwarded-For` that still returns 429, backslash and double-encoded dot paths answered 404 with no upstream request, HEAD and OPTIONS auth plus method forwarding, a chunked body over 200 KiB answered 413, an unauthenticated `/staging` WebSocket refused before the upstream connection, the body limit, a connect failure and a timeout before the first byte both answered 502, and a WebSocket echo (text, binary, close code).
- `node --test tests/storage.test.js`: the storage prefix is off by default and on in staging, and the app does not touch an unprefixed key in staging mode.
- `node --test` also covers the project store (`tests/projects.test.js`).
- `python3 tests/ui/projects_wiring_ui.py [url]`: copy-on-edit, My Projects persistence and server copy, click-click wiring, hover labels, net highlight, Delete/Backspace, right-click menu, double-click bend, Esc, undo.
- `python3 tests/ui/remote_net_ui.py [url]`: remote example end to end in Chrome (80 ms key taps, virtual TV/Roku/Eco change, Network tab content). Tests read the token from `SIM_TOKEN` or `/tmp/sim_token`.
- `python3 tests/e2e_backend.py http://127.0.0.1:8765`: real firmware for Blink, Button and the Remote, including lwIP HTTP and analogReadMilliVolts.
- `python3 tests/ui/editor_ui.py`: headless Chrome. Covers drag and drop, wiring, undo, diagram.json import, the transistor example, Stage 2 Pot→PWM (calibrated ADC + mV, including the >2.6 V range), the I²C example and the SPI example.
- `setup.sh` installs the Adafruit SSD1306/GFX/BME280/MPU6050/ILI9341/MCP3008 libraries for the I²C and SPI examples.
- Unit tests also cover the SPI parts (`tests/spidev.test.js`) and the ADC calibration inverse.

## Long runs, reconnects and the watchdog
- `SIM_RUN_CAP` (seconds, default `0` = unlimited) caps a run; `SIM_RESUME_GRACE` (default 120 s) is how long QEMU
  keeps running with no browser attached before it is cleaned up.
- Runs are resumable: every server→browser message carries a sequence number `_n` and is kept in a bounded ring
  (48 MB). If the websocket drops (e.g. an ngrok "heartbeat timeout"), the page shows **reconnecting…**, reconnects with
  back-off to `/api/run/<build>?sid=<session>&since=<last _n>`, gets everything it missed, re-sends its input/ADC state,
  and the server re-asks any outstanding lock-step GPIO/ADC request. QEMU is never restarted.
- `server/supervise.sh` (run with `setsid nohup ./supervise.sh >> /tmp/supervise.log 2>&1 < /dev/null &`) restarts
  `server.py` and `ngrok http 8765` if either dies and rewrites `/workspace/esp32-sim-link.html` with the current URL.
  `NGROK_URL=https://<reserved domain>` pins a static domain if the account has one.
- `tests/ui/resume_ui.py [base] [minutes] [ngrok_pid]` is the long-run resilience test.
