"""Bounded saved controls, independently interpreted without executing FL code."""
import math
import struct


def _ints(payload, count, version):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != count * 4:
        return None
    try:
        raw = list(struct.unpack('<' + str(count) + 'i', payload))
    except (struct.error, BufferError, ValueError):
        return None
    return raw if raw[0] == version else None


def decode_fruity_compressor(payload):
    raw = _ints(payload, 9, 3)
    if raw is None:
        legacy = _ints(payload, 8, 2)
        if legacy is None:
            return None
        # SaveRestore 0x6BD9A0 reads the same six controls + legacy flag.
        # v2 has no external detector selector: the loader explicitly sets 0.
        raw = legacy + [0]
    bounds = [(-600, 0), (4, 300), (-300, 300), (0, 4000), (1, 4000), (0, 7), (0, 1), (0, 125)]
    if any(not lo <= v <= hi for v, (lo, hi) in zip(raw[1:], bounds)):
        return None
    # An external detector is never silently replaced by the main stereo input.
    if raw[8] != 0:
        return None
    mode = raw[6]
    return dict(type='fruityCompressor', raw=raw, sourceVersion=raw[0], thresholdDb=raw[1] / 10,
                ratio=raw[2] / 10, makeupDb=raw[3] / 10,
                attackSeconds=raw[4] / 10000, releaseSeconds=raw[5] / 1000,
                kneeDb=[0, 6, 7, 15][mode % 4], compressorMode=mode,
                stereoLinked=True, legacyAttack=bool(raw[7]), sidechainInput=0,
                implementationStatus='partial', approximate=True,
                limitations=['Saved controls decoded; independent peak detector, soft knee and release behavior; native PCM parity unmeasured.'])


DELAY3_BOUNDS = [(0, 6000), (0, 3), (0, 1), (0, 1), (0, 768),
                 (0, 6000), (0, 1000), (0, 6000), (0, 6000), (0, 6000),
                 (0, 6000), (0, 6000), (0, 6000), (0, 1), (0, 6000),
                 (0, 3), (0, 6000), (0, 6000), (0, 6000), (0, 6000),
                 (0, 6000), (0, 60000), (0, 6000), (0, 6000),
                 (-3000, 3000), (0, 6000)]


def decode_delay3(payload):
    raw = _ints(payload, 27, 1)
    if raw is None:
        return None
    p = raw[1:]
    if any(not lo <= v <= hi for v, (lo, hi) in zip(p, DELAY3_BOUNDS)):
        return None
    # A legacy raw time0 normalizes just below0. Native round-to-enum still
    # selects the first time tick. Preserve the raw carrier; execute tick1.
    return dict(type='delay3', raw=raw, inputGain=p[0] / 6000,
                delayMode=p[1], tempoSync=bool(p[2]), keepPitch=bool(p[3]),
                delayBeats=max(1,p[4]) / 192, delayTimeControl=max(0,p[4] - 1) / 767,
                timeRight=p[5] / 6000, timeSmooth=p[6] / 1000,
                spread=p[7] / 6000, modulationRate=p[8] / 6000 * .99,
                modulationSeconds=(p[9] / 6000) ** 2 * .1,
                cutoffModulation=p[10] / 12000, saturationMode=p[13],
                feedback=p[14] / 6000 * 1.25, filterMode=p[15],
                cutoffControl=p[16] / 6000, resonance=p[17] / 6000,
                distortion=p[18] / 6000, hardness=p[19] / 6000,
                symmetry=p[20] / 6000, diffusionAmount=p[11]/6000, diffusionSpread=p[12]/6000,
                rateReductionControl=p[21]/60000, bitReductionControl=p[22]/6000,wetGain=p[23] / 6000,
                tone=p[24] / 3000, dryGain=p[25] / 6000,
                implementationStatus='partial', approximate=True,
                limitations=['Independent delay, all-pass diffusion, sample hold and bit quantization; native PCM parity unmeasured.',
                             'Filter and stereo routing remain approximate. Native Hardness curve, Keep Pitch and time Smoothing processing are not implemented; time/tempo automation remains unbound.'])


def decode_fruity_phaser(payload):
    raw = _ints(payload, 10, 1)
    bounds = [(0, 5000), (0, 1000), (0, 1000), (0, 1024), (0, 1024),
              (0, 22), (0, 1000), (0, 1024), (0, 5000)]
    if raw is None or any(not lo <= v <= hi for v, (lo, hi) in zip(raw[1:], bounds)):
        return None
    p = raw[1:]
    return dict(type='fruityPhaser', raw=raw,
                rateHz=(10 if p[3] / 1024 > .5 else 2) * math.expm1(4 * p[0] / 5000) / math.expm1(4),
                minDepth=p[1] / 1000, maxDepth=p[2] / 1000,
                stereoPhase=p[4] / 1024 / 2, stages=max(3, min(23, p[5] + 1)),
                feedback=p[6] / 1000, dryMix=p[7] / 1024, outputGain=p[8] / 5000,
                implementationStatus='partial', approximate=True,
                limitations=['Decoded controls and independent cascaded all-pass DSP; native LFO interpolation, reset phase and PCM parity unmeasured.'])
