#!/bin/bash
# Build Espressif QEMU (the commit in web/server/qemu-patch/BASE_COMMIT) with the
# GPIO bridge patch, and install qemu-system-xtensa plus pc-bios under $PREFIX.
#
# CPU flags are pinned so the same source can run on Oracle Cloud ARM64 (Ampere
# Altra, Neoverse N1 / armv8.2-a) and on a Dell PowerEdge T620 (Xeon E5 v1/v2,
# Sandy Bridge / Ivy Bridge). Those Xeons have SSE4.2 and POPCNT. They do not
# have AVX2 or AVX-512, so -march=native, x86-64-v3, and x86-64-v4 are refused.
set -euo pipefail

PREFIX="${PREFIX:-/opt/qemu-gpio}"
PATCH="${QEMU_PATCH:-/tmp/esp32-gpio-bridge.patch}"
COMMIT_FILE="${QEMU_BASE_COMMIT_FILE:-/tmp/BASE_COMMIT}"
SRC="${QEMU_SRC:-/src/qemu}"
JOBS="${JOBS:-$(nproc)}"

if [ ! -s "$COMMIT_FILE" ]; then
    echo "missing QEMU base commit file: $COMMIT_FILE" >&2
    exit 1
fi
if [ ! -s "$PATCH" ]; then
    echo "missing QEMU patch: $PATCH" >&2
    exit 1
fi
COMMIT="$(tr -d '[:space:]' < "$COMMIT_FILE")"
case "$COMMIT" in
    *[!0-9a-f]*|'') echo "BASE_COMMIT is not a git sha: $COMMIT" >&2; exit 1 ;;
esac

case "${TARGETARCH:-}" in
    amd64) arch=amd64 ;;
    arm64) arch=arm64 ;;
    '')
        case "$(uname -m)" in
            x86_64) arch=amd64 ;;
            aarch64|arm64) arch=arm64 ;;
            *) echo "unsupported host $(uname -m); set TARGETARCH=amd64 or arm64" >&2; exit 1 ;;
        esac
        ;;
    *) echo "unsupported TARGETARCH=${TARGETARCH}" >&2; exit 1 ;;
esac

# Last -march wins. These are repeated via --extra-cflags so they stay after
# anything a toolchain spec file added. -march=native is never used.
common="-O2 -fno-strict-aliasing"
if [ "$arch" = amd64 ]; then
    # x86-64-v2 is the newest baseline both Xeon E5 v1 and v2 implement.
    PORTABLE="$common -march=x86-64-v2 -mtune=generic"
    X86_VERSION_ARGS=(--x86-version=2)
else
    # Ampere Altra is armv8.2-a. This stays off SVE and newer Neoverse features.
    PORTABLE="$common -march=armv8.2-a -mtune=generic"
    X86_VERSION_ARGS=()
fi
export CFLAGS="$PORTABLE"
export CXXFLAGS="$PORTABLE"

echo "qemu portable flags arch=$arch jobs=$JOBS cflags=$PORTABLE"

rm -rf "$SRC"
mkdir -p "$(dirname "$SRC")"
git -c init.defaultBranch=main init "$SRC"
git -C "$SRC" remote add origin https://github.com/espressif/qemu.git
git -C "$SRC" -c protocol.version=2 fetch --depth 1 origin "$COMMIT"
git -C "$SRC" checkout --detach FETCH_HEAD
got="$(git -C "$SRC" rev-parse HEAD)"
if [ "$got" != "$COMMIT" ]; then
    echo "checked out $got, wanted $COMMIT" >&2
    exit 1
fi
git -C "$SRC" apply --check "$PATCH"
git -C "$SRC" apply "$PATCH"

mkdir -p "$SRC/build"
cd "$SRC/build"
# shellcheck disable=SC2086
../configure \
    --target-list=xtensa-softmmu \
    --prefix="$PREFIX" \
    --enable-gcrypt \
    --enable-slirp \
    --disable-slirp-smbd \
    --enable-fdt=system \
    --disable-werror \
    --disable-docs \
    --disable-sdl \
    --disable-gtk \
    --disable-vnc \
    --disable-curses \
    --disable-capstone \
    --disable-guest-agent \
    --disable-tools \
    --disable-plugins \
    --disable-opengl \
    --disable-curl \
    --disable-gnutls \
    --disable-nettle \
    --disable-libusb \
    --disable-libssh \
    --disable-linux-aio \
    --disable-linux-io-uring \
    --disable-bpf \
    --disable-gio \
    --disable-libudev \
    --disable-seccomp \
    --disable-avx2 \
    --disable-avx512bw \
    --disable-debug-info \
    --enable-strip \
    --extra-cflags="$PORTABLE" \
    --extra-cxxflags="$PORTABLE" \
    "${X86_VERSION_ARGS[@]}"

python3 - "$arch" "$PORTABLE" <<'PY'
import json, re, sys
from pathlib import Path

