"""Observed Chorus/Flanger controls; independent modulation DSP only.

Static saved-state/setter/resource evidence is recorded in modulation/FINDINGS.
Unknown wave/crossover profiles are kept unsupported rather than guessed.
"""
import math
import struct


def _warp(x, k):
    return (k + 1) * x / (k * x + 1)


def decode_patcher_modulation(name, payload):
    if name == 'Fruity Flanger':
        bounds = [1024, 5000, 5000, 360, 5000, 1024, 100, 1024, 1024, 5000, 5000, 5000]
    elif name == 'Fruity Chorus':
        bounds = [1024, 5000, 1024, 5000, 5000, 5000, 1024, 1024, 1024, 100, 5000, 1024]
    else:
        return None
    if len(payload) == 48:
        # The older mixer carrier holds the same knobs as normalized floats.
        normalized = struct.unpack('<12f', payload)
        if any(value != 0 and not 1e-8 <= value <= 1 for value in normalized):
            return None
        version = 0
        raw = [round(value * upper) for value, upper in zip(normalized, bounds)]
    elif len(payload) == 52:
        version, *raw = struct.unpack('<13i', payload)
        if version != 1:
            return None
    else:
        return None
    if any(not 0 <= x <= m for x, m in zip(raw, bounds)):
        return None
    if name == 'Fruity Flanger':
        if raw[5] != 0:
            return None
        return dict(type='patcherModulation', algorithm='flanger', raw=raw, version=version,
                    delaySeconds=.02 * _warp(raw[0] / 1024, -.8),
                    depthSeconds=.02 * _warp(raw[1] / 5000, -.8),
                    ratesHz=[5 * _warp(raw[2] / 5000, -.9)],
                    stereoPhase=raw[3] / 360,
                    damping=1 - raw[4] / 5000,
                    feedback=.98 * raw[6] / 100 * (-1 if raw[7] > 512 else 1),
                    dryGain=raw[9] / 5000,
                    wetGain=raw[10] / 5000 * (-1 if raw[8] > 512 else 1),
                    crossGain=raw[11] / 5000 * (-1 if raw[8] > 512 else 1),
                    fidelity='decoded-controls-independent-fractional-delay-lfo',
                    lfoNativeLaw=False, interpolationNativeLaw=False,
                    implementationStatus='partial', approximate=True)
    wet_only = raw[11] > 256
    legacy = wet_only and not any(raw[6:10])
    profile = dict(type='patcherModulation', algorithm='chorus', raw=raw, version=version,
                delaySeconds=(.05 + 29.95 * raw[0] / 1024) / 1000,
                depthSeconds=.005 * raw[1] / 5000,
                ratesHz=[5 * (v / 5000) ** 2 for v in raw[3:6]],
                stereoPhase=((raw[2] * 2 - 1) % 4096) / 4096,
                damping=1, feedback=0, dryGain=0 if wet_only else .7,
                wetGain=.42, crossGain=0,
                voiceGainBasis='static-native-input-0.7-times-output-0.6',
                lfoNativeLaw=False, interpolationNativeLaw=False,
                fidelity='decoded-controls-independent-fractional-delay-lfo',
                implementationStatus='partial', approximate=True,
                limitations=['Native Chorus wave tables, interpolation and crossover are not reproduced; independent sine voices.'])
    if not legacy:
        # Saved selectors are normalized before the native truncation/threshold.
        # Cross Type selects the wet input band in mixed mode.
        cutoff_hz = 440 * math.pow(2, (127 * raw[10] / 5000 - 69) / 12)
        profile.update(chorusWaveforms=[3 * value // 1024 for value in raw[6:9]],
                       chorusCrossover='full' if wet_only else 'lowpass' if raw[9] > 25 else 'highpass',
                       chorusCutoffHz=cutoff_hz,
                       limitations=['Independent Chorus LFO shapes and crossover; native interpolation, phase and PCM parity are unverified.'])
    return profile
