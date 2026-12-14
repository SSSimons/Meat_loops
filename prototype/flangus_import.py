"""Bounded Flangus saved controls for the independent, portable DSP.

The saved state contains eight signed little-endian integers, without a
version prefix. No original plugin code is loaded by this decoder.
"""
import math
import struct


FLANGUS_RANGES = ((1, 9), (0, 1024), (0, 1024), (0, 128),
                  (0, 128), (-128, 128), (-128, 128), (-128, 128))


def _signed_gain(raw):
    if abs(raw) == 128:
        return raw / 128
    return math.copysign(math.expm1(math.log(11) * abs(raw) / 128) / 10, raw)


def decode_flangus(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 32:
        return None
    try:
        raw = list(struct.unpack('<8i', payload))
    except (struct.error, BufferError, ValueError):
        return None
    if any(not low <= value <= high for value, (low, high) in zip(raw, FLANGUS_RANGES)):
        return None
    return dict(type='flangus', raw=raw, order=raw[0],
                depth=raw[1] / 1024, speed=raw[2] / 1024,
                delay=raw[3] / 128, spread=raw[4] / 128,
                cross=raw[5] / 128,
                dryGain=_signed_gain(raw[6]), wetGain=_signed_gain(raw[7]),
                implementationStatus='partial', approximate=True,
                fidelity='decoded-controls-independent-multivoice-delay',
                limitations=['Independent Flangus DSP; native PCM parity is not established.'])
