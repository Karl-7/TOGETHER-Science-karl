"""Tests for bridge.py. Run: .venv-atech/Scripts/python -m unittest discover -s bridge -v"""
from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bridge as b  # noqa: E402

REGISTRY = b.Registry.load(b.DEFAULT_REGISTRY)


def event(key, value, **extra):
    return {"type": "event", "payload": {"event_type": "sensor", "key": key, "value": value, **extra}}


def arrival(packet, t=1.0, seq=None, gap=False):
    return b.Arrival(packet, t, 1.7e12, seq, gap)


def normalizer():
    resolver = b.KeyResolver(REGISTRY)
    return b.Normalizer(REGISTRY, resolver, "st", "physical-live"), resolver


class LineSplitterTest(unittest.TestCase):
    def test_partial_lines_join_across_chunks(self):
        s = b.LineSplitter()
        self.assertEqual(s.feed(b'{"a":'), [])
        self.assertEqual(s.feed(b'1}\r\n{"b"'), ['{"a":1}'])
        self.assertEqual(s.feed(b':2}\n\n'), ['{"b":2}', ''])

    def test_overlong_line_is_dropped_whole(self):
        s = b.LineSplitter(max_bytes=8)
        self.assertEqual(s.feed(b"0123456789"), [])
        self.assertEqual(s.feed(b"abc\nok\n"), ["ok"])
        self.assertEqual(s.overflows, 1)


class ParseTest(unittest.TestCase):
    def test_rejects_log_lines_and_foreign_json(self):
        self.assertIsNone(b.parse_packet("Initializing VL53L5CX (this takes a few seconds)..."))
        self.assertIsNone(b.parse_packet('{"type":"other","payload":{}}'))
        self.assertIsNone(b.parse_packet('{"type":"event","payload":'))
        self.assertEqual(b.parse_packet(json.dumps(event("k", 1)))["payload"]["key"], "k")


class ResolverTest(unittest.TestCase):
    def test_infers_instance_from_suffix_without_source(self):
        r = b.KeyResolver(REGISTRY)
        hit = r.resolve("distance_min_distance")
        self.assertEqual((hit.module_id, hit.instance, hit.channel_id), ("distance_sensor", "distance", "tof.min_distance"))
        self.assertEqual(r.resolve("distance_zones").channel_id, "tof.zones")

    def test_bare_key_needs_source(self):
        r = b.KeyResolver(REGISTRY)
        self.assertIsNone(r.resolve("btn"))
        self.assertEqual(r.resolve("btn", "button").channel_id, "button.pressed")

    def test_source_disambiguates_shared_suffix(self):
        r = b.KeyResolver(REGISTRY)
        self.assertEqual(r.resolve("air_temperature", "scd40_air_quality").channel_id, "co2.temperature")
        self.assertEqual(r.resolve("th_temperature", "aht20").channel_id, "climate.temperature")