arch, portable = sys.argv[1], sys.argv[2]
root = Path('.')
errors = []

def scrub(text: str) -> str:
    return re.sub(r'-mno-avx[0-9a-z]*', '', text)

bad = (
    '-march=native', '-mcpu=native', '-mtune=native',
    '-march=x86-64-v3', '-march=x86-64-v4',
    '-mavx2', '-mavx512',
)

def flag_hit(text: str) -> str | None:
    cleaned = scrub(text)
    for flag in bad:
        if re.search(r'(?:^|\s)' + re.escape(flag), cleaned):
            return flag
    return None

cross = (root / 'config-meson.cross').read_text()
hit = flag_hit(cross)
if hit:
    errors.append(f'config-meson.cross contains {hit}')
march = '-march=x86-64-v2' if arch == 'amd64' else '-march=armv8.2-a'
if march not in cross:
    errors.append(f'config-meson.cross is missing {march}')
for token in portable.split():
    if token not in cross:
        errors.append(f'config-meson.cross is missing portable flag {token}')

options = json.loads((root / 'meson-info' / 'intro-buildoptions.json').read_text())
by_name = {row['name']: row.get('value') for row in options}
if by_name.get('avx2') != 'disabled':
    errors.append(f"avx2 option is {by_name.get('avx2')!r}, want disabled")
if by_name.get('avx512bw') != 'disabled':
    errors.append(f"avx512bw option is {by_name.get('avx512bw')!r}, want disabled")
if arch == 'amd64' and str(by_name.get('x86_version')) != '2':
    errors.append(f"x86_version is {by_name.get('x86_version')!r}, want 2")

host_h = (root / 'config-host.h').read_text(errors='replace')
for macro in ('CONFIG_AVX2_OPT', 'CONFIG_AVX512BW_OPT'):
    if re.search(rf'#\s*define\s+{macro}\b', host_h):
        errors.append(f'{macro} is defined; AVX code would be compiled in')

commands = json.loads((root / 'compile_commands.json').read_text())
unsafe = []
for entry in commands:
    line = entry.get('command')
    if line is None and entry.get('arguments'):
        line = ' '.join(entry['arguments'])
    hit = flag_hit(line or '')
    if hit:
        unsafe.append(f"{hit} in {entry.get('file', '?')}")
        if len(unsafe) >= 8:
            break
errors.extend(unsafe)

if errors:
    print('unsafe QEMU CPU configuration:', file=sys.stderr)
    for line in errors:
        print(' ', line, file=sys.stderr)
    sys.exit(1)
print(f'qemu cpu flags ok arch={arch} march={march} avx2=disabled avx512bw=disabled')
PY

ninja -j"$JOBS"

bin="$SRC/build/qemu-system-xtensa"
if [ ! -x "$bin" ]; then
    echo "qemu-system-xtensa was not built at $bin" >&2
    exit 1
fi

# x86-64-v2 never uses ymm (that is AVX) or zmm (that is AVX-512). A hit here
# means some translation unit escaped the flags above and would SIGILL on a
# Xeon E5 v1/v2. Sandy Bridge can run AVX1, but this binary is not allowed to
# need it: v2 is the common baseline with Ivy Bridge, and ymm is still illegal
# for a v2 build.
if [ "$arch" = amd64 ]; then
    python3 - "$bin" <<'PY'
import re, subprocess, sys
path = sys.argv[1]
proc = subprocess.Popen(['objdump', '-d', path], stdout=subprocess.PIPE, text=True)
pat = re.compile(r'\b(ymm|zmm)[0-9]+\b')
hit = None
assert proc.stdout is not None
for line in proc.stdout:
    if pat.search(line):
        hit = line.rstrip()
        proc.kill()
        break
rc = proc.wait()
if hit:
    print(hit, file=sys.stderr)
    print('qemu-system-xtensa contains AVX or AVX-512 registers', file=sys.stderr)
    sys.exit(1)
if rc != 0:
    print(f'objdump exited {rc}', file=sys.stderr)
    sys.exit(1)
PY
    isa="$(readelf -n "$bin" | grep -F 'x86 ISA used:' || true)"
    echo "note: ${isa:-no x86 ISA property}"
    case "$isa" in
        *x86-64-v3*|*x86-64-v4*|*AVX*)
            echo "GNU property note requires a CPU newer than Xeon E5 v1/v2" >&2
            exit 1
            ;;
    esac
fi

ninja -j"$JOBS" install
installed="$PREFIX/bin/qemu-system-xtensa"
if [ ! -x "$installed" ]; then
    echo "install did not produce $installed" >&2
    exit 1
fi
for rom in esp32-v3-rom.bin esp32-v3-rom-app.bin; do
    if [ ! -f "$PREFIX/share/qemu/$rom" ]; then
        echo "missing pc-bios file $PREFIX/share/qemu/$rom" >&2
        exit 1
    fi
done
echo "installed $installed"
"$installed" --version
