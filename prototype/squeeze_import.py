"""Read Fruity Squeeze v0 controls using the saved normalized parameter scales."""
import struct

FILTERS = ('lowpass', 'highpass', 'bandpass', 'notch', 'peak')


def decode_squeeze(data):
    if len(data) != 52:
        return None
    version, *raw = struct.unpack('<13i', data)
    limits = (160, 128, 32768, 1, 4, 65536, 65536, 1, 3, 44100, 44100, 65536)
    if version != 0 or any(not 0 <= value <= limit for value, limit in zip(raw, limits)):
        return None
    gain, mix, square, enabled, mode, resonance, cutoff, post, relation, impact, preserve, amount = raw
    impact = (impact, preserve, min(44100, preserve * 2), preserve // 2)[relation]
    duration = lambda value: (44101 ** (value / 44100) - 1) / 44100
    return dict(type='fruitySqueeze', version=version, raw=raw,
                outputGain=gain / 127, mix=mix / 128, steps=32768 ** (1 - square / 32768),
                filterEnabled=bool(enabled), filterType=FILTERS[mode], filterPost=bool(post),
                cutoff=cutoff / 65536, resonance=resonance / 65536,
                impactSeconds=duration(impact), preserveSeconds=duration(preserve), punchAmount=amount / 65536,
                implementationStatus='partial',
                limitations=['Independent stereo Squarize, Puncher and dual-step state-variable filter; '
                             'native rounding and Puncher fraction transitions are approximated.'])