class NormalizerTest(unittest.TestCase):
    def test_sentinel_is_flagged_not_hidden(self):
        n, _ = normalizer()
        s = n.normalize(arrival(event("distance_min_distance", 32767, unit="mm")))[0]
        self.assertEqual(s["quality"], ["out-of-range"])
        self.assertEqual(s["unit"], "mm")
        self.assertEqual(s["clockDomain"], "host-monotonic")

    def test_zones_null_invalid_status_and_keep_shape(self):
        n, _ = normalizer()
        vals = [100] * 64
        status = [5] * 64
        status[3], status[10], vals[20] = 255, 6, 0
        s = n.normalize(arrival(event("tof_zones", vals, status=status, rows=8, cols=8, frame=7, t_ms=1500)))[0]
        g = s["value"]
        self.assertEqual((g["rows"], g["cols"], len(g["values"])), (8, 8, 64))
        self.assertIsNone(g["values"][3])
        self.assertIsNone(g["values"][10])
        self.assertIsNone(g["values"][20])
        self.assertEqual(g["values"][0], 100)
        self.assertEqual((s["seq"], s["t"], s["clockDomain"]), (7, 1.5, "device-monotonic"))

    def test_all_invalid_grid_is_out_of_range(self):
        n, _ = normalizer()
        s = n.normalize(arrival(event("tof_zones", [0] * 16)))[0]
        self.assertEqual(s["value"]["rows"], 4)
        self.assertEqual(s["quality"], ["out-of-range"])

    def test_frame_gap_duplicate_and_clock_regression(self):
        n, _ = normalizer()
        q = lambda f, ms: n.normalize(arrival(event("tof_min_distance", 50, frame=f, t_ms=ms)))[0]["quality"]
        self.assertEqual(q(1, 100), ["ok"])
        self.assertEqual(q(2, 167), ["ok"])
        self.assertEqual(q(5, 367), ["gap-before"])
        self.assertEqual(q(5, 367), ["duplicate"])
        self.assertEqual(q(1, 20), ["gap-before", "clock-regression"])

    def test_source_gap_marks_sample(self):
        n, _ = normalizer()
        s = n.normalize(arrival(event("distance_min_distance", 40), gap=True))[0]
        self.assertEqual(s["quality"], ["gap-before"])

    def test_unknown_key_is_reported_not_emitted(self):
        n, _ = normalizer()
        self.assertEqual(n.normalize(arrival(event("mystery", 1))), [])
        self.assertIn("mystery", n.unknown_keys)

    def test_calibration_required_channel_is_flagged(self):
        n, _ = normalizer()
        s = n.normalize(arrival(event("soil_moisture", 40.0, source="soil_sensor")))[0]
        self.assertIn("uncalibrated", s["quality"])


class FeedTest(unittest.TestCase):
    def make(self):
        got, states = [], []
        src = b.HttpFeedSource("http://x/events", 0.02, got.append, lambda s, d: states.append(s))
        return src, got, states

    def test_history_skipped_then_gaps_counted(self):
        src, got, states = self.make()
        src.handle_answer({"state": "ok", "events": [[1, event("distance_min_distance", 1)], [2, event("distance_min_distance", 2)]]}, 0.0, 0.0)
        self.assertEqual((got, src.cursor, states), ([], 2, ["connected-unverified"]))
        src.handle_answer({"state": "ok", "events": [[3, event("distance_min_distance", 3)], [6, event("distance_min_distance", 6)]]}, 1.0, 0.0)
        self.assertEqual([a.src_seq for a in got], [3, 6])
        self.assertEqual([a.gap_before for a in got], [False, True])
        self.assertEqual((src.stats["seq_gaps"], src.stats["lost_events"]), (1, 2))

    def test_feed_restart_is_not_replayed(self):
        src, got, states = self.make()
        src.handle_answer({"events": [[50, event("distance_min_distance", 1)]]}, 0.0, 0.0)
        src.handle_answer({"events": [[1, event("distance_min_distance", 1)], [2, event("distance_min_distance", 1)]]}, 1.0, 0.0)
        self.assertEqual(got, [])
        self.assertEqual(src.cursor, 2)
        self.assertEqual(states[-1], "recovering")


class SerialTest(unittest.TestCase):
    def test_partial_writes_reassemble_and_acks_resolve(self):
        got = []
        src = b.SerialSource("loop://", 115200, got.append, lambda s, d: None, retry_s=0.1)
        src.start()
        try:
            for _ in range(100):
                if src._ser is not None:
                    break
                time.sleep(0.01)
            line = json.dumps(event("distance_min_distance", 42)).encode() + b"\n"
            src._ser.write(b'{"type":"event","payload":{"key":\n')  # malformed JSON, then a log line
            src._ser.write(b"VL53L5CX initialized\n" + line[:10])
            time.sleep(0.1)
            src._ser.write(line[10:])
            for _ in range(100):
                if got:
                    break
                time.sleep(0.01)
            self.assertEqual(got[0].packet["payload"]["value"], 42)
            self.assertEqual(len(got), 1)
            self.assertEqual(src.stats["ignored_lines"], 2)

            def ack_later():
                time.sleep(0.1)
                src._ser.write(b'{"type":"ack","payload":{"action":"led_fill","ok":true}}\n')
            threading.Thread(target=ack_later).start()
            # loop:// echoes the action line back too; it is not an ack and must be ignored
            self.assertTrue(src.send_action("led_fill", {"r": 1, "g": 0, "b": 0}, timeout=2)["ok"])
        finally:
            src.stop()


