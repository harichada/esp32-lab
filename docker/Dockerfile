# syntax=docker/dockerfile:1
# Self-contained multi-arch image for linux/amd64 and linux/arm64.
# Build context is the repository root. See docker/README.md.
#
# The QEMU stage compiles Espressif qemu at web/server/qemu-patch/BASE_COMMIT,
# applies web/server/qemu-patch/esp32-gpio-bridge.patch, and installs
# qemu-system-xtensa plus pc-bios. Flags are x86-64-v2 on amd64 (no AVX2, no
# AVX-512, no -march=native) and armv8.2-a on arm64.
#
# docker/arm64/Dockerfile and docker/amd64/Dockerfile stay as the staged
# prebuilt-QEMU flows. This file does not replace those contexts.

FROM debian:trixie-slim AS qemu-builder

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential ca-certificates curl git ninja-build pkg-config \
        python3 python3-venv \
        flex bison bzip2 \
        libglib2.0-dev libpixman-1-dev libgcrypt20-dev libslirp-dev zlib1g-dev libfdt-dev \
    && rm -rf /var/lib/apt/lists/*

ARG TARGETARCH
ARG JOBS=
ENV TARGETARCH=${TARGETARCH} JOBS=${JOBS}
WORKDIR /src
COPY web/server/qemu-patch/BASE_COMMIT /tmp/BASE_COMMIT
COPY web/server/qemu-patch/esp32-gpio-bridge.patch /tmp/esp32-gpio-bridge.patch
COPY docker/qemu-build.sh /tmp/qemu-build.sh
RUN chmod +x /tmp/qemu-build.sh && /tmp/qemu-build.sh

FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 python3-fastapi python3-uvicorn python3-websockets python3-httptools python3-uvloop python3-psycopg \
        libglib2.0-0t64 libpixman-1-0 libgcrypt20 libslirp0 zlib1g libatomic1 libfdt1 \
        ca-certificates curl bubblewrap \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 1000 sim

ARG TARGETARCH
COPY docker/install-arduino-cli.sh /tmp/install-arduino-cli.sh
RUN chmod +x /tmp/install-arduino-cli.sh \
    && TARGETARCH="$TARGETARCH" /tmp/install-arduino-cli.sh \
    && rm -f /tmp/install-arduino-cli.sh

USER sim
ENV HOME=/home/sim
RUN arduino-cli config init \
    && arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json \
    && arduino-cli config add board_manager.additional_urls https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json \
    && arduino-cli core update-index \
    && arduino-cli core install esp32:esp32@3.3.12 \
    && arduino-cli core install rp2040:rp2040@6.4.0 \
    && cd /home/sim/.arduino15/packages/esp32/tools \
    && rm -rf esp-rv32 esp32c* esp32h2-libs esp32p4* esp32s* openocd-esp32 *gdb \
    && rm -rf /home/sim/.arduino15/staging

COPY --chown=sim:sim docker/arm64/home/Arduino/ /home/sim/Arduino/
COPY --from=qemu-builder --chown=sim:sim /opt/qemu-gpio /home/sim/qemu-gpio
COPY --chown=sim:sim web/ /app/
RUN rm -f /app/server/.ngrok_url \
    && mkdir -p /home/sim/.cache/arduino /home/sim/builds /home/sim/.esp32lab/projects \
    && chmod +x /home/sim/qemu-gpio/bin/qemu-system-xtensa \
    && test -f /home/sim/qemu-gpio/share/qemu/esp32-v3-rom.bin \
    && test -f /home/sim/qemu-gpio/share/qemu/esp32-v3-rom-app.bin \
    && ldd /home/sim/qemu-gpio/bin/qemu-system-xtensa > /tmp/qemu-ldd.txt \
    && if grep -F 'not found' /tmp/qemu-ldd.txt; then echo 'qemu is missing shared libraries' >&2; exit 1; fi \
    && rm -f /tmp/qemu-ldd.txt \
    && /home/sim/qemu-gpio/bin/qemu-system-xtensa --version \
    && python3 -c 'import psycopg' \
    && arduino-cli version \
    && arduino-cli core list

# SIM_TOKEN is left unset. server.py treats a missing value the same as an empty token.
ENV QEMU_BIN=/home/sim/qemu-gpio/bin/qemu-system-xtensa \
    QEMU_ROM_DIR=/home/sim/qemu-gpio/share/qemu \
    SIM_RUN_CAP=0 \
    SIM_BUILD_DIR=/home/sim/builds \
    SIM_PROJECT_DIR=/home/sim/.esp32lab/projects
WORKDIR /app/server
EXPOSE 8765
CMD ["python3", "server.py", "--host", "0.0.0.0", "--port", "8765"]
