#!/usr/bin/env python3
"""TOGETHER Science local bridge.

Reads an Atech board over USB serial (or a recorded NDJSON file, or a labelled synthetic rehearsal),
normalizes every packet into protocol Samples using the capability registry, and
serves them on ws://127.0.0.1:8787 as BridgeMessage JSON. Commands from the app
are BridgeCommand JSON; only allowlisted `indicate` states ever reach the board.

    python bridge/bridge.py --port COM4
    python bridge/bridge.py --simulate
    python bridge/bridge.py --source replay --file fixtures/recorded/<file>.ndjson

See bridge/README.md for every option.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import logging
import math
import re
import random
import statistics
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

BRIDGE_VERSION = "0.1.0"
PROTOCOL_VERSION = "0.1.0"
DEFAULT_WS_PORT = 8787
LOCAL_HOST = "127.0.0.1"
REPO = Path(__file__).resolve().parent.parent
DEFAULT_REGISTRY = REPO / "registry"

OUT_OF_RANGE_MM = 32767
VALID_TOF_STATUS = (5, 9)
MAX_LINE_BYTES = 16384
MAX_COMMAND_BYTES = 4096
RATE_WINDOW_S = 5.0
STALE_AFTER_S = 3.0

LABBASE = "labbase"  # the registry id of firmware/labbase, a composite of other registry modules
LABBASE_RAW = "labbase.raw"
LABBASE_ZONES_KEY = "z"  # firmware/labbase sends the depth picture under this key (see firmware/labbase/README.md)
LABBASE_FIELDS = 15  # numbers in one "s" line; the 15th is the board's last drawing time of its screen (draw_us)
LABBASE_FIELDS_NO_DRAW = 14  # firmware from before the board drew its own screen sends no draw_us
FIRMWARE_LINE_MAX = 4096  # the longest line the firmware reads, it cuts the rest (Atech SDK main.cpp, atechPollAction)
# The longest fx value whose action line, {"action":"fx","value":"..."}, fits that line (BridgeCommand fx).
FX_MAX_CHARS = FIRMWARE_LINE_MAX - len(json.dumps({"action": "fx", "value": ""}, separators=(",", ":")))
FX_ACK_TIMEOUT_S = 0.3  # the Hands-on Lab page waits this long for an ack before sending the next frame

log = logging.getLogger("bridge")


def host_clock() -> float:
    """Host monotonic seconds. perf_counter is monotonic and sub-microsecond on Windows,
    where time.monotonic() only ticks every ~16 ms."""
    return time.perf_counter()


# ------------------------------------------------------------------------------------------
# Registry and key resolution
# ------------------------------------------------------------------------------------------

INSTANCE = "<instance>"


class Registry:
    """ModuleDescriptor JSON files from registry/modules."""

    def __init__(self, modules: dict[str, dict]):
        self.modules = modules

    @classmethod
    def load(cls, root: Path) -> "Registry":
        modules = {}
        for f in sorted((root / "modules").glob("*.json")):
            d = json.loads(f.read_text(encoding="utf-8"))
            modules[d["id"]] = d
        if not modules:
            raise FileNotFoundError(f"no module descriptors in {root / 'modules'}")
        return cls(modules)

    def channel(self, module_id: str, channel_id: str) -> Optional[dict]:
        for c in self.modules.get(module_id, {}).get("channels", []):
            if c["id"] == channel_id:
                return c
        return None


    def find_channel(self, channel_id: str) -> Optional[dict]:
        for mod in self.modules.values():
            for c in mod.get("channels", []):
                if c["id"] == channel_id:
                    return c
        return None


@dataclass
class Resolved:
    module_id: str
    instance: str
    channel_id: str


class KeyResolver:
    """Maps a firmware event key to (module, instance, channel).

    Instances come from the boot report or the command line. Keys from instances
    nobody declared are inferred from the registry templates (`<instance>_min_distance`),
    using the packet's `source` to settle bare-instance keys such as a button's.
    """

    def __init__(self, registry: Registry):
        self.registry = registry
        self.instances: dict[str, str] = {}  # instance -> module id
        self.ports: dict[str, list[int]] = {}  # instance -> ports, for modules placed by a composite
        self._exact: dict[str, Resolved] = {}

    def declare(self, instance: str, module_id: str) -> bool:
        if module_id not in self.registry.modules or self.instances.get(instance) == module_id:
            return False
        self.instances[instance] = module_id
        mod = self.registry.modules[module_id]
        for channel_id, template in mod.get("eventKeys", {}).items():
            self._exact[template.replace(INSTANCE, instance)] = Resolved(module_id, instance, channel_id)
        for part in mod.get("composes", []):  # a composite firmware places these modules
            self.declare(part["instance"], part["moduleId"])
            self.ports[part["instance"]] = list(part["ports"])
        return True

    def has_module(self, module_id: str) -> bool:
        return module_id in self.instances.values()

    def add_alias(self, key: str, module_id: str, instance: str, channel_id: str) -> None:
        """Map one extra firmware key to a channel (used by the simulator for keys the stock firmware lacks)."""
        self._exact[key] = Resolved(module_id, instance, channel_id)

    def resolve(self, key: str, source: Optional[str] = None) -> Optional[Resolved]:
        hit = self._exact.get(key)
        if hit and (source is None or source == hit.module_id):
            return hit
        best: Optional[tuple[int, str, str]] = None
        for module_id, mod in self.registry.modules.items():
            if source is not None and source != module_id:
                continue
            for channel_id, template in mod.get("eventKeys", {}).items():
                if not template.startswith(INSTANCE):
                    continue
                suffix = template[len(INSTANCE):]
                if suffix == "":
                    if source != module_id:
                        continue  # a bare key only resolves with its module named
                    instance = key
                elif key.endswith(suffix) and len(key) > len(suffix):
                    instance = key[: -len(suffix)]
                else:
                    continue
                if best is None or len(suffix) > best[0]:
                    best = (len(suffix), module_id, instance)
        if best is None:
            return hit
        _, module_id, instance = best
        self.declare(instance, module_id)
        return self._exact.get(key)


# ------------------------------------------------------------------------------------------
# NDJSON framing
# ------------------------------------------------------------------------------------------


class LineSplitter:
    """Splits a byte stream into complete lines; keeps the partial tail for the next chunk.
    A line longer than MAX_LINE_BYTES is dropped whole (counted in `overflows`)."""

    def __init__(self, max_bytes: int = MAX_LINE_BYTES):
        self.max_bytes = max_bytes
        self._buf = bytearray()
        self._discarding = False
        self.overflows = 0

    def feed(self, data: bytes) -> list[str]:
        lines: list[str] = []
        start = 0
        while True:
            nl = data.find(b"\n", start)
            if nl < 0:
                break
            if self._discarding:
                self._discarding = False
            else:
                self._buf += data[start:nl]
                lines.append(self._buf.decode("utf-8", errors="replace").rstrip("\r"))
            self._buf.clear()
            start = nl + 1
        if not self._discarding:
            self._buf += data[start:]
            if len(self._buf) > self.max_bytes:
                self._buf.clear()
                self._discarding = True
                self.overflows += 1
        return lines


def parse_packet(line: str) -> Optional[dict]:
    """One wire line -> packet dict, or None for anything that is not an Atech JSON packet."""
    line = line.strip()
    if not line.startswith("{"):
        return None
    try:
        packet = json.loads(line)
    except ValueError:
        return None
    if not isinstance(packet, dict) or packet.get("type") not in ("event", "boot", "ack"):
        return None
    if not isinstance(packet.get("payload"), dict):
        return None
    return packet


# ------------------------------------------------------------------------------------------
# Rates and normalization
# ------------------------------------------------------------------------------------------


class RateMeter:
    """Events per second over the last RATE_WINDOW_S seconds of host receive time."""

    def __init__(self, window_s: float = RATE_WINDOW_S):
        self.window_s = window_s
        self._t: dict[str, deque[float]] = {}

    def add(self, channel: str, t: float) -> None:
        q = self._t.setdefault(channel, deque())
        q.append(t)
        while q and t - q[0] > self.window_s:
            q.popleft()

    def rates(self, now: float) -> dict[str, float]:
        out = {}
        for ch, q in self._t.items():
            while q and now - q[0] > self.window_s:
                q.popleft()
            if len(q) >= 2 and q[-1] > q[0]:
                out[ch] = round((len(q) - 1) / (q[-1] - q[0]), 2)
            else:
                out[ch] = 0.0
        return out


@dataclass
class Arrival:
    """One packet as received: host monotonic time, host wall time (ms), source sequence."""
    packet: dict
    t_host: float
    wall_ms: float
    src_seq: Optional[int] = None
    gap_before: bool = False


class Normalizer:
    def __init__(self, registry: Registry, resolver: KeyResolver, station_id: str, source_kind: str):
        self.registry = registry
        self.resolver = resolver
        self.station_id = station_id
        self.source_kind = source_kind
        self.counters: dict[str, int] = {}
        self.last_frame: dict[str, int] = {}
        self.last_device_ms: dict[str, int] = {}
        self.unknown_keys: set[str] = set()
        self.labbase = LabbaseDecoder()

    def normalize(self, a: Arrival) -> list[dict]:
        p = a.packet.get("payload", {})
        if a.packet.get("type") != "event" or not isinstance(p.get("key"), str):
            return []
        if self.resolver.has_module(LABBASE) and p.get("event_type", "sensor") == "sensor":
            if p["key"] == LABBASE_ZONES_KEY:
                return self._labbase_zones(a, p)
            hit = self.resolver.resolve(p["key"], p.get("source"))
            if hit is not None and hit.channel_id == LABBASE_RAW:
                return self._labbase_sensor(a, p)
        hit = self.resolver.resolve(p["key"], p.get("source"))
        if hit is None:
            self.unknown_keys.add(p["key"])
            return []
        cap = self.registry.channel(hit.module_id, hit.channel_id)
        if cap is None:
            return []
        quality: list[str] = []
        value = p.get("value")
        if cap["shape"] == "grid":
            value, quality = self._grid(p, cap)
        elif cap["id"] == "tof.min_distance" or cap["quantity"]["unit"] == "mm":
            if isinstance(value, (int, float)) and value >= OUT_OF_RANGE_MM:
                quality.append("out-of-range")
        if value is None or (isinstance(value, dict) and cap["shape"] != "grid"):
            return []

        ch = cap["id"]
        frame = p.get("frame")
        if isinstance(frame, int):
            seq = frame
            prev = self.last_frame.get(ch)
            if prev is not None:
                if frame == prev:
                    quality.append("duplicate")
                elif frame > prev + 1:
                    quality.append("gap-before")
                elif frame < prev:
                    quality.append("gap-before")  # the board restarted its frame counter
            self.last_frame[ch] = frame
        else:
            seq = self.counters.get(ch, 0)
            self.counters[ch] = seq + 1
        if a.gap_before and "gap-before" not in quality:
            quality.append("gap-before")

        t_ms = p.get("t_ms")
        if isinstance(t_ms, (int, float)):
            t, domain = t_ms / 1000.0, "device-monotonic"
            prev_ms = self.last_device_ms.get(ch)
            if prev_ms is not None and t_ms < prev_ms:
                quality.append("clock-regression")
            self.last_device_ms[ch] = int(t_ms)
        else:
            t, domain = a.t_host, "host-monotonic"
        if self.source_kind == "synthetic-fixture":
            domain = "fixture"
        if cap.get("calibrationRequired"):
            quality.append("uncalibrated")

        sample = {
            "stationId": self.station_id,
            "channelId": ch,
            "seq": seq,
            "t": round(t, 6),
            "clockDomain": domain,
            "hostReceivedAt": round(a.wall_ms, 1),
            "value": value,
            "unit": cap["quantity"]["unit"],
            "source": self.source_kind,
            "quality": quality or ["ok"],
            "raw": p,
        }
        return [sample]

    def _labbase_sensor(self, a: Arrival, p: dict) -> list[dict]:
        return [self._labbase_sample(a, p, o) for o in self.labbase.decode_sensor(p.get("value"), OUT_OF_RANGE_MM)]

    def _labbase_zones(self, a: Arrival, p: dict) -> list[dict]:
        rows, cols = self.registry.find_channel("tof.zones")["gridShape"]
        o = self.labbase.decode_zones(p.get("value"), rows, cols, OUT_OF_RANGE_MM)
        return [self._labbase_sample(a, p, o)] if o else []

    def _labbase_sample(self, a: Arrival, p: dict, o: LabbaseOut) -> dict:
        cap = self.registry.find_channel(o.channel)
        seq = self.counters.get(o.channel, 0)
        self.counters[o.channel] = seq + 1
        quality = list(o.quality)
        if a.gap_before and "gap-before" not in quality:
            quality = [q for q in quality if q != "ok"] + ["gap-before"]
        if o.t is None:
            t, domain = a.t_host, "host-monotonic"
        else:
            t, domain = o.t, "device-monotonic"
        if self.source_kind == "synthetic-fixture":
            domain = "fixture"
        return {
            "stationId": self.station_id,
            "channelId": o.channel,
            "seq": seq,
            "t": round(t, 6),
            "clockDomain": domain,
            "hostReceivedAt": round(a.wall_ms, 1),
            "value": o.value,
            "unit": cap["quantity"]["unit"],
            "source": self.source_kind,
            "quality": quality,
            "raw": p,
        }

    @staticmethod
    def _grid(p: dict, cap: dict) -> tuple[Optional[dict], list[str]]:
        vals = p.get("value")
        if not isinstance(vals, list) or not vals:
            return None, []
        rows = p.get("rows")
        cols = p.get("cols")
        if not (isinstance(rows, int) and isinstance(cols, int) and rows * cols == len(vals)):
            side = int(round(len(vals) ** 0.5))
            if side * side != len(vals):
                return None, []
            rows = cols = side
        status = p.get("status")
        has_status = isinstance(status, list) and len(status) == len(vals)
        out: list[Optional[float]] = []
        for i, v in enumerate(vals):
            ok = isinstance(v, (int, float)) and 0 < v < OUT_OF_RANGE_MM
            if has_status and status[i] not in VALID_TOF_STATUS:
                ok = False
            out.append(v if ok else None)
        quality = [] if any(v is not None for v in out) else ["out-of-range"]
        return {"rows": rows, "cols": cols, "values": out}, quality


# ------------------------------------------------------------------------------------------
# firmware/labbase: the "s" and "z" lines and the fx output grammar
# ------------------------------------------------------------------------------------------
# The browser has the same functions in packages/runtime/src/labbase.ts; both are tested against
# fixtures/labbase/*.json, so they cannot drift apart.

MILLIS_WRAP = 2 ** 32  # the board's millis() is an unsigned 32-bit counter
PRESS_WRAP = 2 ** 16  # the firmware's press counters are uint16_t
# imu.shake in registry/modules/icm40608.json: "value 1 when total acceleration departs more than
# 0.8 g from 1 g, at most every 300 ms".
SHAKE_DEPARTURE_G = 0.8
SHAKE_MIN_GAP_MS = 300


def _is_number(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


@dataclass
class LabbaseOut:
    """One decoded value: a channel, its value, quality flags, and its time (seconds, None = host)."""
    channel: str
    value: Any
    quality: list[str]
    t: Optional[float]


class LabbaseDecoder:
    """Turns the labbase "s" and "z" lines into channel values. Pure: no clock, no I/O.

    The board clock (the last number of an "s" line) times every value. Events (knob, button, shake)
    are emitted on a change, plus the first line of a connection so the state is known."""

    def __init__(self) -> None:
        self.last_ms: Optional[int] = None
        self.offset = 0
        self.prev: Optional[list[float]] = None
        self.last_shake_ms: Optional[int] = None
        self.t: Optional[float] = None

    def decode_sensor(self, v: Any, no_reading_mm: int) -> list[LabbaseOut]:
        """One "s" line -> values. `no_reading_mm` is the registry's out-of-range sentinel."""
        if (not isinstance(v, list) or len(v) not in (LABBASE_FIELDS, LABBASE_FIELDS_NO_DRAW)
                or not all(_is_number(x) for x in v)):
            return []
        ms = int(v[13])
        quality: list[str] = []
        if self.last_ms is not None:
            if ms == self.last_ms:
                return []  # the same line twice
            if ms < self.last_ms:
                if self.last_ms - ms > MILLIS_WRAP // 2:
                    self.offset += MILLIS_WRAP  # the 32-bit clock wrapped
                else:  # the board restarted: its counters start again
                    quality = ["clock-regression"]
                    self.prev, self.last_shake_ms = None, None
        self.last_ms = ms
        t = (ms + self.offset) / 1000.0
        self.t = t
        dist, ax, ay, az, gx, gy, gz, knob, mask = v[:9]
        out = [LabbaseOut(LABBASE_RAW, list(v), quality or ["ok"], t)]

        def put(channel: str, value: Any, flags: Optional[list[str]] = None) -> None:
            out.append(LabbaseOut(channel, value, list(flags or quality or ["ok"]), t))

        if dist <= 0 or dist >= no_reading_mm:
            put("tof.min_distance", no_reading_mm, ["out-of-range", "invalid"] + quality)
        else:
            put("tof.min_distance", dist)
        put("imu.accel", [ax, ay, az])
        put("imu.gyro", [gx, gy, gz])
        mag = math.sqrt(ax * ax + ay * ay + az * az)
        if mag > 0:  # gravity direction is undefined in free fall
            # Same definitions as the SDK driver (getPitch, getRoll, getTiltAngle).
            put("imu.pitch", math.degrees(math.atan2(ax, math.hypot(ay, az))))
            put("imu.roll", math.degrees(math.atan2(ay, az)))
            put("imu.tilt", math.degrees(math.acos(max(-1.0, min(1.0, az / mag)))))
        if abs(mag - 1.0) > SHAKE_DEPARTURE_G and (
                self.last_shake_ms is None or ms - self.last_shake_ms >= SHAKE_MIN_GAP_MS):
            self.last_shake_ms = ms
            put("imu.shake", 1)

        prev = self.prev
        if prev is None or prev[7] != knob:
            put("knob.position", knob)
        # down_mask bit 0 = button 1, bit 1 = button 2; presses1 and presses2 count every press.
        for channel, bit, count in (("button.pressed", 1, 9), ("button2.pressed", 2, 10)):
            down = 1 if int(mask) & bit else 0
            if prev is None:
                put(channel, down)
            elif (1 if int(prev[8]) & bit else 0) != down:
                put(channel, down)
            elif (v[count] - prev[count]) % PRESS_WRAP:  # a tap shorter than one line: the counter saw it
                put(channel, 1 - down)
                put(channel, down)
        if prev is not None and (v[11] - prev[11]) % PRESS_WRAP:
            put("knob.pressed", 1)
        self.prev = list(v)
        return out

    def decode_zones(self, v: Any, rows: int, cols: int, no_reading_mm: int) -> Optional[LabbaseOut]:
        """One "z" line -> the depth grid; zones with no reading are null. Timed by the last "s" line."""
        if not isinstance(v, list) or len(v) != rows * cols or not all(_is_number(x) for x in v):
            return None
        zones = [x if 0 < x < no_reading_mm else None for x in v]
        grid = {"rows": rows, "cols": cols, "values": zones}
        return LabbaseOut("tof.zones", grid, ["ok"] if any(z is not None for z in zones) else ["out-of-range"], self.t)