class SimulateTest(unittest.TestCase):
    def test_synthetic_samples_are_labelled_and_never_look_measured(self):
        got = []
        src = b.SimulateSource(15.0, 1, got.append, lambda s, d: None)
        resolver = b.KeyResolver(REGISTRY)
        resolver.declare("tof", "distance_sensor")
        n = b.Normalizer(REGISTRY, resolver, "st", src.kind)
        dist, status = src.frame(1)
        src.on_arrival(b.Arrival(event("tof_zones", dist, status=status, rows=8, cols=8, frame=1, t_ms=67, synthetic=True), 0.0, 0.0))
        s = n.normalize(got[0])[0]
        self.assertEqual((s["source"], s["clockDomain"]), ("synthetic-fixture", "fixture"))
        self.assertIsNone(s["value"]["values"][0])  # corner zones carry no target
        centre = s["value"]["values"][3 * 8 + 3]
        self.assertTrue(140 < centre < 460)
        self.assertTrue(s["raw"]["synthetic"])

    def test_simulator_streams_both_channels_at_rate(self):
        got = []
        src = b.SimulateSource(50.0, 1, got.append, lambda s, d: None)
        src.start()
        time.sleep(0.5)
        src.stop()
        keys = {a.packet["payload"]["key"] for a in got}
        self.assertEqual(keys, {"tof_zones", "tof_min_distance"})
        frames = [a.packet["payload"]["frame"] for a in got if a.packet["payload"]["key"] == "tof_zones"]
        self.assertEqual(frames, list(range(1, len(frames) + 1)))
        self.assertTrue(15 <= len(frames) <= 35)


class AnalyzeTest(unittest.TestCase):
    def test_rate_and_missing_sequence_from_recording(self):
        rows = [{"host_t": i * 0.1, "seq": i + (5 if i >= 10 else 0), "packet": event("distance_min_distance", 50 if i % 7 else 32767)} for i in range(21)]
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "rec.ndjson"
            path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
            args = b.build_parser().parse_args([])
            rep = b.analyze_recordings([path], REGISTRY, args)["recordings"][path.as_posix()]
        ch = rep["channels"]["tof.min_distance"]
        self.assertAlmostEqual(ch["host_arrival"]["rate_hz"], 10.0, places=3)
        self.assertEqual(ch["quality"]["out-of-range"], 3)
        self.assertEqual(rep["sequence"]["missing"], 5)


