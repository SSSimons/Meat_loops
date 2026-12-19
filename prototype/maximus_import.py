"""Bounded reader for observed Maximus saved profiles; independent rendering model.

REA observations of SaveRestore 0x83f8f0, controls 0x842480/0x842d70,
curve-table generation 0x846490 and constants 0x852530 establish the framing
and physical transfers. This module never loads or executes a native plugin.
"""
from __future__ import annotations

import hashlib
import math
import struct

MAX_STATE_BYTES = 512 * 1024
MAX_GRAPH_POINTS = 2048
MAX_TOTAL_POINTS = 8192
SUPPORTED_HEADER = 0x000F0003
V14_HEADER = 0x000E0003
PREFIX_BYTES = 0x1FA


class MaximusDecodeError(ValueError):
    pass


def maximus_gain(raw):
    """Native control scale observed in the modern parameter dispatcher."""
    if not isinstance(raw, (int, float)) or not 0 <= raw <= 2000:
        raise MaximusDecodeError('Unsupported gain control range.')
    return math.expm1(raw / 1000 * math.log(7)) / 6


def maximus_time_ms(raw, multiplier=2):
    if not isinstance(raw, (int, float)) or not 0 <= raw <= 10000:
        raise MaximusDecodeError('Unsupported timing control range.')
    return multiplier * math.expm1(raw / 10000 * math.log(501))


def maximus_frequency(raw):
    if not isinstance(raw, (int, float)) or not 0 <= raw <= 65536:
        raise MaximusDecodeError('Unsupported crossover control range.')
    return 30 * (16000 / 30) ** (raw / 65536)


def _db(gain):
    return 20 * math.log10(gain) if gain > 0 else -120


class _Reader:
    def __init__(self, data):
        self.data, self.pos, self.points = data, 0, 0

    def take(self, count):
        if count < 0 or self.pos + count > len(self.data):
            raise MaximusDecodeError('Truncated Maximus state.')
        part = self.data[self.pos:self.pos + count]
        self.pos += count
        return part

    def unpack(self, fmt):
        return struct.unpack(fmt, self.take(struct.calcsize(fmt)))

    def graph(self, expected_version=3):
        offset = self.pos
        kind, version, count = self.unpack('<III')
        if kind != 3 or version != expected_version or not 2 <= count <= MAX_GRAPH_POINTS:
            raise MaximusDecodeError('Unsupported dynamics graph profile.')
        self.points += count
        if self.points > MAX_TOTAL_POINTS:
            raise MaximusDecodeError('Maximus point budget exceeded.')
        points, x = [], 0.0
        for _ in range(count):
            delta, y, tension, flags = self.unpack('<ddfI')
            if (not all(math.isfinite(v) for v in (delta, y, tension))
                    or delta < 0 or delta > 2 or not 0 <= y <= 2
                    or not -1.001 <= tension <= 1.001):
                raise MaximusDecodeError('Invalid dynamics graph point.')
            x += delta
            if x > 2:
                raise MaximusDecodeError('Dynamics graph domain exceeds limit.')
            mode = (flags >> 24) & 0xFF
            points.append(dict(x=x, y=y, tension=tension,
                               mode='linear' if mode == 2 else 'curve',
                               sourceFlags=flags))
        trailer = list(self.unpack('<5i'))
        return dict(offset=offset, kind=kind, version=version,
                    points=points, trailerRaw=trailer)


def _band(raw, graph, name, curve_scale):
    mode, pre, post, separation, saturation, ceiling, attack, release, attack_order, release2, release_order, sustain, detector = raw
    if (mode not in range(4) or not -1000 <= separation <= 1000
            or not -1000 <= saturation <= 1000
            or not 1 <= attack_order <= 8 or not 1 <= release_order <= 8
            or detector not in (0, 1)):
        raise MaximusDecodeError('Unsupported dynamics band controls.')
    return dict(name=name, mode=('on', 'compOff', 'muted', 'off')[mode],
                enabled=mode != 3, muted=mode == 2, compressionEnabled=mode == 0,
                preGainDb=_db(maximus_gain(pre)), postGainDb=_db(maximus_gain(post)),
                stereoSeparation=separation / 1000,
                saturation=saturation / 1000,
                saturationCeiling=maximus_gain(ceiling),
                attackMs=maximus_time_ms(attack),
                releaseMs=maximus_time_ms(release, 4),
                release2Ms=maximus_time_ms(release2, 4),
                sustainMs=maximus_time_ms(sustain),
                attackDefault=attack == 0 and name != 'master',
                releaseDefault=release == 0,
                attackOrder=attack_order, releaseOrder=release_order,
                detectorMode='rms' if detector else 'peak', stereoLink=1,
                detectorWindowMode='max-lookahead-sustain',
                curveSpace='fl-log3', curveScale=curve_scale,
                curve=[dict(p) for p in graph['points']], raw=list(raw))


