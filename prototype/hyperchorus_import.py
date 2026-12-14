"""Hyper Chorus v2 carrier and controls; independent approximate modulation DSP."""
import struct


def decode_hyperchorus(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 52:
        return None
    try:
        version, *raw = struct.unpack('<13i', payload)
        if version != 2 or any(not 0 <= value <= 1000 for value in raw[:6]):
            return None
        if (raw[6] not in (0, 1) or not 7140 <= raw[7] <= 22000
                or not 120 <= raw[8] <= 10900 or any(not 0 <= v <= 1000 for v in raw[9:11])
                or not -120 <= raw[11] <= 120):
            return None
        names = ['delay', 'feedback', 'modRate', 'modAmount', 'movement', 'movementRate']
        result = dict(zip(names, [v / 1000 for v in raw[:6]]))
        result.update(type='hyperchorus', profile='hyperchorus-v2-controls', raw=raw,
                      lines=4 if raw[6] == 0 else 8, lowPassHz=raw[7], highPassHz=raw[8],
                      mix=raw[9]/1000, phaseDifference=raw[10]/1000,
                      visualGainRaw=raw[11], implementationStatus='partial', approximate=True,
                      limitations=['Independent chorus topology and delay/rate laws; original Hyper Chorus PCM parity is not established.',
                                   'Saved physical pass-filter frequencies and normalized controls are decoded; native embedded DSP is not loaded.'])
        return result
    except (ValueError, struct.error, BufferError):
        return None
