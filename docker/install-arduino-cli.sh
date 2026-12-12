#!/bin/sh
# Install arduino-cli 1.5.1 for the image architecture. TARGETARCH is Docker's
# automatic build arg (amd64 or arm64). Checksums are from the v1.5.1 release
# asset 1.5.1-checksums.txt.
set -eu

version=1.5.1
case "${TARGETARCH:-}" in
    amd64)
        name=Linux_64bit
        sha=28a8e119c498a25607821c36cb2dc49e8463941b261a0d99091baa7bc692dd2b
        ;;
    arm64)
        name=Linux_ARM64
        sha=1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62
        ;;
    *)
        echo "unsupported TARGETARCH=${TARGETARCH:-unset}; want amd64 or arm64" >&2
        exit 1
        ;;
esac

url="https://downloads.arduino.cc/arduino-cli/arduino-cli_${version}_${name}.tar.gz"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl -fsSL "$url" -o "$tmp"
echo "$sha  $tmp" | sha256sum -c -
tar -xzf "$tmp" -C /usr/local/bin arduino-cli
chmod 755 /usr/local/bin/arduino-cli
arduino-cli version
