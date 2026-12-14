"""Independent decoding of statically verified Patcher utility profiles.

The Patcher primitives handle centered, LFO-disabled PanOMatic, scalar
Stereo Shaper and centered delay-free Stereo Enhancer. The stereo DSP
decoder below also handles Enhancer states with an LR delay.
See research/patcher_20261022/stereo/FINDINGS.md for static evidence.
"""
import math
import struct


def _volume_gain(raw):
    return 1.0 if raw == 256 else 12.0 if raw == 512 else math.expm1(math.log(11) * raw / 256) / 10


def decode_patcher_effect(name, payload):
    if name == 'Fruity PanOMatic' and len(payload) == 24:
        raw = list(struct.unpack('<6i', payload))
        pan, volume, shape, mode, amount, speed = raw
        if not (pan == 128 and 0 <= volume <= 512 and shape in (0, 1, 2)
                and mode == 0 and 0 <= amount <= 256 and 0 <= speed <= 65536):
            return None
        gain = _volume_gain(volume)
        return dict(type='patcherGain', gain=gain, raw=raw,
                    staticOnly=True, controlEvaluation=False,
                    fidelity='decoded-centered-pan-lfo-off-static-gain')
    if name == 'Fruity Stereo Shaper' and len(payload) == 36:
        version, *raw = struct.unpack('<9i', payload)
        # All observed Stroll Patcher states have equal main-channel gains,
        # no cross-feed, delay, phase filter or external sidechain output.
        if (version != 0 or raw[0] != 0 or raw[3] != 0 or raw[1] != raw[2]
                or not -25600 <= raw[1] <= 25600 or raw[4:] != [0, 0, 0, 1]):
            return None
        x = raw[1] / 12800
        gain = math.copysign(math.expm1(math.log(3) * abs(x)) / 2, x)
        return dict(type='patcherGain', gain=gain, raw=raw, version=version,
                    staticOnly=True, controlEvaluation=False,
                    fidelity='decoded-scalar-stereo-shaper-static-gain')
    if name == 'Fruity Stereo Enhancer' and len(payload) == 24:
        raw = list(struct.unpack('<6i', payload))
        pan, volume, separation, delay, delay_side, phase = raw
        if not (pan == 0 and 0 <= volume <= 512 and -128 <= separation <= 128
                and delay == 0 and delay_side in (0, 1) and phase == 0):
            return None
        gain = _volume_gain(volume)
        s = separation / 128
        main = gain * (1 - .5 * s)
        cross = main * s
        return dict(type='stereoMatrix', matrix=[main, cross, cross, main], raw=raw,
                    staticOnly=True, controlEvaluation=False,
                    fidelity='decoded-centered-no-delay-stereo-enhancer-matrix')
    return None


def _float32(value):
    return struct.unpack('<f', struct.pack('<f', value))[0]


def decode_stereo_enhancer(payload):
    if len(payload) != 24:
        return None
    raw = list(struct.unpack('<6i', payload))
    pan, volume, separation, delay, order, polarity = raw
    if not (abs(pan) <= 128 and 0 <= volume <= 512 and abs(separation) <= 128
            and abs(delay) <= 512 and order in (0, 1) and polarity in (0, 1, 2)):
        return None
    exponent = _float32(_float32(math.log(11)) * (volume / 256))
    gain = 1.0 if volume == 256 else _float32(math.expm1(exponent) * _float32(.1))
    sep = separation / 128
    main = _float32(gain * (1 - .5 * sep))
    cross = _float32(main * sep)
    balance = pan / 128
    left = (1 - max(0, balance)) * (-1 if polarity == 1 else 1)
    right = (1 + min(0, balance)) * (-1 if polarity == 2 else 1)
    delay_units = _float32(_float32(math.expm1(math.log(1001) * abs(delay) / 512)) * 50)
    return dict(type='stereoEnhancer', raw=raw,
                matrix=[_float32(main * left), _float32(cross * left), _float32(cross * right), _float32(main * right)],
                delaySeconds=delay_units / 100000, delayChannel=int(delay > 0), postMatrix=bool(order),
                implementationStatus='partial', approximate=True,
                fidelity='decoded-stereo-enhancer-matrix-and-lr-delay',
                limitations=['Static matrix and channel delay; native parameter smoothing and PCM parity are unverified.'])
