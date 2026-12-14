"""Observed Fruity Limiter v6/v7 carriers -> independent dynamics controls.

The byte layout is known; several nonlinear control scales are NOT verified.
Keep that distinction machine-readable and preserve every original byte in the
caller's rawState. This module never loads or executes a proprietary plugin.
"""
import math
import struct


def _db(amplitude):
    return max(-120.0, 20 * math.log10(max(1e-6, amplitude)))


def _amplitude(raw, base=7):
    return 1.0 if raw == 1000 else math.expm1(math.log(base) * raw / 1000) / (base - 1)


def _time_seconds(raw):
    return .002 * math.expm1(math.log(501) * raw / 10000)


def decode_limiter(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload) not in (168,169):
        return None
    raw = list(struct.unpack_from('<37I', payload))
    if (raw[0],len(payload)) not in ((6,168),(7,169)):
        return None
    # The 164-byte body is identical. v7 appends one flags byte; v6 has no
    # trailing byte. Sidechain is an int32 at 164, not a byte-sized selector.
    sidechain=struct.unpack_from('<i',payload,164)[0]
    if not 0<=sidechain<=500:return None
    signed_knee=struct.unpack_from('<i',payload,40)[0]
    inactive_negative_knee=-1000<=signed_knee<0 and raw[11]==0
    if inactive_negative_knee:raw[10]=0
    # Parameter carriers, unlike the spare/UI bank, have bounded integer ranges.
    maxima = {1: 2000, 2: 1000, 3: 2000, 4: 10000, 5: 8, 6: 10000,
              7: 8, 8: 10000, 9: 1000, 10: 1000, 11: 1000,
              12: 10000, 13: 10000, 14: 8, 15: 10000,
              16: 1000, 17: 1000, 18: 10000}
    if any(raw[index] > maximum for index, maximum in maxima.items()):
        return None
    # REA 0x6d4490: exponential gain and inverse compressor slope.
    # 0x6d3dc0/0x6d3eb0: one time law shared by the dynamics controls.
    lookahead=min(.1, _time_seconds(raw[4]))
    return dict(type='sidechainCompressor', threshold=_db(_amplitude(raw[9])),
                ratio=1+.38*math.expm1(math.log(51)*raw[11]/1000), knee=raw[10]*.024,
                attack=_time_seconds(raw[12]), release=max(.001, _time_seconds(raw[13])),
                makeup=_db(_amplitude(raw[1])), ceiling=max(.000001, _amplitude(raw[3])),
                detectorMode='rms', sustain=_time_seconds(raw[15]),
                lookahead=lookahead,
                limiterRelease=max(.001, _time_seconds(raw[6])),
                limiterSustain=max(lookahead, _time_seconds(raw[8])),
                gateFloor=_amplitude(raw[16]), gateThreshold=_db(_amplitude(raw[17])),
                gateRelease=max(.001, _time_seconds(raw[18])),
                saturationThreshold=max(.000001, _amplitude(raw[2], 3)),
                sidechainOrdinal=sidechain, rawDynamics=raw[:10]+[signed_knee]+raw[11:19],
                version=raw[0],sourceFlags=payload[168] if raw[0]==7 else 0,
                inactiveNegativeKnee=inactive_negative_knee,
                sourceCurves=dict(limiterAttack=raw[5], limiterRelease=raw[7], compressor=raw[14]),
                parameterConfidence={
                    'layout': 'observed-v%d-%d-bytes' % (raw[0],len(payload)),
                    'amplitudes': 'exponential-v6-v7',
                    'ratioKneeTimesSustain': 'ratio-and-time-control-law-knee-unverified',
                    'envelopeCurves': 'preserved-raw-not-emulated'},
                fidelity='independent-rms-limiter-gate-decoded-control-scales',
                limitations=['The detector, gain envelope and saturation use independent approximations.',
                             'Lookahead remains bounded to 100 ms in the Meat Loops host.'])