def decode_maximus(payload):
    """Return a partial portable model, or None for malformed/unknown states.

    Both A/B banks and all eight curves are checked and retained. The active
    saved bank is the first bank; alternate/UI state never selects by filename.
    """
    try:
        if not isinstance(payload, (bytes, bytearray, memoryview)):
            return None
        if len(payload) > MAX_STATE_BYTES:
            return None
        data = bytes(payload)
        if len(data) > MAX_STATE_BYTES or len(data) < 0x21F:
            return None
        reader = _Reader(data)
        header, = reader.unpack('<I')
        legacy = header in (7, 0x000A0003)
        if header not in (V14_HEADER, SUPPORTED_HEADER) and not legacy:
            return None
        version = 7 if header == 7 else header >> 16
        prefix = reader.take(PREFIX_BYTES)
        controls = list(struct.unpack_from('<59i', prefix))
        alternate = list(struct.unpack_from('<59i', prefix, 236))
        # Native SaveRestore admits version7 with the same 506-byte prefix,
        # followed directly by eight v2 graphs. FFT/flags/options were added
        # in versions14/15; do not consume graph bytes as those newer fields.
        if legacy:
            fft_profile, filter_profile, flags, options = 2, 0, 0, []
        else:
            fft_profile, filter_profile = reader.unpack('<2i')
            flags = reader.take(1)[0]
            # v14 ends its option bank at byte 539. Reading a sixth word
            # here would consume the first curve's type.
            options = list(reader.unpack('<5i' if version == 14 else '<6i'))
        graphs = [reader.graph(2 if header == 7 else 3) for _ in range(8)]
        if reader.pos != len(data):
            raise MaximusDecodeError('Unknown trailing Maximus data.')
        # Validate the alternate controls as well; inactive corruption must not
        # leak non-finite or unbounded data into portable project files.
        curve_scale = 1 if flags & 0x40 else .975
        for bank in (controls, alternate):
            maximus_frequency(bank[0])
            maximus_frequency(bank[2])
            maximus_time_ms(bank[4])
            if not -1 <= bank[1] <= 8 or not -1 <= bank[3] <= 8 or not 0 <= bank[5] <= 1000 or not -1 <= bank[6] <= 65536:
                raise MaximusDecodeError('Unsupported global controls.')
            for i, name in enumerate(('low', 'mid', 'high', 'master')):
                _band(bank[7 + i * 13:20 + i * 13], graphs[i * 2], name, curve_scale)
        bands = [_band(controls[7 + i * 13:20 + i * 13], graphs[i * 2], name, curve_scale)
                 for i, name in enumerate(('low', 'mid', 'high', 'master'))]
        lookahead = maximus_time_ms(controls[4])
        # The native master uses its attack-time lookahead. Our own delay lines
        # implement these values literally and report their summed sample count.
        master_lookahead = bands[3]['attackMs'] if bands[3]['compressionEnabled'] else 0
        oversampling_index = struct.unpack_from('<i', prefix, 496)[0]
        if not 0 <= oversampling_index <= 8 or prefix[504] not in (0, 1) or prefix[505] not in (0, 1):
            raise MaximusDecodeError('Unsupported quality/mid-mode selector.')
        diagnostics = [
            'Independent crossover. Compatible v14/v15 three-band 12/12 and 24/24 dB IIR use paired low/high-pass sections. Other profiles and FIR remain approximations.',
            'Independent peak/RMS detectors, ordered attack/release stages, sustain windows and secondary release; native behavior is approximated.',
            'Saturation modes and curve tension approximated; no native reference/null comparison.',
            'Stereo linking/separation approximated. The v14/v15 24/24 dB IIR path blends delayed dry and processed samples per band.',
            'Saved crossover/oversampling options are retained; exact native filter, overshoot and aliasing behavior is not established.',
        ]
        if legacy:
            diagnostics.append('Legacy v7/v10 framing decoded; absent later-version FFT/flag defaults are independent compatibility choices.')
        if lookahead > 100 or master_lookahead > 100:
            diagnostics.append('Independent delay capped at 100 ms per stage; original longer timing remains in raw controls.')
        if oversampling_index > 3:
            diagnostics.append('Independent oversampling capped at 8x; original selector retained.')
        if controls[1] not in (0, 1) or controls[3] not in (0, 1):
            diagnostics.append('Unknown crossover slope retained; independent 12 dB fallback.')
        if prefix[505]:
            diagnostics.append('Alternate native FIR-filter option retained; exact native predicate/response remains unimplemented.')
        return dict(type='maximus', enabled=True, wet=1, sourcePlugin='Maximus',
                    schema='vital-maximus-state-v1', version=version,
                    bands=bands[:3], master=bands[3],
                    crossoverLowHz=maximus_frequency(controls[0]),
                    crossoverHighHz=maximus_frequency(controls[2]),
                    sourceCrossoverLowSlope=controls[1],
                    sourceCrossoverHighSlope=controls[3],
                    sourceLinearPhase=bool(flags & 1),
                    sourceOversamplingIndex=oversampling_index,
                    sourceFirFilter=bool(prefix[505]),
                    crossoverLowSlopeDb=24 if controls[1] == 1 else 12,
                    crossoverHighSlopeDb=24 if controls[3] == 1 else 12,
                    linearPhase=bool(flags & 1),
                    oversampling=min(8, 1 << oversampling_index),
                    masterMidMode=bool(prefix[504]),
                    lookaheadMs=min(100, lookahead),
                    masterLookaheadMs=min(100, master_lookahead),
                    bandMix=controls[5] / 1000,
                    lowCutHz=0 if controls[6] < 0 else 5 * 16 ** (controls[6] / 65536),
                    approximate=True, fidelity='decoded-controls-and-curves-independent-multiband-model',
                    implementation='independent-complementary-multiband-dynamics',
                    raw=dict(controls=controls, alternateControls=alternate,
                             uiBytes=list(prefix[472:]), fftProfile=fft_profile,
                             filterProfile=filter_profile, flags=flags, options=options,
                             graphs=graphs, sourceBytes=len(data),
                             sourceSha256=hashlib.sha256(data).hexdigest()),
                    diagnostics=diagnostics,
                    calibration=dict(framing=True, crossoverFrequency=True,
                                     gainScale=True, timeScale=True,
                                     curveAxes=True, detector=False,
                                     crossoverResponse=False, curveTension=False,
                                     saturation=False, referenceAudio=False))
    except (MaximusDecodeError, ValueError, TypeError, OverflowError, struct.error):
        return None
