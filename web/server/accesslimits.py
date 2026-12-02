"""Two access limits for a public instance.

``SIM_PUBLIC_PROJECTS`` (default off): the unauthenticated shared server copy,
``/api/projects``. Every visitor shares one directory there, so anyone could list,
read, overwrite or delete anyone's copy. Off, those routes answer 404 and the page
does not offer the option. Projects saved to a signed-in account do not use these
routes and are not affected. Turn it on only where every visitor is trusted, such as
a token-gated staging copy or a single-user local install.

``SIM_MAX_RUNS_PER_IP``: how many QEMU runs one client address may hold at once. The
default leaves one of the ``SIM_MAX_RUNS`` slots for somebody else. ``0`` turns the
limit off. The address is the one ``https.client_ip`` reports: the TCP peer, or the
client a proxy listed in ``TRUSTED_PROXY_IPS`` names. If the server is behind a proxy
that is not listed there, every visitor shares the proxy's address and this limit
applies to all of them together. IPv6 clients are counted by /64. A client whose
address is not known is not limited by this; ``SIM_MAX_RUNS`` still applies to everyone.
"""
import ipaddress
import os
from typing import Iterable, Mapping

_ON = frozenset(('1', 'true', 'yes', 'on'))

PUBLIC_PROJECTS_META = b'<meta name="public-projects" content="1">'
OWN_EVICT_AFTER_S = 30.0
PER_CLIENT_MSG = 'This network already has the most simulations it can run at once. Stop one, then press Run again.'


def public_projects_enabled(env: Mapping[str, str] | None = None) -> bool:
    """True only when SIM_PUBLIC_PROJECTS is 1, true, yes, or on."""
    env = os.environ if env is None else env
    return str(env.get('SIM_PUBLIC_PROJECTS', '0')).strip().lower() in _ON


def per_ip_cap(max_runs: int, env: Mapping[str, str] | None = None) -> int:
    """Runs one address may hold. 0 means no per-address limit.

    Unset, it is one fewer than the total, and at least one. A value that is not a
    whole number, or is negative, falls back to that default.
    """
    env = os.environ if env is None else env
    default = max(1, int(max_runs) - 1)
    raw = str(env.get('SIM_MAX_RUNS_PER_IP', '')).strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return value if value >= 0 else default


def own_evict_after(env: Mapping[str, str] | None = None) -> float:
    """Seconds a run must have been detached before its own address may end it for a new one.

    A short wait keeps a run that lost its connection for a moment (a network blip, a
    page reload) from being ended by the same address, or by a neighbour behind the
    same shared address. ``SIM_EVICT_SAME_IP_AFTER``; default 30.
    """
    env = os.environ if env is None else env
    try:
        value = float(str(env.get('SIM_EVICT_SAME_IP_AFTER', '')).strip() or OWN_EVICT_AFTER_S)
    except ValueError:
        return OWN_EVICT_AFTER_S
    return value if value >= 0 else OWN_EVICT_AFTER_S


def bucket(ip: str | None) -> str:
    """The key runs are counted under for one client address. Empty means "do not limit".

    * An address that is not known is not limited: counting every unknown peer as one
      client would make strangers share a limit and end each other's runs.
    * IPv6 is counted by its /64, because one subscriber normally holds a whole /64.
    * An IPv4 address written in IPv6 form counts as that IPv4 address.
    """
    text = str(ip or '').strip()
    if not text or text == 'unknown':
        return ''
    try:
        addr = ipaddress.ip_address(text)
    except ValueError:
        return ''
    if addr.version == 6 and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    if addr.version == 6:
        return str(ipaddress.ip_network((int(addr) >> 64 << 64, 64)))
    return str(addr)


def held_by(sessions: Iterable, key: str) -> list:
    """The live sessions counted under one key, detached ones first, longest-detached first.

    A session is live until it is done.
    """
    mine = [s for s in sessions if not getattr(s, 'done', False) and getattr(s, 'ip', None) == key]
    detached = sorted((s for s in mine if getattr(s, 'ws', None) is None), key=lambda s: getattr(s, 'detached_at', 0.0))
    attached = [s for s in mine if getattr(s, 'ws', None) is not None]
    return detached + attached


def over_cap(sessions: Iterable, key: str, cap: int) -> bool:
    """True when the key already holds as many runs as it may. An empty key is never limited."""
    if cap <= 0 or not key:
        return False
    return len(held_by(sessions, key)) >= cap


def to_evict(sessions: Iterable, key: str, cap: int, now: float, min_age: float) -> list:
    """The key's own abandoned runs to end so that one more fits under the cap.

    Only runs detached for at least ``min_age`` seconds, or already marked ``soft``
    (the page said it was leaving), are offered. An attached run is never offered.
    """
    if cap <= 0 or not key:
        return []
    mine = held_by(sessions, key)
    spare = len(mine) - cap + 1
    if spare <= 0:
        return []
    gone = [s for s in mine if getattr(s, 'ws', None) is None
            and (getattr(s, 'soft', False) or now - getattr(s, 'detached_at', now) >= min_age)]
    return gone[:spare]
