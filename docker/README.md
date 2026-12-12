# Multi-arch image

`docker/Dockerfile` builds one image for `linux/amd64` and `linux/arm64`. The build context is the repository root. It does not use a prebuilt `qemu-gpio` tree.

The QEMU stage checks out Espressif `qemu` at `web/server/qemu-patch/BASE_COMMIT`, applies `web/server/qemu-patch/esp32-gpio-bridge.patch`, and installs `qemu-system-xtensa` plus `pc-bios` (including `esp32-v3-rom.bin` and `esp32-v3-rom-app.bin`) to `/home/sim/qemu-gpio`. Pico sketches are compiled with the `rp2040` core and run in the browser, so the image installs that core and does not build a host RP2040 emulator.

CPU flags are fixed in `docker/qemu-build.sh`:

| Arch | Flags | Why |
|---|---|---|
| `amd64` | `-march=x86-64-v2 -mtune=generic`, QEMU `--x86-version=2`, `--disable-avx2`, `--disable-avx512bw` | Xeon E5 v1/v2 (Sandy Bridge / Ivy Bridge) have SSE4.2 and POPCNT. They do not have AVX2 or AVX-512. `-march=native` is not used. |
| `arm64` | `-march=armv8.2-a -mtune=generic` | Oracle Cloud A1 is Ampere Altra (Neoverse N1). This stays off SVE and newer Neoverse features. |

`arduino-cli` 1.5.1 is downloaded for `TARGETARCH` (`Linux_64bit` on amd64, `Linux_ARM64` on arm64) and checked against the v1.5.1 release SHA256. The image then installs `esp32:esp32@3.3.12`, `rp2040:rp2040@6.4.0`, and Debian `python3-psycopg`.

`docker/arm64/Dockerfile` and `docker/amd64/Dockerfile` are unchanged. They still expect a staged context with a prebuilt `qemu-gpio` and are what the current Oracle ARM64 deploy uses.

## Build

From the repository root.

One architecture, and load it into the local Docker engine:

```
docker build -f docker/Dockerfile -t esp32-lab:amd64 .
docker build -f docker/Dockerfile --platform linux/arm64 -t esp32-lab:arm64 .
```

`JOBS` is the QEMU `ninja` parallelism. The default is `nproc`.

```
docker build -f docker/Dockerfile --build-arg JOBS=2 -t esp32-lab:amd64 .
```

Both architectures. `--push` publishes the manifest; without a registry, build each platform on its own machine and `--load` that one image.

```
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -f docker/Dockerfile \
  -t esp32-lab:multiarch \
  --push \
  .
```

A local buildx builder that can load a single platform:

```
docker buildx build \
  --platform linux/amd64 \
  -f docker/Dockerfile \
  -t esp32-lab:amd64 \
  --load \
  .
```

## Run

Same seccomp profile as the ARM VM. It already allows `x86_64` (`arch_prctl`, `modify_ldt`) and keeps arm-only calls on `arm` / `arm64`. Copy `deploy/seccomp-bwrap.json` to the host path below. Do not pass `--privileged` or `--cap-add`.

```
docker run -d --name esp32lab -p 80:8765 -p 8765:8765 --restart unless-stopped \
  --security-opt seccomp=/home/opc/seccomp-bwrap.json \
  --security-opt no-new-privileges \
  -v esp32lab-data:/home/sim/.esp32lab -v esp32lab-cache:/home/sim/.cache/arduino \
  esp32-lab:amd64
```

After it is up:

```
docker exec esp32lab python3 -c 'import psycopg'
docker exec esp32lab arduino-cli version
docker exec esp32lab qemu-system-xtensa --version
docker exec esp32lab sh -c 'ldd "$QEMU_BIN" | grep -F "not found" && exit 1 || exit 0'
curl -fsS http://127.0.0.1:8765/health
```

`/health` is the startup snapshot. `ok` is true only when `qemu_ok`, `compile_ok`, and `sandbox_ok` are true. `sandbox_ok` is bubblewrap plus the in-process filter in `web/server/compileguard.py`, which has its own `x86_64` and `aarch64` syscall numbers and picks from `uname`.