class CommandTest(unittest.TestCase):
    def test_indicate_only_with_light_module(self):
        self.assertIsNone(b.indicate_action("ready", {"distance": "distance_sensor"}))
        inst = {"distance": "distance_sensor", "led": "neopixel"}
        self.assertEqual(b.indicate_action("recording", inst), ("led_fill", {"r": 60, "g": 0, "b": 0}))
        self.assertEqual(b.indicate_action("off", inst), ("led_clear", ""))
        self.assertIsNone(b.indicate_action("blink", inst))

    def test_validate_command(self):
        self.assertIsNone(b.validate_command({"type": "start", "runId": "r", "channels": ["tof.zones"]}))
        self.assertIsNotNone(b.validate_command({"type": "start", "runId": "r"}))
        self.assertIsNotNone(b.validate_command({"type": "indicate", "state": "rainbow"}))
        self.assertIsNotNone(b.validate_command({"type": "flash", "firmware": "x"}))
        self.assertIsNotNone(b.validate_command(["describe"]))

    def test_origin_exact_allowlist(self):
        self.assertTrue(b.origin_allowed(None, set()))
        for o in ("http://localhost:5180", "http://127.0.0.1:5180", "http://localhost:5181",
                  "http://127.0.0.1:5181", "https://together-science-seven.vercel.app"):
            self.assertTrue(b.origin_allowed(o, set()), o)
        for o in ("http://localhost:3000", "http://127.0.0.1:8080", "http://localhost", "https://localhost:5180",
                  "http://together-science-seven.vercel.app", "https://together-science-seven.vercel.app.evil.com",
                  # A similar name on the same host is a different site; only the live deployment is trusted.
                  "https://together-science.vercel.app",
                  "https://example.com", "null"):
            self.assertFalse(b.origin_allowed(o, set()), o)
        self.assertTrue(b.origin_allowed("https://example.com", {"https://example.com"}))

    def test_server_rejects_unlisted_origin(self):
        from websockets.asyncio.client import connect
        from websockets.exceptions import InvalidStatus

        args = b.build_parser().parse_args(["--simulate", "--ws-port", "0", "--duration", "2",
                                            "--allow-origin", "http://lab.example:9000/"])
        args.source = "simulate"
        bridge = b.Bridge(args, REGISTRY)

        async def scenario():
            task = asyncio.create_task(bridge.run())
            while not hasattr(bridge, "ws_port"):
                await asyncio.sleep(0.01)
            url = f"ws://127.0.0.1:{bridge.ws_port}"
            results = {}
            for origin in ("http://localhost:3000", "http://localhost:5180", "http://lab.example:9000"):
                try:
                    async with connect(url, origin=origin) as ws:
                        results[origin] = json.loads(await ws.recv())["type"]
                except InvalidStatus as exc:
                    results[origin] = exc.response.status_code
            await task
            return results

        self.assertEqual(asyncio.run(scenario()), {"http://localhost:3000": 403,
                                                   "http://localhost:5180": "hello",
                                                   "http://lab.example:9000": "hello"})


class LedTest(unittest.TestCase):
    INST = {"distance": "distance_sensor", "led": "neopixel"}

    def test_validate_led(self):
        self.assertIsNone(b.validate_command({"type": "led", "r": 0, "g": 128, "b": 255}))
        for bad in ({"type": "led", "r": 256, "g": 0, "b": 0}, {"type": "led", "r": -1, "g": 0, "b": 0},
                    {"type": "led", "r": 1.5, "g": 0, "b": 0}, {"type": "led", "r": True, "g": 0, "b": 0},
                    {"type": "led", "r": "9", "g": 0, "b": 0}, {"type": "led", "r": 1, "g": 2}):
            self.assertIsNotNone(b.validate_command(bad), bad)

    def test_led_action_fills_any_colour(self):
        self.assertEqual(b.led_action(12, 200, 7, self.INST), ("led_fill", {"r": 12, "g": 200, "b": 7}))
        self.assertEqual(b.led_action(0, 0, 0, self.INST), ("led_clear", ""))
        self.assertIsNone(b.led_action(1, 2, 3, {"distance": "distance_sensor"}))

    def test_gate_allows_twenty_a_second_and_keeps_the_last_colour(self):
        now = [100.0]
        g = b.LedGate(20.0, lambda: now[0])
        self.assertEqual(g.offer((1, 1, 1)), ((1, 1, 1), 0.0))
        send, wait = g.offer((2, 2, 2))
        self.assertIsNone(send)
        self.assertAlmostEqual(wait, 0.05)
        self.assertIsNone(g.offer((3, 3, 3))[0])
        now[0] += 0.02
        self.assertEqual(g.release()[0], None)
        now[0] += 0.04
        self.assertEqual(g.release()[0], (3, 3, 3))
        self.assertEqual(g.release()[0], None)
        sent = 0
        for i in range(200):  # 1 s at 200 commands a second
            now[0] += 0.005
            if g.offer((i % 256, 0, 0))[0] is not None:
                sent += 1
        self.assertLessEqual(sent, 21)

    def _bridge(self, can_act):
        class Fake(b.Source):
            def __init__(self):
                super().__init__(lambda a: None, lambda s, d: None)
                self.can_act = can_act
                self.sent = []

            def send_action(self, key, value, timeout=2.0):
                self.sent.append((key, value))
                return {"ok": True}

        args = b.build_parser().parse_args(["--module", "neopixel:led:1"])
        bridge = b.Bridge(args, REGISTRY)
        bridge.source = Fake()
        return bridge

    def test_bridge_throttles_and_ends_on_last_colour(self):
        bridge = self._bridge(True)

        async def scenario():
            bridge.loop = asyncio.get_running_loop()
            c = b.Client(None, asyncio.Queue())
            for i in range(1, 11):
                await bridge._led(c, (i * 10, 0, 0))
            await asyncio.sleep(0.2)
            return c

        c = asyncio.run(scenario())
        sent = bridge.source.sent
        self.assertEqual(sent[0], ("led_fill", {"r": 10, "g": 0, "b": 0}))
        self.assertEqual(sent[-1], ("led_fill", {"r": 100, "g": 0, "b": 0}))
        self.assertEqual(len(sent), 2)
        self.assertTrue(c.queue.empty())

    def test_led_is_a_no_op_with_a_clear_reply_when_it_cannot_act(self):
        bridge = self._bridge(False)

        async def scenario():
            c = b.Client(None, asyncio.Queue())
            await bridge._led(c, (1, 2, 3))
            await bridge._led(c, (4, 5, 6))  # second reply inside a second is suppressed
            return c

        c = asyncio.run(scenario())
        self.assertEqual(bridge.source.sent, [])
        self.assertEqual(c.queue.qsize(), 1)
        self.assertIn("led ignored", json.loads(c.queue.get_nowait())["message"])

    def test_no_light_module_replies_and_sends_nothing(self):
        bridge = self._bridge(True)
        bridge.resolver.instances.clear()

        async def scenario():
            c = b.Client(None, asyncio.Queue())
            await bridge._led(c, (1, 2, 3))
            return c

        c = asyncio.run(scenario())
        self.assertEqual(bridge.source.sent, [])
        self.assertIn("no light module", json.loads(c.queue.get_nowait())["message"])


