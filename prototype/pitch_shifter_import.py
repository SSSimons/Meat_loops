"""Strict reader for observed Pitch Shifter v7 states; independent DSP only."""
import struct


def decode_pitch_shifter(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 75:
        return None
    try:
        if struct.unpack_from('<i', payload)[0] != 7:
            return None
        p = list(struct.unpack_from('<13i', payload, 4))
        correction, sync, engine, detector, speed, flag_a, flag_b = struct.unpack_from('<iBiiiBB', payload, 56)
        bounds = [(-1200, 1200), (-1200, 1200), (0, 2), (0, 2400), (2000, 15000),
                  (100, 500), (0, 100), (0, 100), (1, 768), (0, 100), (0, 3), (0, 65536), (0, 3)]
        if any(not lo <= value <= hi for value, (lo, hi) in zip(p, bounds)):
            return None
        if sync not in (0, 1) or engine not in (0, 1) or detector not in (0, 1) or speed != 1000 or (flag_a, flag_b) != (1, 1):
            return None
        # The saved states have no delay/feedback, random grains or absolute
        # pitch. Their formant follows shifted pitch, so no separate envelope
        # relocation is necessary. Do not silently approximate other carriers.
        if sync or p[6] or p[7] or p[9] or p[10] or p[12] or correction != 65536 or p[11] != 65536 or p[1] != p[0]:
            return None
        return dict(type='pitchShifter', profile='pitch-shifter-v7-relative-linked-formant',
                    pitchCents=p[0], formantCents=p[1], correction=1,
                    analysisChannel=p[2], mix=p[3] / 2400, durationSeconds=p[4] / 100000,
                    density=p[5] / 100, engine='fft' if engine == 0 else 'granular',
                    detectorQuality=detector, sourceControls=p,
                    sourceTrailer=[correction, sync, engine, detector, speed, flag_a, flag_b],
                    implementationStatus='partial', approximate=True,
                    implementation='independent-phase-vocoder-or-granular-overlap',
                    limitations=['Independent phase vocoder / granular windows, latency, transients and interpolation differ from native DSP.',
                                 'Only relative pitch with matching formant, full correction, zero jitter/randomness and no delay/feedback is admitted.',
                                 'Native detector quality and modulation smoothing are preserved as metadata; not reconstructed.'])
    except (ValueError, struct.error, BufferError):
        return None
