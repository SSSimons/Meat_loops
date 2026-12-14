"""PanOMatic pan-LFO profile; static gain profiles remain in patcher_effect_import."""
import math
import struct


def decode_panomatic(payload):
    if len(payload) != 24:
        return None
    raw = list(struct.unpack('<6i', payload))
    pan, volume, shape, mode, amount, speed = raw
    if not (0 <= pan <= 256 and 0 <= volume <= 512 and shape == 0
            and mode == 1 and 0 <= amount <= 128 and 0 <= speed < 65536):
        return None
    s = 65536 - speed
    # Static period law at the 44.1 kHz reference. Preserve physical seconds
    # across sample rates; original host block-clock calibration is unverified.
    period = math.expm1(math.log(50001) * s / 65536) * s * 2048 / 44100
    hz = 44100 / max(1, round(period))
    return dict(type='panomatic', raw=raw, pan=(pan - 128) / 128,
                gain=1 if volume == 256 else 12 if volume == 512 else math.expm1(math.log(11) * volume / 256) / 10,
                lfoAmount=amount / 128, lfoRateHz=hz, lfoShape='sine', lfoMode='pan',
                approximate=True, implementationStatus='partial',
                fidelity='decoded-pan-lfo-independent-sample-clock',
                limitations=['Native block-rate LFO clock, phase and smoothing are not PCM-matched.'])