FIXTURES = b.REPO / "fixtures" / "labbase"


class LabbaseDecodeTest(unittest.TestCase):
    """Shared with packages/runtime/src/labbase.test.ts: both decoders must give the fixture's values."""

    def test_fixture_cases(self):
        for case in json.loads((FIXTURES / "decode.json").read_text(encoding="utf-8")):
            dec = b.LabbaseDecoder()
            for line, expected in zip(case["lines"], case["expect"]):
                if line["key"] == "s":
                    got = dec.decode_sensor(line["value"], b.OUT_OF_RANGE_MM)
                else:
                    one = dec.decode_zones(line["value"], 8, 8, b.OUT_OF_RANGE_MM)
                    got = [one] if one else []
                with self.subTest(case=case["name"], line=line["value"][-1]):
                    self.assertEqual([o.channel for o in got], [e["channel"] for e in expected])
                    for o, e in zip(got, expected):
                        self.assertEqual(o.quality, e["quality"])
                        self.assertAlmostEqual(o.t, e["t"], places=6)
                        if isinstance(e["value"], list):
                            for x, y in zip(o.value, e["value"]):
                                self.assertAlmostEqual(x, y, places=6)
                        elif isinstance(e["value"], float):
                            self.assertAlmostEqual(o.value, e["value"], places=6)
                        else:
                            self.assertEqual(o.value, e["value"])

    def test_values_follow_the_registry_definitions(self):
        dec = b.LabbaseDecoder()
        v = [200, 0.0, 0.0, -1.0, 1.5, 0, 0, 3, 0, 0, 0, 0, 0, 5000, 4100]
        got = {o.channel: o.value for o in dec.decode_sensor(v, b.OUT_OF_RANGE_MM)}
        self.assertAlmostEqual(got["imu.tilt"], 180.0)  # face down
        self.assertEqual(got["imu.gyro"], [1.5, 0, 0])
        self.assertEqual(got["labbase.raw"], v)


