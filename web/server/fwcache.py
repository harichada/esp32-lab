"""Firmware result cache helpers (SIM_FIRMWARE_CACHE). Pure functions, no server state.

Off by default. Unset or off, none of this runs and Run behaves exactly as before.

What it adds on top of the existing build cache (BUILDS/<key>/flash.bin):
  * a key that also covers everything that can change the output: the toolchain and core version, the FQBN,
    the simulator shim sources, and the installed library set (so a toolchain or library change cannot serve
    an old binary);
  * an entry that carries its own size and sha256 (meta.json, written before flash.bin is published), checked
    on every read, so a truncated, edited or half-written entry is rebuilt instead of served;
  * a sparse copy of the firmware image (a 4 MiB flash image is mostly zeros), so a cached image costs a
    fraction of its size on disk;
  * the size cap (SIM_FIRMWARE_CACHE_MAX_MB, default 200), applied by diskkeep's LRU eviction;
  * the list of built-in examples the server builds in the background after start-up.

Nothing here caches a failed build: only a build that produced a flash image is ever published.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
from pathlib import Path

ON = {'1', 'true', 'yes', 'on'}
DEFAULT_CAP_MB = 200
MIN_CAP_MB = 8
META = 'meta.json'
CHUNK = 64 * 1024
PREBUILD_RESERVE = 128 * 1024 * 1024
# A cached image is never larger than this. A flash image is 4 MiB; anything far past that is not ours.
MAX_IMAGE_BYTES = 64 * 1024 * 1024


def enabled(env=None) -> bool:
    """True only for an explicit on value of SIM_FIRMWARE_CACHE. Default off."""
    env = os.environ if env is None else env
    return str(env.get('SIM_FIRMWARE_CACHE', '') or '').strip().lower() in ON


def prebuild_enabled(env=None) -> bool:
    """The background example build runs with the cache, unless SIM_FIRMWARE_PREBUILD is an explicit off."""
    env = os.environ if env is None else env
    if not enabled(env):
        return False
    return str(env.get('SIM_FIRMWARE_PREBUILD', '1') or '1').strip().lower() not in {'0', 'false', 'no', 'off'}


def cap_bytes(env=None) -> int:
    """Size cap for cached firmware images, in bytes. Bad values fall back to the default; tiny ones to the floor."""
    env = os.environ if env is None else env
    raw = env.get('SIM_FIRMWARE_CACHE_MAX_MB')
    try:
        mb = float(raw) if raw not in (None, '') else float(DEFAULT_CAP_MB)
    except (TypeError, ValueError):
        mb = float(DEFAULT_CAP_MB)
    if mb != mb:
        mb = float(DEFAULT_CAP_MB)
    mb = max(float(MIN_CAP_MB), mb)
    return int(mb * 1024 * 1024)


def library_fingerprint(*roots) -> str:
    """Names and versions of the installed Arduino libraries under roots. Cheap: reads library.properties only."""
    rows = []
    for root in roots:
        root = Path(root) if root else None
        if not root or not root.is_dir():
            continue
        try:
            children = sorted(p for p in root.iterdir() if p.is_dir())
        except OSError:
            continue
        for lib in children:
            ver = ''
            try:
                for line in (lib / 'library.properties').read_text(errors='replace').splitlines():
                    if line.startswith('version='):
                        ver = line.split('=', 1)[1].strip()
                        break
            except OSError:
                pass
            rows.append(lib.name + '@' + ver)
    return hashlib.sha256('\n'.join(rows).encode()).hexdigest()[:16]


def identity(*, toolchain: str, core: str, fqbn: str, shim_ver: str, libs: str) -> str:
    """One short id for everything about the build environment that changes the output."""
    blob = json.dumps({'toolchain': toolchain, 'core': core, 'fqbn': fqbn, 'shim': shim_ver, 'libs': libs}, sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()[:16]


def firmware_key(sketch, files, defines, net, netmode, simlibs, ident: str) -> str:
    """The cache key: the sources, the build options and the environment id. 16 hex digits, like the old key."""
    blob = {'sketch': sketch, 'files': files, 'defines': list(defines or []), 'net': bool(net), 'netmode': netmode,
            'simlibs': list(simlibs or []), 'env': ident, 'v': 2}
    return hashlib.sha256(json.dumps(blob, sort_keys=True).encode()).hexdigest()[:16]


def sparse_copy(src: Path, dst: Path) -> int:
    """Copy src to dst leaving holes for all-zero chunks. Returns the logical size."""
    size = 0
    with open(src, 'rb') as r, open(dst, 'wb') as w:
        while True:
            chunk = r.read(CHUNK)
            if not chunk:
                break
            size += len(chunk)
            if chunk.count(0) == len(chunk):
                w.seek(len(chunk), os.SEEK_CUR)
            else:
                w.write(chunk)
        w.truncate(size)
        w.flush()
        os.fsync(w.fileno())
    return size


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def _write_atomic(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(text)
    tmp.replace(path)


def publish(entry: Path, image: Path, log: str, net: str) -> Path:
    """Publish a built image. meta.json (size, sha256) goes first and flash.bin last, by rename, so a reader that
    sees flash.bin always sees the meta that describes it, and a crash can never leave a servable partial."""
    entry = Path(entry)
    image = Path(image)
    entry.mkdir(parents=True, exist_ok=True)
    size = image.stat().st_size
    if size <= 0 or size > MAX_IMAGE_BYTES:
        raise ValueError('firmware image has an unusable size')
    digest = _sha256(image)
    _write_atomic(entry / META, json.dumps({'v': 1, 'size': size, 'sha256': digest}))
    partial = entry / 'flash.bin.partial'
    got = sparse_copy(image, partial)
    if got != size:
        partial.unlink()
        raise OSError('firmware copy changed size')
    _write_atomic(entry / 'log.txt', log)
    _write_atomic(entry / 'net.txt', net or '')
    partial.replace(entry / 'flash.bin')
    return entry / 'flash.bin'


def validate(entry: Path) -> tuple[bool, str]:
    """(True, '') when the entry is complete and intact, else (False, why). Never raises."""
    try:
        entry = Path(entry)
        img = entry / 'flash.bin'
        if not img.is_file():
            return False, 'missing'
        try:
            meta = json.loads((entry / META).read_text())
        except (OSError, ValueError):
            return False, 'no meta'
        if not isinstance(meta, dict) or not isinstance(meta.get('size'), int) or not isinstance(meta.get('sha256'), str):
            return False, 'bad meta'
        if img.stat().st_size != meta['size'] or meta['size'] <= 0:
            return False, 'size mismatch'
        if not (entry / 'log.txt').is_file() or not (entry / 'net.txt').is_file():
            return False, 'incomplete'
        if _sha256(img) != meta['sha256']:
            return False, 'checksum mismatch'
        return True, ''
    except Exception as e:  # a cache problem is a miss, never an error
        return False, 'unreadable: ' + type(e).__name__


def purge(entry: Path) -> bool:
    """Remove a bad entry so the next request rebuilds it. True when it is gone."""
    try:
        shutil.rmtree(entry, ignore_errors=False)
        return True
    except FileNotFoundError:
        return True
    except OSError:
        try:
            (Path(entry) / 'flash.bin').unlink()
        except OSError:
            pass
        return not (Path(entry) / 'flash.bin').exists()


def load_manifest(path: Path) -> list[dict]:
    """The examples to build in the background: [{key, name, sketch, files, defines}], bad rows dropped."""
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    rows = data.get('examples') if isinstance(data, dict) else None
    out = []
    for row in rows or []:
        if not isinstance(row, dict) or not isinstance(row.get('sketch'), str) or not row['sketch'].strip():
            continue
        files = row.get('files') if isinstance(row.get('files'), dict) else {}
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in files.items()):
            continue
        defines = row.get('defines') if isinstance(row.get('defines'), list) else []
        out.append({'key': str(row.get('key') or ''), 'name': str(row.get('name') or ''), 'sketch': row['sketch'],
                    'files': files, 'defines': [d for d in defines if isinstance(d, str)]})
    return out


def prebuild_reserve_bytes(env=None) -> int:
    """Free space the background build leaves untouched above SIM_MIN_FREE_MB (SIM_FIRMWARE_PREBUILD_RESERVE_MB, default 128)."""
    env = os.environ if env is None else env
    try:
        mb = float(env.get('SIM_FIRMWARE_PREBUILD_RESERVE_MB', '') or 128)
    except (TypeError, ValueError):
        mb = 128.0
    if mb != mb or mb < 0:
        mb = 128.0
    return int(mb * 1024 * 1024)


def prebuild_has_room(free_bytes: int, min_free_bytes: int, reserve: int = PREBUILD_RESERVE) -> bool:
    """True when another background build leaves the free-space floor, plus a reserve, untouched."""
    return free_bytes - reserve >= min_free_bytes
