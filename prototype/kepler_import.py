"""Read the supported single-oscillator Kepler-1 state in FLP/FST."""
import math
import struct


# Static control calibration at knob positions 0, .1, …, 1. Times are
# physical seconds (attack to peak, decay/release to one tenth of the gap).
_ATTACK = (.003, .004, .013, .05, .128, .243, .401, .7, 1.3, 2.403, 3.049)
_DECAY = (.0015, .0027, .043, .141, .328, .651, 1.144, 2.053, 3.956, 8.466, 10.124)
_RELEASE = (.001, .002, .02, .112, .321, .572, 1.063, 1.964, 3.38, 6.91, 10.967)
_CUTOFF_LOG_HZ = (2, 2.459432, 3.321928, 4.321928, 5.683696, 6.954196,
                  8.543032, 10.47167, 12.38802, 15.16349, 15.60964)
_FILTER_OCTAVES = (0, .389398, 1.681164, 2.887913, 4.016843, 5.039211,
                   6.068635, 7.287973, 8.475396, 8.956633, 8.972286)
_MIX = (0, .01, .02, .05, .09, .14, .23, .46, .68, .92, 1)
_LFO_RATE_LOG = (7.44222, 5.80735, 4.34988, 3.65635, 3.11306, 2.67119,
                 2.04629, 1.30933, .85148, .28379, 0)
_LFO_DELAY = (0, .229, .447, .547, .833, 1, 2.074, 4.775, 5.612, 6.774, 6.706)
_ARP_SYNC_TICKS = (96, 72, 64, 48, 36, 32, 24, 18, 16, 12, 9, 8, 6)
_ARP_SECONDS = (.811, .754, .575, .410, .211, .144, .102, .077, .053, .030, .021)


def _at(values, control):
    position = control * 10
    index = min(9, int(position))
    return values[index] + (position-index)*(values[index+1]-values[index])


def decode_kepler_state(data):
    if not isinstance(data, bytes) or not 178 <= len(data) <= 189:
        return None
    if (struct.unpack_from('<4I', data) != (0, len(data)-12, 0, 9)
            or data[16:25] != b'Kepler-1\0'):
        return None
    version, count = struct.unpack_from('<II', data, 25)
    if version not in (2, 3, 4) or count not in (34, 36):
        return None
    trailer_size = 9 if version == 2 else 12
    offset = 33 + count*4
    if len(data) != offset+trailer_size:
        return None
    values = struct.unpack_from(f'<{count}f', data, 33)
    quantize, velocity, sub_phase = struct.unpack_from('<Bff', data, offset)
    if not all(math.isfinite(x) and 0 <= x <= 1 for x in (*values, velocity, sub_phase)):
        return None
    # Hold, synced LFO with active modulation, and envelope PWM are partial.
    if (quantize > 1 or (version > 2 and any(data[offset+9:]))
            or values[9] >= .5 or values[31] >= .5 or values[23] != 0
            or values[6] >= .5 and values[8] < .5):
        return None
    pulse, saw, sub = (values[i] >= .5 for i in (13, 14, 15))
    if not (pulse or saw or sub or values[17] > 0):
        return None
    pwm_source = min(2, int(values[12]*3.001))
    if pulse and pwm_source == 2:
        return None
    pwm_depth = .432*values[11] if pulse and pwm_source == 0 and values[8] < .5 else 0
    volume = values[33]
    patch = dict(
        schema='vital-kepler-patch-v1', sourceVersion=version, rawControls=list(values),
        transpose=(int(values[32]*2+.5)-1)*12,
        saw=saw, pulse=pulse, pulseWidth=.458 - (.432*values[11] if pwm_source == 1 else 0),
        pwmDepth=pwm_depth, lfoHz=21.73913*2**-_at(_LFO_RATE_LOG, values[5]),
        lfoDelay=_at(_LFO_DELAY, values[7]),
        sub=_at(_MIX, values[16])*1.1111112 if sub else 0,
        subPhase=0 if sub_phase >= .5 else .25,
        noise=_at(_MIX, values[17]) if values[17] else 0,
        highpassHz=20+2680*values[18]**1.6,
        cutoffHz=max(5, min(30000, 2**_at(_CUTOFF_LOG_HZ, values[19]))),
        resonance=values[20], keyTrack=values[24],
        filterOctaves=_at(_FILTER_OCTAVES, values[22])*(1 if values[21] < .5 else -1),
        envelope=dict(attack=_at(_ATTACK, values[26]), decay=_at(_DECAY, values[27]),
                      sustain=values[28], release=_at(_RELEASE, values[29])),
        gateVca=values[25] >= .5, velocityAmount=velocity,
        gain=abs(((.32754314-1.3922914*volume)*volume-.34967893)*volume),
        chorusMode=int(values[30]*3+.5),
    )
    if values[0] >= .5:
        sync = values[4] >= .5
        interval = _ARP_SYNC_TICKS[int(values[3]*12+.5)]/96 if sync else _at(_ARP_SECONDS, values[3])
        mode = 'up' if values[1] < .333 else 'up-down' if values[1] < .666 else 'down'
        patch['arpeggiator'] = dict(sync=sync, interval=interval, mode=mode,
                                    octaves=1 << int(values[2]*2+.5), quantize=sync and bool(quantize))
    return patch