class LabbaseFxTest(unittest.TestCase):
    def test_fixture_grammar(self):
        for case in json.loads((FIXTURES / "fx.json").read_text(encoding="utf-8")):
            with self.subTest(case["name"]):
                self.assertEqual(b.fx_error(case["value"]) is None, case["ok"], b.fx_error(case["value"]))

    def test_validate_command_rejects_whole_command(self):
        self.assertIsNone(b.validate_command({"type": "fx", "value": "z1;m100"}))
        self.assertIn("m999", b.validate_command({"type": "fx", "value": "z1;m999"}))
        self.assertIsNotNone(b.validate_command({"type": "fx"}))
        self.assertIsNotNone(b.validate_command({"type": "fx", "value": 5}))

    def test_merge_fixture_cases(self):
        """Shared with packages/runtime/src/labbase.test.ts: the newest state token of each kind, every event."""
        for case in json.loads((FIXTURES / "merge.json").read_text(encoding="utf-8")):
            with self.subTest(case["name"]):
                self.assertEqual(b.fx_merge(case["pending"], case["next"]), case["out"])

    def test_longest_fx_value_fills_the_firmware_line_exactly(self):
        try:
            from atech.runtime import encode_action
            from atech.runtime.models import Action
        except ImportError:
            self.skipTest("the Atech SDK is not installed")
        longest = next(c["value"] for c in json.loads((FIXTURES / "fx.json").read_text(encoding="utf-8"))
                       if c["ok"] and len(c["value"]) == b.FX_MAX_CHARS)
        line = encode_action(Action(key="fx", value=longest))
        self.assertEqual(len(line), b.FIRMWARE_LINE_MAX + 1)  # the line, then its newline