_HEX6 = r"[0-9A-Fa-f]{6}"
_TEXT = r"[ !#-:<-\[\]-{}~]"  # printable ASCII except ; | " \ (the wire's separators and escapes)
_PERCENT = r"(100|[1-9]?[0-9])"  # a whole number 0..100, no leading zero (a sound's level and size)
# The speaker's sound effects in the firmware's order (project.yaml lab_sfx_names; @together/protocol BOARD_SOUNDS):
# "once" plays one sound each time it is sent, "level" sounds at the level last sent until l=0.
BOARD_SOUNDS = {
    "drip": "once", "splash": "once", "pop": "once", "clink": "once", "thud": "once", "whoosh": "once",
    "pour": "level", "bubble": "level", "fizz": "level", "hiss": "level", "crackle": "level", "flame": "level",
    "scrape": "level",
}
_FX_TOKEN = {  # token letter -> (argument pattern, what it is), from the firmware's fx handler
    "z": (r"[01]", "z0 or z1"),
    "p": (_HEX6 * 9, "p and 54 hex digits"),
    "m": (r"-?[0-9]{1,3}", "m and a speed -255..255"),
    "t": (r"[0-9]+(\.[0-9]+)?(,[0-9]{1,9})?", "t<hz>,<ms>"),
    "v": (r"(0(\.[0-9]+)?|1(\.0+)?)", "v and a volume 0..1"),
    "r": (_HEX6, "r and 6 hex digits"),
    "b": (r"[12]" + _HEX6, "b1 or b2 and 6 hex digits"),
    "d": (_HEX6 + r"[0-9]{2}\|" + _TEXT + r"{0,20}\|" + _TEXT + r"{0,10}\|" + _TEXT + r"{0,20}",
          "d, 6 hex digits, 2 digit level, then |title(20)|big(10)|note(20)"),
    "s": ("(" + "|".join(BOARD_SOUNDS) + ")(,l=" + _PERCENT + ")?(,s=" + _PERCENT + ")?",
          "s and a sound (" + " ".join(BOARD_SOUNDS) + "), then ,l=0..100 and ,s=0..100 if given"),
}


