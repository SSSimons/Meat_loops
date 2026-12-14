"""Bounded Reeverb 2 state decoding and independent reverb parameter mapping.

Native framing/scales were established statically with REA. The browser uses an
independent FDN, so recovered controls do not imply identical impulse responses.
"""
from __future__ import annotations

import math
import struct


def _bound(value, low, high):
    return max(low, min(high, value))


def _gain(raw, divisor):
    if raw == divisor:
        return 1.0
    return min(12, math.expm1(_bound(raw / divisor, 0, 2) * math.log(11)) / 10)


def decode_legacy_reeverb(payload):
    """Read the original normalized Reeverb state with the neutral color."""
    if len(payload) != 40:
        return None
    raw = struct.unpack('<10f', payload)
    if any(value != 0 and not 1e-8 <= value <= 1 for value in raw) or round(raw[5] * 4) != 2:
        return None
    low_cut = round(19 + raw[0] * 2981)
    high_cut = round(5 + raw[1] * 216)
    damping = round(5 + raw[7] * 216)
    return dict(
        type='reeverb2', predelay=round(raw[2] * 250) / 1000, predelayTempo=False,
        size=round(1 + raw[3] * 99) / 100, diffusion=round(raw[4] * 100) / 100,
        decay=round(1 + raw[6] * 199) / 10, lowCut=low_cut if low_cut > 19 else 0,
        highCut=high_cut * 100 if high_cut < 221 else 0,
        damping=damping * 100 if damping < 221 else 0,
        bassMultiplier=1, bassCrossover=500, stereo=0, dry=raw[8], early=0, wetLevel=raw[9],
        modulation=0, modSpeed=0, side=False, raw=dict(normalized=list(raw), color='flat'),
        implementationStatus='partial',
        fidelity='decoded-legacy-reeverb-controls-independent-fdn',
        limitations=['Independent reverb topology and gain curve; replaces the legacy Flat color with an uncolored FDN.'],
    )


def decode_reverb(payload: bytes, bpm: float = 120) -> dict | None:
    """Read modern, versioned legacy, and original unversioned Reeverb 2 states."""
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) not in (53, 58, 66):
        return None
    version = struct.unpack_from('<I', payload)[0]
    if len(payload) == 53 and version < 10000:
        # The native reader rewinds its first word and reads 52 parameter
        # bytes plus the tempo byte. MID is the default in this carrier.
        values = list(struct.unpack_from('<13i', payload))
        if any(not lo <= value <= hi for value, (lo, hi) in zip(values, (
            (0, 9999), (0, 221), (0, 7680), (0, 100), (0, 100), (0, 200),
            (0, 221), (0, 200), (0, 22000), (-64, 64), (0, 256), (0, 512), (0, 512),
        ))):
            return None
        version, flags = 0, [payload[-1], 0]
    else:
        if (version, len(payload)) not in ((10001, 66), (10000, 58)):
            return None
        count = 15 if version == 10001 else 13
        values = list(struct.unpack_from(f'<{count}i', payload, 4))
        flags = list(payload[4 + count * 4:])
    if any(v not in (0, 1) for v in flags):
        return None
    if version < 10001:
        values += [684, 0]
    raw = values
    bpm = float(bpm) if isinstance(bpm, (int, float)) and math.isfinite(bpm) and bpm > 0 else 120
    tempo = bool(flags[0])
    predelay = raw[2] * .3125 / bpm if tempo else raw[2] / 384
    result = {
        'type': 'reeverb2', 'decay': _bound(raw[5] * .1, .05, 20),
        'predelay': _bound(predelay, 0, 2), 'predelayTempo': tempo,
        'predelayBeats': _bound(raw[2] / 192, 0, 64) if tempo else None,
        'size': _bound(raw[3] / 100, 0, 1), 'diffusion': _bound(raw[4] / 100, 0, 1),
        'lowCut': 0 if raw[0] <= 19 else _bound(raw[0], 20, 20000),
        'highCut': 0 if raw[1] >= 221 else _bound(raw[1] * 100, 200, 22000),
        'damping': 0 if raw[6] >= 221 else _bound(raw[6] * 100, 100, 22000),
        'bassMultiplier': _bound(raw[7] / 100, .2, 2), 'bassCrossover': _bound(raw[8], 20, 20000),
        'stereo': _bound(raw[9] / 64, -1, 1), 'dry': _gain(raw[10], 128),
        'early': _gain(raw[11], 256), 'wetLevel': _gain(raw[12], 256),
        # The wrapper-to-shared-DSP bridge establishes ID13 as rate and ID14
        # as depth. Both are normalized controls, not milliseconds or hertz.
        'modulation': _bound(raw[14] / 2048, 0, 1), 'modSpeed': _bound(raw[13] / 2048, 0, 1),
        'side': bool(flags[1]),
        'raw': {'version': version, 'parameters': values, 'tempo': flags[0], 'side': flags[1]},
        'fidelity': {
            'status': 'partial', 'parametersDecoded': True, 'nativeDSP': False,
            'algorithm': 'independent-eight-line-fdn-v2',
            'controlRevision': 2,
            'limitations': ['Independent delay topology and diffusion; original impulse response not reproduced.',
                            'Modulation control units and stereo law recovered; independent FDN modulation locations and delay topology differ.',
                            'Predelay is capped at two seconds; bass multiplier at two.'],
        },
    }
    return result