class LabbaseStationTest(unittest.TestCase):
    def _bridge(self, *argv, can_act=True):
        class Fake(b.Source):
            def __init__(self):
                super().__init__(lambda a: None, lambda s, d: None)
                self.can_act = can_act
                self.sent = []
                self.gate = None

            def send_action(self, key, value, timeout=2.0):
                self.sent.append((key, value))
                if self.gate is not None:
                    self.gate.wait(2)
                return {"ok": True}

        bridge = b.Bridge(b.build_parser().parse_args(list(argv)), REGISTRY)
        bridge.source = Fake()
        return bridge

    def test_firmware_name_places_the_composed_modules(self):
        bridge = self._bridge("--firmware-name", "labbase")
        inst = bridge.resolver.instances
        self.assertEqual(inst["led"], "neopixel")
        self.assertEqual(inst["knob"], "rotary_encoder")
        bridge._refresh_profile(announce=False)
        mods = {m["instance"]: m for m in bridge.profile["modules"]}
        self.assertEqual(mods["knob"]["ports"], [1, 2])
        self.assertEqual(mods["labbase"]["moduleId"], "labbase")

    def test_boot_report_with_the_whole_composition_is_recognised(self):
        bridge = self._bridge()
        boot = [{"instance": i, "module": m, "ok": True} for i, m in
                (("knob", "rotary_encoder"), ("scr", "st7735_tft"), ("dist", "distance_sensor"), ("imu", "icm40608"),
                 ("led", "neopixel"), ("mot", "dc_motor"), ("b1", "button"), ("b2", "button"), ("spk", "speaker"))]
        bridge.loop = None
        bridge.normalizer = b.Normalizer(REGISTRY, bridge.resolver, "st", "physical-live")
        bridge._boot({"modules": boot[:4]})  # part of it is not labbase
        self.assertFalse(bridge.resolver.has_module("labbase"))
        bridge._boot({"modules": boot})
        self.assertTrue(bridge.resolver.has_module("labbase"))

    def test_s_and_z_lines_become_the_channels_the_experiences_read(self):
        bridge = self._bridge("--firmware-name", "labbase")
        n = b.Normalizer(REGISTRY, bridge.resolver, "st", "physical-live")
        s = n.normalize(arrival(event("s", [90, 0, 0, 1, 0, 0, 0, 4, 1, 1, 0, 0, 0, 2000])))
        self.assertEqual({x["channelId"] for x in s},
                         {"labbase.raw", "tof.min_distance", "imu.accel", "imu.gyro", "imu.pitch", "imu.roll",
                          "imu.tilt", "knob.position", "button.pressed", "button2.pressed"})
        self.assertTrue(all(x["clockDomain"] == "device-monotonic" and x["t"] == 2.0 for x in s))
        self.assertEqual({x["channelId"]: x["unit"] for x in s}["imu.accel"], "g0")
        z = n.normalize(arrival(event("z", [0] * 63 + [700])))
        self.assertEqual(z[0]["channelId"], "tof.zones")
        self.assertEqual(z[0]["value"]["values"][63], 700)
        self.assertIsNone(z[0]["value"]["values"][0])

    def test_without_labbase_the_same_lines_are_ignored(self):
        n, _ = normalizer()
        self.assertEqual(n.normalize(arrival(event("s", [90, 0, 0, 1, 0, 0, 0, 4, 1, 1, 0, 0, 0, 2000]))), [])
        self.assertEqual(n.normalize(arrival(event("z", [0] * 64))), [])

    def test_led_works_on_labbase(self):
        bridge = self._bridge("--firmware-name", "labbase")
        self.assertEqual(b.led_action(1, 2, 3, bridge.resolver.instances), ("led_fill", {"r": 1, "g": 2, "b": 3}))

    def test_fx_goes_to_the_board_only_on_labbase(self):
        for argv, forwarded in ((("--firmware-name", "labbase"), True), (("--module", "neopixel:led:7"), False)):
            bridge = self._bridge(*argv)

            async def scenario():
                bridge.loop = asyncio.get_running_loop()
                c = b.Client(None, asyncio.Queue())
                await bridge._fx(c, "m100;t440,100")
                return c

            c = asyncio.run(scenario())
            self.assertEqual(bridge.source.sent, [("fx", "m100;t440,100")] if forwarded else [])
            if not forwarded:
                self.assertIn("not running the labbase firmware", json.loads(c.queue.get_nowait())["message"])

    def test_fx_keeps_one_in_flight_and_merges_the_ones_waiting(self):
        bridge = self._bridge("--firmware-name", "labbase")
        bridge.source.gate = threading.Event()

        async def scenario():
            bridge.loop = asyncio.get_running_loop()
            c = b.Client(None, asyncio.Queue())
            first = asyncio.create_task(bridge._fx(c, "m10"))
            await asyncio.sleep(0.05)
            await bridge._fx(c, "m20;t440,50")
            await bridge._fx(c, "m30")
            self.assertEqual(bridge.source.sent, [("fx", "m10")])
            bridge.source.gate.set()
            await first

        asyncio.run(scenario())
        self.assertEqual(bridge.source.sent, [("fx", "m10"), ("fx", "t440,50;m30")])

    def test_fx_is_read_only_on_rehearsal_sources(self):
        bridge = self._bridge("--firmware-name", "labbase", can_act=False)

        async def scenario():
            bridge.loop = asyncio.get_running_loop()
            await bridge._fx(b.Client(None, asyncio.Queue()), "z1")

        asyncio.run(scenario())
        self.assertEqual(bridge.source.sent, [])