def _sound_once(tok: str) -> bool:
    """A sound token that plays once (drip, thud...): kept like an event when frames merge."""
    return tok[:1] == "s" and BOARD_SOUNDS.get(tok[1:].split(",")[0]) == "once"

# The board screen's picture (g) and events (e), as boardscreen.js encode / encodeEvent write them and
# the firmware's lab_take reads them: values are a number with up to 3 decimals, a word a-z or a colour
# (6 hex digits), at most LAB_VLEN = 12 characters; keys of 1-2 letters, at most LAB_KV = 24 of them; up
# to two text lines of a kind letter and LAB_TEXT = 26 characters (project.yaml).
_SCREEN_VLEN = 12
_SCREEN_KV = 24
_SCREEN_LINE = r"[mcsu]" + _TEXT + r"{0,26}"
_SCREEN_KEY_VALUE = r"[a-z]{1,2}=(-?[0-9]+(\.[0-9]{1,3})?|[0-9a-z]+)"
_SCREEN_SPEC = {
    "g": (r"[A-Z]", "g0, or g, a kind letter A-Z, ,key=value (up to 24) and up to two |<m|c|s|u><text(26)>"),
    "e": (r"[a-z]+", "e, a name a-z and ,key=value (up to 24)"),
}


def _screen_error(tok: str) -> Optional[str]:
    """Why a g or e token is not one the board reads, or None."""
    if tok == "g0":
        return None
    head, *lines = tok[1:].split("|")
    name, *kvs = head.split(",")
    name_pattern, spec = _SCREEN_SPEC[tok[0]]
    if (re.fullmatch(name_pattern, name) is None or len(lines) > (2 if tok[0] == "g" else 0)
            or len(kvs) > _SCREEN_KV
            or not all(re.fullmatch(_SCREEN_LINE, ln) for ln in lines)
            or not all(re.fullmatch(_SCREEN_KEY_VALUE, kv) for kv in kvs)):
        return f"fx token {tok[:12]!r} must be {spec}"
    long = next((kv for kv in kvs if len(kv) - kv.index("=") - 1 > _SCREEN_VLEN), None)
    return f"fx token {tok[:12]!r}: {long!r} is longer than the board keeps ({_SCREEN_VLEN})" if long else None


def fx_error(value: Any) -> Optional[str]:
    """Why this fx string is not allowed, or None. The grammar is the firmware's fx handler
    (firmware/labbase/project.yaml); tokens are ';'-separated, every one must be valid."""
    if not isinstance(value, str) or not value:
        return "fx needs a non-empty string"
    if len(value) > FX_MAX_CHARS:
        return f"fx is longer than {FX_MAX_CHARS} characters"
    for tok in value.split(";"):
        if tok[:1] in ("g", "e"):
            err = _screen_error(tok)
            if err:
                return err
            continue
        spec = _FX_TOKEN.get(tok[:1])
        if spec is None:
            return f"fx token {tok[:12]!r} is not one of z p m t v r b d g e s"
        if re.fullmatch(spec[0], tok[1:]) is None:
            return f"fx token {tok[:12]!r} must be {spec[1]}"
        if tok[0] == "m" and abs(int(tok[1:])) > 255:
            return f"fx token {tok!r}: motor speed must be -255..255"
    return None


def fx_merge(pending: Optional[str], new: str) -> str:
    """Two frames that both wait for the board become one: the newest token of each kind wins
    (kind = the letter, plus the button number or the sound's name), so a token meant for something
    else is not lost. Events (e) and sounds that play once are one-shot: every one is kept, in order;
    if the merged frame would not fit one line, the oldest go first (as the Hands-on Lab page's queue)."""
    def kind(tok: str) -> str:
        return tok[:2] if tok[0] == "b" else tok.split(",")[0] if tok[0] == "s" else tok[0]
    merged: dict[str, str] = {}
    events: list[str] = []
    for tok in ((pending or "").split(";") if pending else []) + new.split(";"):
        if tok[0] == "e" or _sound_once(tok):
            events.append(tok)
            continue
        merged.pop(kind(tok), None)
        merged[kind(tok)] = tok
    state = list(merged.values())
    size = len(";".join(state + events))
    while events and size > FX_MAX_CHARS:
        size -= len(events.pop(0)) + 1
    return ";".join(state + events)


# ------------------------------------------------------------------------------------------
# Station profile
# ------------------------------------------------------------------------------------------


@dataclass
class StationInfo:
    station_id: str
    label: str
    board_id: str
    firmware_name: str
    firmware_version: str
    ports: dict[str, list[int]] = field(default_factory=dict)  # instance -> ports
    observed: set[str] = field(default_factory=set)  # channel ids seen
    boot: Optional[dict] = None


