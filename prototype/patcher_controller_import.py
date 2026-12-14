"""Bounded XYZ v3 target-curve reader; never loads original plugin code.

Static entry points and curve law evidence: research/patcher_dynamic_20261022/.
Hardware sources and unobserved curve types are explicitly unsupported. Native
slew/transient behavior is not claimed by the steady target mapping metadata.
"""
import math
import struct


def decode_patcher_controller(name, payload):
    if name != 'Fruity X-Y-Z Controller' or not 56 <= len(payload) <= 256 * 1024:
        return None
    try:
        version, *raw = struct.unpack_from('<12i', payload)
        if version != 3 or any(not 0 <= v <= 65536 for v in raw[:3]):
            return None
        if any(not 0 <= v <= 4096 for v in raw[3:]) or raw[9:] != [0, 0]:
            return None
        ui_flags, ui_mode = struct.unpack_from('<2I', payload, 48)
        at, total, axes = 56, 0, []

        def graph():
            nonlocal at, total
            kind, graph_version, count = struct.unpack_from('<3I', payload, at)
            at += 12
            if kind != 3 or graph_version != 3 or not 2 <= count <= 1024:
                raise ValueError('Unsupported XYZ graph profile')
            total += count
            if total > 4096:
                raise ValueError('XYZ point budget exceeded')
            points, x = [], 0.0
            for _ in range(count):
                delta, y, tension, flags = struct.unpack_from('<ddfI', payload, at)
                at += 24
                if (not all(math.isfinite(v) for v in (delta, y, tension))
                        or not 0 <= delta <= 1 or not 0 <= y <= 1
                        or not -1 <= tension <= 1 or flags & 0xFFFFFF):
                    raise ValueError('Unsupported XYZ graph point')
                x += delta
                if x > 1.000001:
                    raise ValueError('XYZ domain exceeds normalized input')
                points.append(dict(x=min(x, 1), y=y, tension=tension, sourceFlags=flags))
            trailer = struct.unpack_from('<5i', payload, at)
            at += 20
            if trailer != (0, -1, -1, -1, -1):
                raise ValueError('Unsupported XYZ graph loop markers')
            if points[0]['x'] != 0 or abs(points[-1]['x'] - 1) > .000001:
                raise ValueError('XYZ graph must cover normalized domain')
            return points

        for _ in range(3):
            source, source_flags = struct.unpack_from('<2I', payload, at)
            at += 8
            if source or source_flags:
                return None
            axes.append(dict(inputCurve=graph(), outputCurve=graph(), sourceRaw=source,
                             sourceFlags=source_flags))
        if at != len(payload):
            return None
        return dict(type='xyz', version=3, inputs=[v / 65536 for v in raw[:3]], axes=axes,
                    raw=raw, uiFlags=ui_flags, uiMode=ui_mode,
                    smoothingRaw=raw[3:9], targetCurveLaw='observed-exponential-1000001',
                    transientFidelity='host-smoothing-not-native-slew', nativeTableInterpolation=False)
    except (ValueError, struct.error, OverflowError):
        return None
