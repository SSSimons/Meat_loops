"""Bounded, pointer-free Wave Traveller 1000005 state reader.

The x64 writer declares 8 bytes per curve point but writes 60. Read the
observed layout structurally, retaining only musical values, never pointers.
"""
import math
import struct


def decode_wave_traveller(data):
    if not isinstance(data, bytes) or not 28 <= len(data) <= 1024*1024:
        return None
    pos = 0

    def read(fmt):
        nonlocal pos
        size = struct.calcsize(fmt)
        values = struct.unpack_from(fmt, data, pos)
        pos += size
        return values

    def text(length):
        nonlocal pos
        if length > 2048 or pos+length > len(data):
            raise ValueError('Invalid text length')
        value = data[pos:pos+length].decode('utf8')
        pos += length
        if '\0' in value:
            raise ValueError('Embedded NUL')
        return value

    def curve():
        nonlocal pos
        count, = read('<I')
        if not 2 <= count <= 256:
            raise ValueError('Invalid curve length')
        points = []
        for _ in range(count):
            start = pos
            if start+60 > len(data):
                raise ValueError('Truncated point')
            x, y = struct.unpack_from('<ff', data, start+8)
            tension, = struct.unpack_from('<f', data, start+40)
            mode, = struct.unpack_from('<I', data, start+48)
            pos += 60
            if (not all(math.isfinite(v) for v in (x, y, tension)) or
                    not 0 <= x <= 1 or not 0 <= y <= 1 or not 0 <= tension <= 1 or
                    mode not in (1, 2, 6) or points and x <= points[-1]['x']):
                raise ValueError('Unsupported curve')
            points.append(dict(x=x, y=y, mode=mode, tension=tension))
        if points[0]['x'] != 0 or points[-1]['x'] != 1:
            raise ValueError('Incomplete curve')
        return points

    try:
        kind, length, version, selected, path_length = read('<5I')
        if kind != 1000 or version != 1000005 or selected >= 120 or length != 12+path_length:
            return None
        path = text(path_length)
        if not path:
            return None
        patches = []
        for key in range(120):
            kind, length, saved_key = read('<3I')
            steps, speed, attack, release, start, end, mode, label_length = read('<6fiI')
            if (kind != 2000 or saved_key != key or mode not in (0, 1) or
                    not all(math.isfinite(v) for v in (steps, speed, attack, release, start, end)) or
                    not .125 <= steps <= 8 or not .25 <= speed <= 4 or
                    not 0 <= attack <= 10000 or not 0 <= release <= 10000 or
                    not 0 <= start < end <= 1):
                return None
            label = text(label_length)
            gate_count, = read('<I')
            if not 1 <= gate_count <= 256:
                return None
            gates = []
            for _ in range(gate_count):
                enabled, position = read('<If')
                if (enabled & 255) not in (0, 1) or not math.isfinite(position) or not 0 <= position <= 1 or gates and position < gates[-1]['x']:
                    return None
                gates.append(dict(x=position, enabled=bool(enabled & 255)))
            travel, volume = curve(), curve()
            if length != 48+label_length+8*(len(travel)+len(volume)+gate_count):
                return None
            patches.append(dict(key=key, name=label, steps=steps, speed=speed,
                                attackMs=attack, releaseMs=release, start=start, end=end,
                                timeMode='tempo' if mode == 0 else 'absolute',
                                gates=gates, travel=travel, volume=volume))
        if read('<2I') != (3000, 0) or pos != len(data):
            return None
        return dict(version=1, sourceVersion=version, selectedKey=selected,
                    samplePath=path, patches=patches)
    except (ValueError, UnicodeError, struct.error, OverflowError):
        return None