def build_profile(info: StationInfo, registry: Registry, resolver: KeyResolver,
                  rates: dict[str, float], counts: dict[str, int]) -> Optional[dict]:
    if not resolver.instances:
        return None
    modules = [{"moduleId": m, "instance": inst, "ports": info.ports.get(inst) or resolver.ports.get(inst, [])}
               for inst, m in sorted(resolver.instances.items())]
    channels = []
    for inst, m in sorted(resolver.instances.items()):
        for cap in registry.modules[m]["channels"]:
            if cap["id"] not in info.observed:
                continue
            c = json.loads(json.dumps(cap))
            if counts.get(cap["id"], 0) >= 20 and rates.get(cap["id"]):
                c["rateHz"] = rates[cap["id"]]
                c["evidence"] = "measured-on-configuration"
            channels.append(c)
    identity = {
        "boardId": info.board_id,
        "firmware": [info.firmware_name, info.firmware_version],
        "modules": modules,
        "channels": sorted(c["id"] for c in channels),
    }
    config_hash = hashlib.sha256(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return {
        "stationId": info.station_id,
        "label": info.label,
        "boardId": info.board_id,
        "firmware": {"name": info.firmware_name, "version": info.firmware_version},
        "transport": "bridge-ws",
        "modules": modules,
        "channels": channels,
        "calibrations": [],
        "configurationHash": "sha256:" + config_hash,
    }


# ------------------------------------------------------------------------------------------
# Sources (each runs in its own thread and calls back into the asyncio loop)
# ------------------------------------------------------------------------------------------

OnArrival = Callable[[Arrival], None]
OnState = Callable[[str, str], None]


class Source:
    kind = "physical-live"
    can_act = False

    def __init__(self, on_arrival: OnArrival, on_state: OnState):
        self.on_arrival = on_arrival
        self.on_state = on_state
        self.stop_event = threading.Event()
        self.stats: dict[str, Any] = {"lines": 0, "packets": 0, "ignored_lines": 0}
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self.run, name=type(self).__name__, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self.stop_event.set()

    def run(self) -> None:  # pragma: no cover - overridden
        raise NotImplementedError

    def send_action(self, key: str, value: Any, timeout: float = 2.0) -> dict:
        raise RuntimeError("this source cannot send actions to the board")


class SerialSource(Source):
    """USB serial: newline-delimited JSON at 115200 baud. Reconnects when the port drops."""

    can_act = True

    def __init__(self, port: Optional[str], baud: int, on_arrival: OnArrival, on_state: OnState,
                 retry_s: float = 2.0):
        super().__init__(on_arrival, on_state)
        self.port = port
        self.baud = baud
        self.retry_s = retry_s
        self._ser = None
        self._write_lock = threading.Lock()
        self._acks: dict[str, tuple[threading.Event, list]] = {}
        self.stats.update({"reconnects": 0, "overflows": 0})
        from atech.runtime import encode_action  # the SDK's own action envelope
        from atech.runtime.models import Action
        self._encode = lambda key, value: encode_action(Action(key=key, value=value))

    def _pick_port(self) -> Optional[str]:
        if self.port:
            return self.port
        from atech.runtime import discover_ports
        found = discover_ports()
        return found[0].device if found else None

    def _open(self, port: str):
        import serial  # pyserial
        if port.startswith(("loop://", "socket://", "rfc2217://")):
            return serial.serial_for_url(port, baudrate=self.baud, timeout=0.05, write_timeout=1)
        return serial.Serial(port, self.baud, timeout=0.05, write_timeout=1)

    def run(self) -> None:
        import serial
        first = True
        while not self.stop_event.is_set():
            port = self._pick_port()
            if not port:
                self.on_state("disconnected", "no Atech board found on USB")
                self.stop_event.wait(self.retry_s)
                continue
            try:
                ser = self._open(port)
            except (serial.SerialException, OSError) as exc:
                text = str(exc)
                held = "denied" in text.lower() or "busy" in text.lower() or "in use" in text.lower()
                detail = f"{port} is held by another program" if held else f"cannot open {port}: {text}"
                self.on_state("disconnected" if first else "recovering", detail)
                self.stop_event.wait(self.retry_s)
                continue
            if not first:
                self.stats["reconnects"] += 1
            first = False
            self._ser = ser
            self.on_state("connected-unverified", f"{port} open, waiting for data")
            splitter = LineSplitter()
            gap = self.stats["reconnects"] > 0
            try:
                while not self.stop_event.is_set():
                    data = ser.read(ser.in_waiting or 1)
                    if not data:
                        continue
                    t_host, wall = host_clock(), time.time() * 1000.0
                    for line in splitter.feed(data):
                        self.stats["lines"] += 1
                        packet = parse_packet(line)
                        if packet is None:
                            self.stats["ignored_lines"] += 1
                            continue
                        if packet["type"] == "ack":
                            self._deliver_ack(packet["payload"])
                            continue
                        self.stats["packets"] += 1
                        self.on_arrival(Arrival(packet, t_host, wall, None, gap))
                        gap = False
                    self.stats["overflows"] = splitter.overflows
            except (serial.SerialException, OSError) as exc:
                self.on_state("interrupted", f"{port} lost: {exc}")
            finally:
                self._ser = None
                try:
                    ser.close()
                except Exception:
                    pass
            self.stop_event.wait(self.retry_s)

    def _deliver_ack(self, payload: dict) -> None:
        box = self._acks.get(str(payload.get("action")))
        if box:
            box[1].append(payload)
            box[0].set()

    def send_action(self, key: str, value: Any, timeout: float = 2.0) -> dict:
        ser = self._ser
        if ser is None:
            raise RuntimeError("the board is not connected")
        ev, got = threading.Event(), []
        self._acks[key] = (ev, got)
        try:
            with self._write_lock:
                ser.write(self._encode(key, value))
            if not ev.wait(timeout):
                raise RuntimeError(f"no acknowledgement for {key} within {timeout:g} s")
            return got[0]
        finally:
            self._acks.pop(key, None)


class HttpFeedSource(Source):
    """The local feed at /events?after=N, which answers {"state", "events": [[seq, packet], ...]}.

    The first answer is history and is skipped. Packets carry no device time, so each one is
    stamped with the host time of the poll that returned it: timestamp resolution is the poll
    interval. A jump in the feed's sequence numbers (history overflowed between polls, or the
    feed restarted) marks the next sample gap-before.
    """

    def __init__(self, url: str, poll_s: float, on_arrival: OnArrival, on_state: OnState):
        super().__init__(on_arrival, on_state)
        self.url = url
        self.poll_s = poll_s
        self.cursor: Optional[int] = None
        self.stats.update({"polls": 0, "empty_polls": 0, "poll_errors": 0, "seq_gaps": 0,
                           "lost_events": 0, "skipped_history": 0, "poll_ms": []})

    def _get(self) -> dict:
        q = urllib.parse.urlencode({"after": self.cursor or 0})
        sep = "&" if "?" in self.url else "?"
        with urllib.request.urlopen(f"{self.url}{sep}{q}", timeout=2) as r:
            return json.loads(r.read())

    def handle_answer(self, data: dict, t_host: float, wall: float) -> None:
        """Process one feed answer (separate from run() so it can be tested without HTTP)."""
        events = [e for e in data.get("events", []) if isinstance(e, list) and len(e) == 2]
        state = str(data.get("state", ""))
        if self.cursor is None:
            self.cursor = max((int(e[0]) for e in events), default=0)
            self.stats["skipped_history"] = len(events)
            self.on_state("connected-unverified", f"feed: {state}")
            return
        if not events:
            self.stats["empty_polls"] += 1
            if "unavailable" in state.lower():
                self.on_state("interrupted", f"feed: {state}")
            return
        seqs = [int(e[0]) for e in events]
        if max(seqs) <= self.cursor:  # the feed restarted and replayed its history
            self.cursor = max(seqs)
            self.stats["seq_gaps"] += 1
            self.on_state("recovering", "feed restarted; history skipped")
            return
        gap = False
        for seq, packet in sorted(events, key=lambda e: int(e[0])):
            seq = int(seq)
            if seq <= self.cursor:
                continue
            if seq > self.cursor + 1:
                self.stats["seq_gaps"] += 1
                self.stats["lost_events"] += seq - self.cursor - 1
                gap = True
            self.cursor = seq
            self.stats["lines"] += 1
            if not isinstance(packet, dict) or packet.get("type") not in ("event", "boot"):
                self.stats["ignored_lines"] += 1
                continue
            self.stats["packets"] += 1
            self.on_arrival(Arrival(packet, t_host, wall, seq, gap))
            gap = False

    def run(self) -> None:
        down = False
        while not self.stop_event.is_set():
            t0 = host_clock()
            try:
                data = self._get()
            except (urllib.error.URLError, OSError, ValueError) as exc:
                self.stats["poll_errors"] += 1
                if not down:
                    self.on_state("interrupted" if self.cursor is not None else "disconnected",
                                  f"feed unreachable: {exc}")
                    down = True
                self.stop_event.wait(1.0)
                continue
            t_host, wall = host_clock(), time.time() * 1000.0
            if down:
                down = False
                self.on_state("recovering", "feed reachable again")
            self.stats["polls"] += 1
            pm = self.stats["poll_ms"]
            if len(pm) < 100000:
                pm.append((t_host - t0) * 1000.0)
            self.handle_answer(data, t_host, wall)
            self.stop_event.wait(max(0.0, self.poll_s - (host_clock() - t0)))


class ReplaySource(Source):
    """Replays a recorded NDJSON file ({"host_t", "seq", "packet"} per line) at recorded pace."""

    kind = "physical-recorded"

    def __init__(self, path: Path, loop_forever: bool, on_arrival: OnArrival, on_state: OnState):
        super().__init__(on_arrival, on_state)
        self.path = path
        self.loop_forever = loop_forever

    def run(self) -> None:
        rows = []
        for line in self.path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rows.append(json.loads(line))
        self.on_state("connected-unverified", f"replaying {self.path.name}")
        while not self.stop_event.is_set():
            start = host_clock()
            t_first = rows[0].get("host_t", 0.0) if rows else 0.0
            for row in rows:
                delay = (row.get("host_t", 0.0) - t_first) - (host_clock() - start)
                if delay > 0 and self.stop_event.wait(delay):
                    return
                packet = row.get("packet")
                if isinstance(packet, dict):
                    self.stats["packets"] += 1
                    self.on_arrival(Arrival(packet, host_clock(), time.time() * 1000.0, row.get("seq")))
            if not self.loop_forever:
                self.on_state("completed", "replay finished")
                return


def _smooth(x: float) -> float:
    """0..1 -> 0..1 with zero slope at both ends."""
    x = max(0.0, min(1.0, x))
    return x * x * (3.0 - 2.0 * x)


def course_values(t: float) -> dict[str, float]:
    """Plausible kit readings at time t seconds, one entry per channel the course uses.

    Pure function of t (noise is added by the source), so a teacher sees the same slow story
    every cycle: a hand drifting toward the distance sensor, the module tipping like a cup,
    a clap or hum on the microphone, a hand warming the temperature sensor, breaths on the
    CO2 sensor, a pot being watered, a knob turned back and forth, a button tapped.
    """
    hand = 0.5 - 0.5 * math.cos(2 * math.pi * t / 4.0)
    tof = 450.0 - 300.0 * hand
    roll = 45.0 - 45.0 * math.cos(2 * math.pi * t / 12.0)              # 0..90 deg, a slow tip
    pitch = 8.0 * math.sin(2 * math.pi * t / 7.0)
    tilt = math.degrees(math.acos(max(-1.0, min(1.0, math.cos(math.radians(pitch)) * math.cos(math.radians(roll))))))
    clap = max(0.0, math.sin(2 * math.pi * t / 5.0)) ** 4
    warm = _smooth(((t % 40.0) / 40.0) * 2.0) if (t % 40.0) < 20.0 else _smooth(2.0 - ((t % 40.0) / 40.0) * 2.0)
    breath = max(0.0, math.sin(2 * math.pi * t / 7.0)) ** 3
    return {
        "tof.min_distance": tof,
        "imu.pitch": pitch,
        "imu.roll": roll,
        "imu.tilt": tilt,
        "mic.level": 180.0 + 900.0 * clap,
        "climate.temperature": 23.0 + 10.0 * warm,
        "co2.ppm": 430.0 + 1100.0 * breath,
        "soil.moisture": max(0.0, min(100.0, 45.0 + 25.0 * math.sin(2 * math.pi * t / 30.0))),
        "knob.position": float(round(8.0 * math.sin(2 * math.pi * t / 20.0))),
        "button.pressed": 1.0 if (t % 8.0) < 0.4 and t >= 3.0 else 0.0,
    }


# (module id, instance, firmware key, channel id, noise sigma, packets per second; 0 = on change)
COURSE_CHANNELS = [
    ("icm40608", "imu", "imu_pitch", "imu.pitch", 0.15, 10.0),
    ("icm40608", "imu", "imu_roll", "imu.roll", 0.15, 10.0),
    ("icm40608", "imu", "imu_tilt", "imu.tilt", 0.15, 10.0),
    ("microphone", "mic", "mic_level", "mic.level", 12.0, 15.0),
    ("aht20", "climate", "climate_temperature", "climate.temperature", 0.03, 2.0),
    ("scd40_air_quality", "co2", "co2_co2", "co2.ppm", 6.0, 1.0),
    ("soil_sensor", "soil", "soil_moisture", "soil.moisture", 0.1, 2.0),
    ("rotary_encoder", "rotary_encoder", "rotary_encoder", "knob.position", 0.0, 0.0),
    ("button", "button", "button", "button.pressed", 0.0, 0.0),
]
# The stock firmware sends no pitch or roll event, so the registry has no key for them. The
# simulator declares these two keys itself; real boards never produce them.
SIM_EXTRA_KEYS = {"imu_pitch": "imu.pitch", "imu_roll": "imu.roll"}
COURSE_MODULES = ["distance_sensor:tof:4"] + sorted({f"{m}:{i}" for m, i, *_ in COURSE_CHANNELS}) + ["neopixel:led"]


class SimulateSource(Source):
    """Synthetic rehearsal data, labelled synthetic-fixture, for a teacher demo of the bridge path.

    The distance sensor is the stream-tof wire format: a flat target swings between ~150 and
    ~450 mm in front of the centre zones of an 8x8 grid, with a wall at ~1200 mm behind it and
    a ring of no-target edge zones. With `course=True` it also emits every other channel the
    course experiences read (see course_values). Every packet carries "synthetic": true, and
    every Sample is source "synthetic-fixture" with the "fixture" clock, so it can never be
    mistaken for a measurement.
    """

    kind = "synthetic-fixture"
    INSTANCE = "tof"

    def __init__(self, rate_hz: float, seed: int, on_arrival: OnArrival, on_state: OnState,
                 course: bool = False):
        super().__init__(on_arrival, on_state)
        self.rate_hz = rate_hz
        self.rng = random.Random(seed)
        self.course = course
        self._due: dict[str, float] = {}
        self._last_event: dict[str, float] = {}

    def frame(self, n: int) -> tuple[list[int], list[int]]:
        t = n / self.rate_hz
        target = 300.0 + 150.0 * math.sin(2 * math.pi * t / 4.0)
        dist, status = [], []
        for r in range(8):
            for c in range(8):
                if r in (0, 7) and c in (0, 7):
                    dist.append(0)
                    status.append(255)
                    continue
                base = target if 2 <= r <= 5 and 2 <= c <= 5 else 1200.0
                dist.append(max(1, int(round(base + self.rng.gauss(0.0, 4.0)))))
                status.append(5)
        return dist, status

    def course_packets(self, t: float) -> list[dict]:
        """Packets due at simulated time t for the non-distance channels."""
        vals = course_values(t)
        t_ms = int(round(t * 1000))
        out = []
        for module, _inst, key, ch, sigma, hz in COURSE_CHANNELS:
            v = vals[ch]
            if hz == 0.0:  # event channels report only when the value changes
                if self._last_event.get(ch) == v:
                    continue
                self._last_event[ch] = v
                value: float = int(v)
            else:
                if t + 1e-9 < self._due.get(ch, 0.0):
                    continue
                self._due[ch] = t + 1.0 / hz
                value = round(v + self.rng.gauss(0.0, sigma), 2)
                if ch == "mic.level":
                    value = max(0, int(value))
                elif ch in ("imu.pitch", "imu.roll", "imu.tilt"):
                    lo, hi = {"imu.pitch": (-90, 90), "imu.roll": (-180, 180), "imu.tilt": (0, 180)}[ch]
                    value = max(lo, min(hi, value))
                elif ch == "co2.ppm":
                    value = max(400, int(value))
                elif ch == "soil.moisture":
                    value = max(0.0, min(100.0, value))
            out.append({"type": "event", "payload": {"event_type": "sensor", "key": key, "value": value,
                                                     "t_ms": t_ms, "source": module, "synthetic": True}})
        return out

    def run(self) -> None:
        self.on_state("connected-unverified", "Rehearsal: synthetic data, not a measurement")
        period = 1.0 / self.rate_hz
        start = host_clock()
        n = 0
        while not self.stop_event.is_set():
            n += 1
            dist, status = self.frame(n)
            t_ms = int(round(n * period * 1000))
            valid = [d for d, st in zip(dist, status) if st in VALID_TOF_STATUS and d > 0]
            common = {"unit": "mm", "frame": n, "t_ms": t_ms, "source": "distance_sensor", "synthetic": True}
            zones = {"type": "event", "payload": {"event_type": "sensor", "key": f"{self.INSTANCE}_zones",
                                                  "value": dist, "status": status, "rows": 8, "cols": 8, **common}}
            nearest = {"type": "event", "payload": {"event_type": "sensor", "key": f"{self.INSTANCE}_min_distance",
                                                    "value": min(valid) if valid else OUT_OF_RANGE_MM, **common}}
            packets = [zones, nearest]
            if self.course:
                packets += self.course_packets(n * period)
            for packet in packets:
                self.stats["packets"] += 1
                self.on_arrival(Arrival(packet, host_clock(), time.time() * 1000.0, n))
            if self.stop_event.wait(max(0.0, start + n * period - host_clock())):
                return


# ------------------------------------------------------------------------------------------
# Indicate: the only commands that may reach the board
# ------------------------------------------------------------------------------------------

INDICATE_COLOURS: dict[str, Optional[dict]] = {
    "ready": {"r": 0, "g": 40, "b": 0},
    "recording": {"r": 60, "g": 0, "b": 0},
    "done": {"r": 0, "g": 0, "b": 60},
    "off": None,
}
INDICATOR_MODULES = ("neopixel",)


def indicate_action(state: str, instances: dict[str, str]) -> Optional[tuple[str, Any]]:
    """Allowlisted mapping from an indicate state to one board action, or None if not possible."""
    if state not in INDICATE_COLOURS:
        return None
    inst = next((i for i, m in sorted(instances.items()) if m in INDICATOR_MODULES), None)
    if inst is None:
        return None
    colour = INDICATE_COLOURS[state]
    return (f"{inst}_clear", "") if colour is None else (f"{inst}_fill", colour)


LED_MAX_PER_S = 20.0


def led_action(r: int, g: int, b: int, instances: dict[str, str]) -> Optional[tuple[str, Any]]:
    """One board action that lights every pixel of the first light module with this colour.

    The stock firmware's `<instance>_fill {r,g,b}` takes any 0-255 colour, so this is the real
    thing, not an approximation. Black becomes `<instance>_clear`. None without a light module."""
    inst = next((i for i, m in sorted(instances.items()) if m in INDICATOR_MODULES), None)
    if inst is None:
        return None
    if (r, g, b) == (0, 0, 0):
        return (f"{inst}_clear", "")
    return (f"{inst}_fill", {"r": r, "g": g, "b": b})


class LedGate:
    """Caps colour commands at `per_s` per second across all clients. A command that arrives too
    soon is not lost: the newest one waits and is released when the interval has passed, so the
    LED always ends on the last colour asked for."""

    def __init__(self, per_s: float = LED_MAX_PER_S, clock: Callable[[], float] = host_clock):
        self.interval = 1.0 / per_s
        self.clock = clock
        self.last: Optional[float] = None
        self.pending: Optional[tuple[int, int, int]] = None

    def offer(self, rgb: tuple[int, int, int]) -> tuple[Optional[tuple[int, int, int]], float]:
        """(colour to send now or None, seconds until the pending colour may go)."""
        now = self.clock()
        if self.last is None or now - self.last >= self.interval:
            self.last, self.pending = now, None
            return rgb, 0.0
        self.pending = rgb
        return None, self.last + self.interval - now

    def release(self) -> tuple[Optional[tuple[int, int, int]], float]:
        """Called when a wait is over: the pending colour if it may go, else how long still to wait."""
        if self.pending is None:
            return None, 0.0
        now = self.clock()
        if self.last is not None and now - self.last < self.interval:
            return None, self.last + self.interval - now
        rgb, self.pending, self.last = self.pending, None, now
        return rgb, 0.0


# ------------------------------------------------------------------------------------------
# Evidence statistics
# ------------------------------------------------------------------------------------------


def percentiles(xs: list[float], ps=(1, 5, 25, 50, 75, 95, 99)) -> dict[str, float]:
    if not xs:
        return {}
    s = sorted(xs)
    out = {}
    for p in ps:
        k = (len(s) - 1) * p / 100.0
        lo, hi = int(k), min(int(k) + 1, len(s) - 1)
        out[f"p{p}"] = round(s[lo] + (s[hi] - s[lo]) * (k - lo), 3)
    out["max"] = round(s[-1], 3)
    out["min"] = round(s[0], 3)
    return out


def interval_stats(times_s: list[float], gap_factor: float = 2.5) -> dict[str, Any]:
    if len(times_s) < 2:
        return {"n": len(times_s)}
    dt = [(b - a) * 1000.0 for a, b in zip(times_s, times_s[1:])]
    span = times_s[-1] - times_s[0]
    period = span * 1000.0 / (len(times_s) - 1)  # mean period: robust when packets arrive in bursts
    gaps = [d for d in dt if period > 0 and d > gap_factor * period]
    return {
        "n": len(times_s),
        "span_s": round(span, 3),
        "rate_hz": round((len(times_s) - 1) / span, 3) if span > 0 else None,
        "interval_ms": {**percentiles(dt), "mean": round(statistics.fmean(dt), 3),
                        "stdev": round(statistics.pstdev(dt), 3)},
        "gaps": {"rule": f"interval > {gap_factor} x mean period ({round(gap_factor * period, 1)} ms)",
                 "count": len(gaps), "longest_ms": round(max(gaps), 1) if gaps else 0.0},
    }


class Evidence:
    """Collects arrival times per channel and per packet variant for the evidence file."""

    def __init__(self):
        self.t0 = host_clock()
        self.by_channel: dict[str, list[float]] = {}
        self.device_ms: dict[str, list[float]] = {}
        self.by_variant: dict[str, list[float]] = {}
        self.values: dict[str, list[float]] = {}
        self.quality: dict[str, dict[str, int]] = {}

    @staticmethod
    def variant(packet: dict) -> str:
        p = packet.get("payload", {})
        extras = sorted(k for k in p if k not in ("event_type", "key", "value"))
        return f"{p.get('key')}[{','.join(extras)}]"

    def add(self, a: Arrival, samples: list[dict]) -> None:
        self.by_variant.setdefault(self.variant(a.packet), []).append(a.t_host)
        for s in samples:
            ch = s["channelId"]
            self.by_channel.setdefault(ch, []).append(a.t_host)
            if s["clockDomain"] == "device-monotonic":
                self.device_ms.setdefault(ch, []).append(s["t"])
            q = self.quality.setdefault(ch, {})
            for f in s["quality"]:
                q[f] = q.get(f, 0) + 1
            if isinstance(s["value"], (int, float)) and "out-of-range" not in s["quality"]:
                self.values.setdefault(ch, []).append(float(s["value"]))

    def report(self, meta: dict, source_stats: dict) -> dict:
        channels = {}
        for ch, ts in self.by_channel.items():
            entry = {"host_arrival": interval_stats(ts), "quality": self.quality.get(ch, {})}
            if ch in self.device_ms:
                entry["device_clock"] = interval_stats(self.device_ms[ch])
            vals = self.values.get(ch)
            if vals:
                entry["values"] = {"n": len(vals), **percentiles(vals, (5, 50, 95))}
            channels[ch] = entry
        stats = dict(source_stats)
        pm = stats.pop("poll_ms", None)
        if pm:
            stats["poll_round_trip_ms"] = percentiles(pm, (50, 95, 99))
        return {
            **meta,
            "channels": channels,
            "packet_variants": {k: interval_stats(v) for k, v in sorted(self.by_variant.items())},
            "source_stats": stats,
        }


# ------------------------------------------------------------------------------------------
# The bridge: asyncio core, WebSocket server
# ------------------------------------------------------------------------------------------


@dataclass(eq=False)
class Client:
    ws: Any
    queue: asyncio.Queue
    run_id: Optional[str] = None
    channels: Optional[set[str]] = None
    dropped: int = 0
    note_t: dict[str, float] = field(default_factory=dict)


DEFAULT_ALLOWED_ORIGINS = frozenset({
    "http://localhost:5180", "http://127.0.0.1:5180",      # app dev server
    "http://localhost:5181", "http://127.0.0.1:5181",      # app preview
    "https://together-science-seven.vercel.app",           # hosted app (the live deployment)
})


def origin_allowed(origin: Optional[str], extra: set[str]) -> bool:
    """No Origin header (a non-browser local client), or an exact match in the allowlist
    (DEFAULT_ALLOWED_ORIGINS plus --allow-origin). Any other web page, including one served
    from another localhost port, cannot read the board through the browser."""
    if origin is None:
        return True
    return origin in DEFAULT_ALLOWED_ORIGINS or origin in extra


def validate_command(msg: Any) -> Optional[str]:
    """Returns an error text, or None when the command matches BridgeCommand."""
    if not isinstance(msg, dict):
        return "command must be a JSON object"
    t = msg.get("type")
    if t == "describe":
        return None
    if t == "start":
        if not isinstance(msg.get("runId"), str) or not msg["runId"]:
            return "start needs runId"
        ch = msg.get("channels")
        if not isinstance(ch, list) or not all(isinstance(c, str) for c in ch):
            return "start needs channels (list of channel ids)"
        return None
    if t == "stop":
        return None if isinstance(msg.get("runId"), str) else "stop needs runId"
    if t == "indicate":
        return None if msg.get("state") in INDICATE_COLOURS else "indicate state must be ready, recording, done or off"
    if t == "led":
        for k in ("r", "g", "b"):
            v = msg.get(k)
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 255:
                return "led needs integer r, g and b from 0 to 255"
        return None
    if t == "fx":
        return fx_error(msg.get("value"))
    return f"unknown command type {t!r}"


class Bridge:
    def __init__(self, args: argparse.Namespace, registry: Registry):
        self.args = args
        self.registry = registry
        self.resolver = KeyResolver(registry)
        self.info = StationInfo(args.station_id, args.label, args.board, args.firmware_name, args.firmware_version)
        for spec in args.module or []:
            parts = spec.split(":")
            module_id, instance = parts[0], parts[1] if len(parts) > 1 else parts[0]
            ports = [int(x) for x in parts[2].split(",")] if len(parts) > 2 and parts[2] else []
            if module_id not in registry.modules:
                raise SystemExit(f"--module {spec}: {module_id!r} is not in the registry")
            self.resolver.declare(instance, module_id)
            self.info.ports[instance] = ports
        self.source: Optional[Source] = None
        self.normalizer: Optional[Normalizer] = None
        self.rates = RateMeter()
        self.counts: dict[str, int] = {}
        self.clients: set[Client] = set()
        self.pending: list[dict] = []
        self.state = "disconnected"
        self.detail = "starting"
        self.last_data: Optional[float] = None
        self.profile: Optional[dict] = None
        self.evidence = Evidence()
        self.record_file = None
        self.record_t0: Optional[float] = None
        self.record_n = 0
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.allowed_origins = {o.rstrip("/") for o in (args.allow_origin or [])}
        self.led_gate = LedGate()
        self.led_lock = asyncio.Lock()
        self.led_timer: Optional[asyncio.TimerHandle] = None
        self.led_client: Optional[Client] = None
        self.fx_pending: Optional[tuple[Client, str]] = None
        self.fx_busy = False
        composite = registry.modules.get(args.firmware_name, {})
        if composite.get("composes"):  # --firmware-name labbase: no boot report needed
            self.resolver.declare(args.firmware_name, args.firmware_name)

    # ---- thread -> loop ----------------------------------------------------------------
    def on_arrival(self, a: Arrival) -> None:
        assert self.loop is not None
        self.loop.call_soon_threadsafe(self._arrival, a)

    def on_state(self, state: str, detail: str) -> None:
        assert self.loop is not None
        self.loop.call_soon_threadsafe(self._set_state, state, detail)

    # ---- loop side -----------------------------------------------------------------------
    def _arrival(self, a: Arrival) -> None:
        assert self.normalizer is not None
        if self.record_file is not None:
            if self.record_t0 is None:
                self.record_t0 = a.t_host
            self.record_n += 1
            row = {"host_t": round(a.t_host - self.record_t0, 4),
                   "seq": a.src_seq if a.src_seq is not None else self.record_n, "packet": a.packet}
            self.record_file.write(json.dumps(row, separators=(", ", ": ")) + "\n")
        if a.packet.get("type") == "boot":
            self._boot(a.packet.get("payload", {}))
            return
        before = (set(self.resolver.instances.items()), set(self.info.observed))
        samples = self.normalizer.normalize(a)
        self.evidence.add(a, samples)
        for s in samples:
            ch = s["channelId"]
            self.info.observed.add(ch)
            self.rates.add(ch, a.t_host)
            self.counts[ch] = self.counts.get(ch, 0) + 1
        if samples:
            self.last_data = a.t_host
            self.pending.extend(samples)
            if self.state not in ("ready", "recording"):
                synthetic = self.normalizer.source_kind == "synthetic-fixture"
                self._set_state("ready", "Rehearsal: synthetic data, not a measurement" if synthetic else "data flowing")
        if (set(self.resolver.instances.items()), set(self.info.observed)) != before:
            self._refresh_profile(announce=True)

    def _boot(self, payload: dict) -> None:
        self.info.boot = payload
        changed = False
        for m in payload.get("modules", []) or []:
            if isinstance(m, dict) and m.get("instance") and m.get("module"):
                changed |= self.resolver.declare(str(m["instance"]), str(m["module"]))
                if m.get("ok") is False:
                    self._broadcast({"type": "log", "level": "warn",
                                     "message": f"board reports module {m['instance']} ({m['module']}) not ok"})
        self._broadcast({"type": "log", "level": "info",
                         "message": f"board booted (reset reason {payload.get('reset_reason', '?')})"})
        placed = {(str(m.get("module")), str(m.get("instance"))) for m in payload.get("modules", []) or []
                  if isinstance(m, dict)}
        for module_id, mod in self.registry.modules.items():  # a boot report that lists a whole composite
            parts = {(c["moduleId"], c["instance"]) for c in mod.get("composes", [])}
            if parts and parts <= placed:
                changed |= self.resolver.declare(module_id, module_id)
        if changed:
            self._refresh_profile(announce=True)

    def _refresh_profile(self, announce: bool) -> None:
        self.profile = build_profile(self.info, self.registry, self.resolver,
                                     self.rates.rates(host_clock()), self.counts)
        if announce:
            self._broadcast(self._hello())

    def _hello(self) -> dict:
        return {"type": "hello", "bridgeVersion": BRIDGE_VERSION, "protocol": PROTOCOL_VERSION,
                "station": self.profile}

    def _status(self, client: Optional[Client] = None) -> dict:
        state = self.state
        if client is not None and client.run_id and state == "ready":
            state = "recording"
        return {"type": "status", "state": state, "detail": self.detail,
                "observedRateHz": self.rates.rates(host_clock())}

    def _set_state(self, state: str, detail: str) -> None:
        if (state, detail) == (self.state, self.detail):
            return
        self.state, self.detail = state, detail
        log.info("state %s: %s", state, detail)
        for c in list(self.clients):
            self._send(c, self._status(c))

    def _send(self, c: Client, msg: dict) -> None:
        try:
            c.queue.put_nowait(json.dumps(msg, separators=(",", ":")))
        except asyncio.QueueFull:
            c.dropped += 1

    def _broadcast(self, msg: dict) -> None:
        for c in list(self.clients):
            self._send(c, msg)

    async def _flush_loop(self) -> None:
        while True:
            await asyncio.sleep(self.args.batch_ms / 1000.0)
            if not self.pending:
                continue
            batch, self.pending = self.pending, []
            for c in list(self.clients):
                sel = [s for s in batch if c.channels is None or s["channelId"] in c.channels]
                if c.run_id:
                    sel = [{**s, "runId": c.run_id} for s in sel]
                if sel:
                    self._send(c, {"type": "samples", "samples": sel})

    async def _status_loop(self) -> None:
        last_profile_rates = 0.0
        while True:
            await asyncio.sleep(1.0)
            now = host_clock()
            if self.last_data is not None and now - self.last_data > STALE_AFTER_S and self.state in ("ready", "recording"):
                self._set_state("interrupted", f"no data for {now - self.last_data:.0f} s")
            if now - last_profile_rates > 10.0 and self.info.observed:
                last_profile_rates = now
                self._refresh_profile(announce=False)
            for c in list(self.clients):
                self._send(c, self._status(c))
                if c.dropped:
                    self._send(c, {"type": "log", "level": "warn",
                                   "message": f"{c.dropped} messages dropped: client is reading too slowly"})
                    c.dropped = 0

    async def _writer(self, c: Client) -> None:
        while True:
            text = await c.queue.get()
            await c.ws.send(text)

    async def handler(self, ws) -> None:
        c = Client(ws, asyncio.Queue(maxsize=1000))
        self.clients.add(c)
        writer = asyncio.create_task(self._writer(c))
        self._send(c, self._hello())
        self._send(c, self._status(c))
        try:
            async for raw in ws:
                await self._command(c, raw)
        except Exception as exc:  # connection closed or broken
            log.debug("client ended: %s", exc)
        finally:
            self.clients.discard(c)
            writer.cancel()

    async def _command(self, c: Client, raw: Any) -> None:
        if isinstance(raw, bytes) or len(raw) > MAX_COMMAND_BYTES:
            self._send(c, {"type": "log", "level": "error", "message": "commands are JSON text up to 4 KB"})
            return
        try:
            msg = json.loads(raw)
        except ValueError:
            self._send(c, {"type": "log", "level": "error", "message": "command is not valid JSON"})
            return
        err = validate_command(msg)
        if err:
            self._send(c, {"type": "log", "level": "error", "message": err})
            return
        t = msg["type"]
        if t == "describe":
            self._refresh_profile(announce=False)
            self._send(c, self._hello())
            self._send(c, self._status(c))
        elif t == "start":
            c.run_id = msg["runId"]
            c.channels = set(msg["channels"]) or None
            unknown = sorted((c.channels or set()) - self.info.observed)
            if unknown:
                self._send(c, {"type": "log", "level": "warn",
                               "message": f"no data yet on {', '.join(unknown)}"})
            self._send(c, self._status(c))
        elif t == "stop":
            if msg["runId"] != c.run_id:
                self._send(c, {"type": "log", "level": "warn", "message": f"run {msg['runId']} is not active"})
                return
            c.run_id, c.channels = None, None
            self._send(c, self._status(c))
        elif t == "indicate":
            await self._indicate(c, msg["state"])
        elif t == "led":
            await self._led(c, (msg["r"], msg["g"], msg["b"]))
        elif t == "fx":
            await self._fx(c, msg["value"])

    async def _indicate(self, c: Client, state: str) -> None:
        action = indicate_action(state, self.resolver.instances)
        if action is None:
            self._send(c, {"type": "log", "level": "info",
                           "message": "indicate ignored: no light module on this station"})
            return
        if self.source is None or not self.source.can_act:
            self._send(c, {"type": "log", "level": "info",
                           "message": "indicate ignored: this source cannot send to the board"})
            return
        key, value = action
        try:
            ack = await asyncio.to_thread(self.source.send_action, key, value)
        except Exception as exc:
            self._send(c, {"type": "log", "level": "warn", "message": f"indicate {state}: {exc}"})
            return
        ok = bool(ack.get("ok"))
        self._send(c, {"type": "log", "level": "info" if ok else "warn",
                       "message": f"indicate {state}: board {'acknowledged' if ok else 'refused: ' + str(ack.get('error'))}"})

    def _note(self, c: Client, topic: str, level: str, message: str) -> None:
        """A reply about a colour or fx command; at most one a second per client and topic so a
        stream of commands cannot flood the socket."""
        now = host_clock()
        if now - c.note_t.get(topic, -1e9) >= 1.0:
            c.note_t[topic] = now
            self._send(c, {"type": "log", "level": level, "message": message})

    def _led_note(self, c: Client, level: str, message: str) -> None:
        self._note(c, "led", level, message)

    async def _led(self, c: Client, rgb: tuple[int, int, int]) -> None:
        if led_action(*rgb, self.resolver.instances) is None:
            self._led_note(c, "info", "led ignored: no light module on this station")
            return
        if self.source is None or not self.source.can_act:
            self._led_note(c, "info", "led ignored: this source cannot send to the board (rehearsal and replay are read-only)")
            return
        send, wait = self.led_gate.offer(rgb)
        if send is None:
            self.led_client = c
            if self.led_timer is None and self.loop is not None:
                self.led_timer = self.loop.call_later(wait, lambda: asyncio.ensure_future(self._led_release()))
            return
        await self._led_send(c, send)

    async def _led_release(self) -> None:
        self.led_timer = None
        send, wait = self.led_gate.release()
        if send is not None and self.led_client is not None:
            await self._led_send(self.led_client, send)
        elif self.loop is not None and self.led_gate.pending is not None:
            self.led_timer = self.loop.call_later(wait, lambda: asyncio.ensure_future(self._led_release()))

    async def _led_send(self, c: Client, rgb: tuple[int, int, int]) -> None:
        action = led_action(*rgb, self.resolver.instances)
        if action is None or self.source is None:
            return
        key, value = action
        async with self.led_lock:
            try:
                ack = await asyncio.to_thread(self.source.send_action, key, value)
            except Exception as exc:
                self._led_note(c, "warn", f"led: {exc}")
                return
        if not ack.get("ok"):
            self._led_note(c, "warn", f"led: board refused: {ack.get('error')}")

    async def _fx(self, c: Client, value: str) -> None:
        """One labbase output frame. One action is in flight; frames that arrive meanwhile are
        merged (the newest token of each kind) and go out when the board has acknowledged."""
        if not self.resolver.has_module(LABBASE):
            self._note(c, "fx", "info", "fx ignored: this station is not running the labbase firmware")
            return
        if self.source is None or not self.source.can_act:
            self._note(c, "fx", "info", "fx ignored: this source cannot send to the board (rehearsal and replay are read-only)")
            return
        self.fx_pending = (c, fx_merge(self.fx_pending[1] if self.fx_pending else None, value))
        if self.fx_busy:
            return
        self.fx_busy = True
        try:
            while self.fx_pending is not None:
                client, frame = self.fx_pending
                self.fx_pending = None
                try:
                    ack = await asyncio.to_thread(self.source.send_action, "fx", frame, FX_ACK_TIMEOUT_S)
                except Exception as exc:
                    self._note(client, "fx", "warn", f"fx: {exc}")
                    continue
                if not ack.get("ok"):
                    self._note(client, "fx", "warn", f"fx: board refused: {ack.get('error')}")
        finally:
            self.fx_busy = False

    # ---- run -----------------------------------------------------------------------------
    def make_source(self) -> Source:
        a = self.args
        if a.source == "serial":
            return SerialSource(a.port, a.baud, self.on_arrival, self.on_state)
        if a.source == "http-feed":
            return HttpFeedSource(a.url, a.poll_ms / 1000.0, self.on_arrival, self.on_state)
        if a.source == "replay":
            if not a.file:
                raise SystemExit("--source replay needs --file")
            return ReplaySource(Path(a.file), a.loop, self.on_arrival, self.on_state)
        if a.source == "simulate":
            return SimulateSource(a.sim_rate, a.seed, self.on_arrival, self.on_state,
                                  course=not a.sim_tof_only)
        raise SystemExit(f"unknown source {a.source}")

    async def run(self) -> int:
        from websockets.asyncio.server import serve

        self.loop = asyncio.get_running_loop()
        self.source = self.make_source()
        self.normalizer = Normalizer(self.registry, self.resolver, self.args.station_id, self.source.kind)
        if isinstance(self.source, SimulateSource) and self.source.course:
            self.resolver.declare("imu", "icm40608")
            for key, ch in SIM_EXTRA_KEYS.items():
                self.resolver.add_alias(key, "icm40608", "imu", ch)
        if self.args.record:
            Path(self.args.record).parent.mkdir(parents=True, exist_ok=True)
            self.record_file = open(self.args.record, "w", encoding="utf-8", newline="\n")
        if self.resolver.instances:
            self._refresh_profile(announce=False)

        def check_origin(connection, request):
            if not origin_allowed(request.headers.get("Origin"), self.allowed_origins):
                return connection.respond(403, "origin not allowed\n")
            return None

        started = time.time()
        async with serve(self.handler, LOCAL_HOST, self.args.ws_port, process_request=check_origin,
                         max_size=MAX_COMMAND_BYTES * 4, ping_interval=20) as server:
            self.ws_port = server.sockets[0].getsockname()[1] if server.sockets else self.args.ws_port
            log.info("serving ws://%s:%d (source: %s)", LOCAL_HOST, self.ws_port, self.args.source)
            self.source.start()
            tasks = [asyncio.create_task(self._flush_loop()), asyncio.create_task(self._status_loop())]
            try:
                if self.args.duration:
                    await asyncio.sleep(self.args.duration)
                else:
                    await asyncio.Future()
            finally:
                self.source.stop()
                for t in tasks:
                    t.cancel()
                if self.record_file:
                    self.record_file.close()
        if self.args.evidence:
            self.write_evidence(started)
        return 0

    def write_evidence(self, started_wall: float) -> None:
        a = self.args
        meta = {
            "kind": "together.evidence/feed-rate",
            "date": time.strftime("%Y-%m-%d", time.localtime(started_wall)),
            "started_at": time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(started_wall)),
            "duration_s": a.duration,
            "source": {"type": a.source, "port": a.port if a.source == "serial" else None},
            "station": {"board": a.board, "modules": sorted(f"{m}:{i}" for i, m in self.resolver.instances.items()),
                        "firmware": f"{a.firmware_name}@{a.firmware_version}"},
            "clock": "host perf_counter (monotonic) at the moment each chunk was read",
            "bridge": BRIDGE_VERSION,
            "unknown_keys": sorted(self.normalizer.unknown_keys) if self.normalizer else [],
        }
        report = self.evidence.report(meta, self.source.stats if self.source else {})
        Path(a.evidence).parent.mkdir(parents=True, exist_ok=True)
        Path(a.evidence).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        log.info("evidence written to %s", a.evidence)