class CourseSimulateTest(unittest.TestCase):
    EXPECTED = {"tof.min_distance", "tof.zones", "imu.pitch", "imu.roll", "imu.tilt", "mic.level",
                "climate.temperature", "co2.ppm", "soil.moisture", "knob.position", "button.pressed"}

    def test_course_values_are_plausible_over_a_minute(self):
        series = {}
        for i in range(0, 6000):
            for k, v in b.course_values(i / 100.0).items():
                series.setdefault(k, []).append(v)
        self.assertEqual(set(series) | {"tof.zones"}, self.EXPECTED)
        lo_hi = {k: (min(v), max(v)) for k, v in series.items()}
        self.assertTrue(lo_hi["tof.min_distance"][0] < 160 and lo_hi["tof.min_distance"][1] > 440)
        self.assertTrue(lo_hi["imu.roll"][0] < 1 and 85 < lo_hi["imu.roll"][1] <= 90)
        self.assertTrue(0 <= lo_hi["imu.tilt"][0] and lo_hi["imu.tilt"][1] <= 180)
        self.assertTrue(22 <= lo_hi["climate.temperature"][0] and 30 < lo_hi["climate.temperature"][1] <= 34)
        self.assertTrue(lo_hi["co2.ppm"][0] < 450 and lo_hi["co2.ppm"][1] > 1200)
        self.assertTrue(0 <= lo_hi["soil.moisture"][0] and lo_hi["soil.moisture"][1] <= 100)
        self.assertTrue(lo_hi["knob.position"][0] <= -7 and lo_hi["knob.position"][1] >= 7)
        self.assertEqual(set(series["button.pressed"]), {0.0, 1.0})

    def test_every_course_channel_arrives_labelled_synthetic(self):
        from websockets.asyncio.client import connect

        args = b.build_parser().parse_args(["--simulate", "--ws-port", "0", "--duration", "3"])
        args.source = "simulate"
        args.module = list(b.COURSE_MODULES)
        bridge = b.Bridge(args, REGISTRY)

        async def scenario():
            task = asyncio.create_task(bridge.run())
            while not hasattr(bridge, "ws_port"):
                await asyncio.sleep(0.01)
            msgs = []
            async with connect(f"ws://127.0.0.1:{bridge.ws_port}") as ws:
                try:
                    async with asyncio.timeout(2.5):
                        async for m in ws:
                            msgs.append(json.loads(m))
                except TimeoutError:
                    pass
            await task
            return msgs

        msgs = asyncio.run(scenario())
        samples = [s for m in msgs if m["type"] == "samples" for s in m["samples"]]
        self.assertEqual({s["channelId"] for s in samples}, self.EXPECTED)
        self.assertTrue(all(s["source"] == "synthetic-fixture" and s["clockDomain"] == "fixture"
                            and s["raw"]["synthetic"] is True for s in samples))
        statuses = [m for m in msgs if m["type"] == "status"]
        self.assertTrue(any("synthetic" in m.get("detail", "") for m in statuses))

    def test_tof_only_flag_keeps_the_original_stream(self):
        got = []
        src = b.SimulateSource(50.0, 1, got.append, lambda s, d: None)
        src.start()
        time.sleep(0.2)
        src.stop()
        self.assertEqual({a.packet["payload"]["key"] for a in got}, {"tof_zones", "tof_min_distance"})


class EndToEndTest(unittest.TestCase):
    def test_replay_to_websocket(self):
        from websockets.asyncio.client import connect

        rows = [{"host_t": i * 0.05, "seq": i, "packet": event("distance_min_distance", 100 + i, unit="mm")} for i in range(20)]
        rows.insert(0, {"host_t": 0.0, "seq": 0, "packet": {"type": "boot", "payload": {"reset_reason": "POWERON", "modules": [{"instance": "distance", "module": "distance_sensor", "ok": True}]}}})
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "rec.ndjson"
            path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
            args = b.build_parser().parse_args(["--source", "replay", "--file", str(path), "--ws-port", "0", "--duration", "3"])
            bridge = b.Bridge(args, REGISTRY)

            async def scenario():
                task = asyncio.create_task(bridge.run())
                while not hasattr(bridge, "ws_port"):
                    await asyncio.sleep(0.01)
                msgs = []
                async with connect(f"ws://127.0.0.1:{bridge.ws_port}") as ws:
                    await ws.send(json.dumps({"type": "start", "runId": "r1", "channels": ["tof.min_distance"]}))
                    try:
                        async with asyncio.timeout(2.5):
                            async for m in ws:
                                msgs.append(json.loads(m))
                    except TimeoutError:
                        pass
                await task
                return msgs

            msgs = asyncio.run(scenario())
        samples = [s for m in msgs if m["type"] == "samples" for s in m["samples"]]
        self.assertEqual(msgs[0]["type"], "hello")
        self.assertEqual([s["value"] for s in samples], [100 + i for i in range(20)])
        self.assertTrue(all(s["runId"] == "r1" and s["source"] == "physical-recorded" for s in samples))
        hellos = [m for m in msgs if m["type"] == "hello" and m["station"]]
        self.assertEqual(hellos[-1]["station"]["modules"][0]["instance"], "distance")


if __name__ == "__main__":
    unittest.main()