def analyze_recordings(files: list[Path], registry: Registry, args: argparse.Namespace) -> dict:
    """Rate, jitter and gap statistics of recorded NDJSON files ({"host_t", "seq", "packet"})."""
    out: dict[str, Any] = {"kind": "together.evidence/recorded-rate", "bridge": BRIDGE_VERSION,
                           "station": {"board": args.board, "modules": args.module or [],
                                       "firmware": f"{args.firmware_name}@{args.firmware_version}"},
                           "clock": "host_t: host receive time in seconds, as written by the recorder",
                           "recordings": {}}
    for f in files:
        resolver = KeyResolver(registry)
        norm = Normalizer(registry, resolver, args.station_id, "physical-recorded")
        ev = Evidence()
        seqs: list[int] = []
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            packet = row.get("packet")
            if not isinstance(packet, dict):
                continue
            if isinstance(row.get("seq"), int):
                seqs.append(row["seq"])
            a = Arrival(packet, float(row.get("host_t", 0.0)), 0.0, row.get("seq"))
            ev.add(a, norm.normalize(a))
        rep = ev.report({}, {})
        rep.pop("source_stats", None)
        missing = sum(b - a - 1 for a, b in zip(seqs, seqs[1:]) if b > a + 1)
        rep["sequence"] = {"first": seqs[0] if seqs else None, "last": seqs[-1] if seqs else None,
                           "missing": missing, "rule": "recorder sequence numbers; a jump means packets lost before recording"}
        rep["unknown_keys"] = sorted(norm.unknown_keys)
        out["recordings"][str(f.as_posix())] = rep
    return out


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="TOGETHER Science local bridge: Atech board -> ws://127.0.0.1:8787")
    p.add_argument("--source", choices=["serial", "replay", "simulate", "http-feed"], default="serial",
                   metavar="{serial,replay,simulate}",
                   help="serial (default): the board on USB; replay: a recorded NDJSON file; simulate: synthetic rehearsal")
    p.add_argument("--port", help="serial port, e.g. COM5 (default: first Atech board found)")
    p.add_argument("--baud", type=int, default=115200)
    p.add_argument("--simulate", action="store_true",
                   help="same as --source simulate: labelled synthetic-fixture samples, no hardware")
    p.add_argument("--sim-rate", type=float, default=15.0, help="frames per second in --simulate")
    p.add_argument("--sim-tof-only", action="store_true",
                   help="in --simulate, emit only the distance sensor (default: every channel the course uses)")
    p.add_argument("--seed", type=int, default=1, help="noise seed for --simulate")
    p.add_argument("--file", help="NDJSON recording for --source replay")
    p.add_argument("--loop", action="store_true", help="replay the file forever")
    # development only: poll an HTTP endpoint that answers {"events": [[seq, packet], ...]}
    p.add_argument("--url", default="http://127.0.0.1:8766/events", help=argparse.SUPPRESS)
    p.add_argument("--poll-ms", type=float, default=20.0, help=argparse.SUPPRESS)
    p.add_argument("--ws-port", type=int, default=DEFAULT_WS_PORT)
    p.add_argument("--registry", default=str(DEFAULT_REGISTRY))
    p.add_argument("--station-id", default="station-1")
    p.add_argument("--label", default="Atech 10-port station")
    p.add_argument("--board", default="10port", help="board id from `atech list-boards`")
    p.add_argument("--firmware-name", default="unidentified")
    p.add_argument("--firmware-version", default="0")
    p.add_argument("--module", action="append", metavar="MODULE[:INSTANCE[:PORTS]]",
                   help="declare a placed module, e.g. distance_sensor:distance:4 (repeatable)")
    p.add_argument("--allow-origin", action="append", help="one more browser origin allowed to connect, exact scheme://host[:port] (repeatable)")
    p.add_argument("--batch-ms", type=float, default=50.0, help="samples batching interval")
    p.add_argument("--record", help="write every packet to this NDJSON file")
    p.add_argument("--duration", type=float, help="stop after this many seconds")
    p.add_argument("--evidence", help="with --duration or --analyze: write rate/jitter statistics to this JSON file")
    p.add_argument("--analyze", nargs="+", metavar="NDJSON",
                   help="no server: compute rate/jitter statistics from recordings and exit")
    p.add_argument("-v", "--verbose", action="store_true")
    return p


def main(argv: Optional[list[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s", stream=sys.stderr)
    if args.simulate:
        args.source = "simulate"
    if args.source == "simulate":
        if args.label == build_parser().get_default("label"):
            args.label = "Rehearsal station (synthetic data)"
        if args.firmware_name == "unidentified":
            args.firmware_name, args.firmware_version = "rehearsal-simulator", BRIDGE_VERSION
        if not args.module:
            args.module = [f"distance_sensor:{SimulateSource.INSTANCE}:4"] if args.sim_tof_only else list(COURSE_MODULES)
    registry = Registry.load(Path(args.registry))
    if args.analyze:
        if not args.evidence:
            raise SystemExit("--analyze needs --evidence <out.json>")
        report = analyze_recordings([Path(f) for f in args.analyze], registry, args)
        Path(args.evidence).parent.mkdir(parents=True, exist_ok=True)
        Path(args.evidence).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        log.info("evidence written to %s", args.evidence)
        return 0
    if args.evidence and not args.duration:
        raise SystemExit("--evidence needs --duration")
    try:
        return asyncio.run(Bridge(args, registry).run())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
