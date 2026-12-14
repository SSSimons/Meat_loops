"""Bounded, independent reader for saved Sytrus state.

This reads data, never loads a plugin or executes FL Studio code. The framing is
derived from retained REA observations of SaveRestore and articulation writers;
see research/sytrus_20261018/format. Rendering is a separate independent model.
"""
from __future__ import annotations

import hashlib
import math
import struct
import zlib

MAX_COMPRESSED_BYTES = 4 * 1024 * 1024
MAX_EXPANDED_BYTES = 2 * 1024 * 1024
MAX_POINTS = 2048
MAX_TOTAL_POINTS = 32768
MAX_TEXT_CHARS = 8192
SUPPORTED_VERSIONS = (23, 24, 25)
# Expanded offsets of the description, after the versioned global fields.
LEGACY_TEXT_OFFSETS = {
    5: 0x433, 6: 0x434, 7: 0x435, 12: 0x45b, 13: 0x45c,
    14: 0x469, 15: 0x46d, 17: 0x46d, 18: 0x470, 19: 0x471, 22: 0x471,
}


class SytrusDecodeError(ValueError):
    """Malformed or unsupported saved-state data, with no partial execution."""


class _Reader:
    def __init__(self, data, legacy=False):
        self.data, self.pos, self.points = data, 0, 0
        self.legacy = legacy

    def take(self, count):
        if count < 0 or self.pos + count > len(self.data):
            raise SytrusDecodeError('Truncated Sytrus state.')
        value = self.data[self.pos:self.pos + count]
        self.pos += count
        return value

    def unpack(self, fmt):
        return struct.unpack(fmt, self.take(struct.calcsize(fmt)))

    def graph(self):
        offset = self.pos
        kind, version, count = self.unpack('<III')
        versions = (0, 1, 2, 3) if self.legacy else (3,)
        if kind not in (1, 2, 3, 6) or version not in versions:
            raise SytrusDecodeError('Unsupported Sytrus graph profile.')
        self.points += count
        if count > MAX_POINTS or self.points > MAX_TOTAL_POINTS:
            raise SytrusDecodeError('Sytrus graph point limit exceeded.')
        record = '<ddf' if version >= 2 else '<dff' if kind == 6 else '<fff'
        if version:
            record += 'I'
        points, position, last_value = [], 0.0, 0.0
        for _ in range(count):
            delta, value, tension, *flags = self.unpack(record)
            # Old single-precision maps can encode a rounded endpoint just
            # below its preceding point. Keep coincident points ordered.
            if version < 2 and -1e-7 <= delta < 0:
                delta = 0.0
            if self.legacy and not math.isfinite(value):
                value = last_value
            if (not all(math.isfinite(x) for x in (delta, value, tension))
                    or delta < 0 or delta > 1e6 or abs(value) > 1e6
                    or abs(tension) > 1.001):
                raise SytrusDecodeError('Invalid Sytrus graph point.')
            position += delta
            last_value = value
            if position > 1e6:
                raise SytrusDecodeError('Sytrus graph duration limit exceeded.')
            points.append(dict(delta=delta, position=position, value=value,
                               tension=tension, sourceFlags=flags[0] if flags else 0))
        trailer = list(self.unpack('<5i'))
        return dict(sourceOffset=offset, kind=kind, version=version,
                    points=points, trailer=trailer, enabled=bool(trailer[1]))

    def articulation(self):
        offset = self.pos
        version, base, scale, speed = self.unpack('<Ifff')
        versions = (0, 1, 2, 3) if self.legacy else (3,)
        if version not in versions or not all(math.isfinite(x) and abs(x) <= 1e6
                                  for x in (base, scale, speed)):
            raise SytrusDecodeError('Unsupported Sytrus articulation profile.')
        envelope = self.graph()
        envelope_controls = list(self.unpack('<4i'))
        lfo = self.graph()
        lfo_controls = list(self.unpack('<5i' if version >= 3 else '<4i'))
        maps = [self.graph() for _ in range(6)]
        return dict(sourceOffset=offset, version=version, baseRaw=base,
                    scaleRaw=scale, speedRaw=speed, envelope=envelope,
                    envelopeControlsRaw=envelope_controls, lfo=lfo,
                    lfoControlsRaw=lfo_controls,
                    mappings=dict(zip(('key', 'velocity', 'modX', 'modY',
                                       'random', 'unison'), maps)))


def _inflate(payload):
    if not isinstance(payload, bytes) or not 6 <= len(payload) <= MAX_COMPRESSED_BYTES:
        raise SytrusDecodeError('Invalid Sytrus state size.')
    header, = struct.unpack_from('<I', payload)
    container_version, version = header & 65535, header >> 16
    if version == 0 and (container_version in LEGACY_TEXT_OFFSETS or container_version == 23):
        version = container_version
    elif container_version != 3 or version not in SUPPORTED_VERSIONS:
        raise SytrusDecodeError('Unsupported Sytrus state version.')
    inflater = zlib.decompressobj()
    try:
        expanded = inflater.decompress(payload[4:], MAX_EXPANDED_BYTES + 1)
    except zlib.error as exc:
        raise SytrusDecodeError('Invalid Sytrus zlib stream.') from exc
    if len(expanded) > MAX_EXPANDED_BYTES or inflater.unconsumed_tail:
        raise SytrusDecodeError('Expanded Sytrus state exceeds limit.')
    if not inflater.eof or inflater.unused_data:
        raise SytrusDecodeError('Truncated or trailing Sytrus zlib data.')
    return version, expanded


def _oscillator(reader, version):
    if version < 8:
        raw = reader.take(0xe7)
        ratio, offset_hz = struct.unpack_from('<2i', raw)
        phase, = struct.unpack_from('<i', raw, 220)
        harmonics = _spectrum(raw, 8, 24)
        phases = _spectrum(raw, 104, 24)
        modifiers = raw[200:220] + raw[224:231] + b'\0'
    else:
        count = 128 if version < 17 else 256
        raw = reader.take(12 + count * 8 + 28)
        ratio, offset_hz, phase = struct.unpack_from('<3i', raw)
        harmonics = _spectrum(raw, 12, count)
        phases = _spectrum(raw, 12 + count * 4, count)
        modifiers = raw[-28:]
    if not all(math.isfinite(x) and abs(x) <= 1e6 for x in harmonics + phases):
        raise SytrusDecodeError('Invalid Sytrus harmonic spectrum.')
    if not 0 <= ratio <= 1_280_000 or abs(offset_hz) > 100_000_000:
        raise SytrusDecodeError('Sytrus oscillator frequency exceeds limit.')
    return dict(ratioRaw=ratio, offsetRaw=offset_hz, phaseRaw=phase, harmonics=harmonics,
                harmonicPhasesRaw=phases, modifiersRaw=list(modifiers))


def _spectrum(raw, offset, count):
    return list(struct.unpack_from(f'<{count}f', raw, offset)) + [0.0] * (256 - count)


def _parse(payload):
    version, expanded = _inflate(payload)
    legacy = version in LEGACY_TEXT_OFFSETS
    reader = _Reader(expanded, legacy=legacy)
    prefix = reader.take(LEGACY_TEXT_OFFSETS.get(version, 0x471))
    if legacy:
        # Pre-v23 descriptions are length-prefixed RTF. Keep the original bytes
        # in the saved plugin payload without sending the markup to the UI.
        text_length, = reader.unpack('<I')
        if text_length > 64 * 1024:
            raise SytrusDecodeError('Sytrus description exceeds limit.')
        reader.take(text_length)
        description = ''
    else:
        text_length = reader.take(1)[0]
        if text_length == 255:
            text_length, = reader.unpack('<I')
        if text_length > MAX_TEXT_CHARS:
            raise SytrusDecodeError('Sytrus text exceeds limit.')
        try:
            description = reader.take(text_length * 2).decode('utf-16-le')
        except UnicodeDecodeError as exc:
            raise SytrusDecodeError('Invalid Sytrus preset text.') from exc
    cells = []
    for index in range(10):
        offset = reader.pos
        common = list(reader.unpack('<10i'))
        cell = dict(index=index, sourceOffset=offset, commonRaw=common)
        if index < 6:
            cell['oscillator'] = _oscillator(reader, version)
            articulation_count = 6
        elif index < 9:
            filter_raw = reader.take(0x29 if version < 9 else 0x30)
            cell['filterRaw'] = list(struct.unpack('<12i', filter_raw.ljust(0x30, b'\0')))
            cell['waveshaper'] = reader.graph()
            cell['waveshaperBipolarRaw'] = reader.take(1)[0] if version >= 12 else 0
            articulation_count = 8
        else:
            articulation_count = 2
        cell['articulations'] = [reader.articulation()
                                 for _ in range(articulation_count)]
        cells.append(cell)
    trailer = reader.take((version >= 24) + (version >= 25))
    if reader.pos != len(expanded):
        raise SytrusDecodeError('Unrecognized trailing Sytrus state fields.')
    matrices = [
        [list(struct.unpack_from('<9i', prefix, 12 + kind * 324 + row * 36))
         for row in range(9)] for kind in range(2)
    ]
    return dict(version=version, expandedBytes=len(expanded),
                expandedSha256=hashlib.sha256(expanded).hexdigest(),
                sourceSha256=hashlib.sha256(payload).hexdigest(),
                description=description, globalRaw=list(struct.unpack_from('<3i', prefix)),
                filterClockRaw=struct.unpack_from('<2i', prefix, 0x304) if not legacy else None,
                envelopeDecayRaw=(struct.unpack_from('<i', prefix, 0x298)[0],
                                  struct.unpack_from('<i', prefix, 0x2a8)[0]),
                envelopeTrackingRaw=prefix[0x3cf] if version >= 18 else 0,
                unisonRaw=struct.unpack_from('<7i', prefix, 0x2b4),
                unisonOscOnly=bool(prefix[0x3c6]),
                unisonModeRaw=prefix[0x3d1] if version >= 19 else 0,
                matrixMutedRaw=list(prefix[0x320:0x3c2]),
                matricesRaw=dict(fm=matrices[0], rm=matrices[1]),
                cells=cells, trailerRaw=list(trailer), pointCount=reader.points)


def _gain(raw, denominator=256):
    """Observed saved-control transfer; bounded independently of native DSP."""
    if abs(raw) > denominator * 4:
        raise SytrusDecodeError('Sytrus gain control exceeds supported range.')
    return math.copysign(math.expm1(abs(raw) / denominator * math.log(11)) / 10, raw)


def _trim_spectrum(values):
    end = len(values)
    while end > 1 and abs(values[end - 1]) < 1e-12:
        end -= 1
    return values[:end]


def _unison(state):
    voices, pan, gain, pitch, sub, phase, envelope = state['unisonRaw']
    if (state['unisonModeRaw'] != 2 or state['unisonOscOnly'] or sub or envelope
            or not 2 <= voices <= 9 or not 0 <= pitch <= 256
            or not all(0 <= value <= 128 for value in (pan, gain, phase))):
        return None
    return dict(mode=2, voices=voices, panSpread=pan / 128,
                phaseSpread=phase / 128, gainMix=gain / 128,
                detuneCents=math.expm1(math.log(41) * pitch / 256) * 1.875)


def _filter_waveshaper(cell):
    if not cell['filterRaw'][10] & 0xff:
        return None
    graph, common = cell['waveshaper'], cell['commonRaw']
    polarity = cell['waveshaperBipolarRaw']
    points = graph['points']
    if (polarity not in (0, 1) or not 0 <= common[7] <= 640
            or not 0 <= common[8] <= 128 or not 2 <= len(points) <= 1024
            or points[0]['position'] != 0 or points[-1]['position'] != 1):
        return None
    return dict(
        bipolar=bool(polarity), preGain=common[7] / 128, mix=common[8] / 128,
        interpolate=True,
        points=[dict(x=point['position'], y=point['value'], tension=point['tension'],
                     sourceFlags=point['sourceFlags']) for point in points],
    )


def _envelope(articulation, from_legacy_state=False, center=0, master_decay=None):
    """Independent timed approximation; raw graph remains in the source state.

    The supported free-running graph starts in decay and holds its final point.
    Timings with attack points, release segments, loops or tracking stay approximate.
    """
    graph = articulation['envelope']
    if not graph['enabled'] or not graph['points']:
        return None
    controls = articulation['envelopeControlsRaw']
    flags, _, attack_marker, loop_start, sustain_marker = graph['trailer']
    seconds_per_unit = 1.0
    if (master_decay is not None and 1 <= master_decay <= 256 and 1 <= controls[1] <= 256
            and flags == 0 and attack_marker == loop_start == -1
            and sustain_marker == len(graph['points']) - 1
            and all((p['sourceFlags'] & 0x00ffffff) in (0, 1) for p in graph['points'])):
        # Native clock advances two graph units per second, with both decay knobs linear around 128.
        seconds_per_unit = controls[1] * master_decay / (2 * 128**2)
    # In v3 the low byte selects the curve. The high byte is a cached
    # direction/linear marker, recomputed from tension during preparation.
    curves = {0: 'singleExponential', 1: 'symmetricExponential'}
    points = [dict(time=min(120, p['position'] * seconds_per_unit),
                   value=articulation['baseRaw'] + (p['value'] - center) * articulation['scaleRaw'],
                   tension=p['tension'],
                   **({'curve': curves[p['sourceFlags'] & 0xff]}
                      if not from_legacy_state and graph['version'] == 3 and p['tension']
                      and (p['sourceFlags'] & 0x00ffffff) in curves else {})) for p in graph['points'][:128]]
    start, end = graph['trailer'][2:4]
    # In the older sequencer presets the saved back-jump index precedes the
    # end marker. The independent evaluator needs both to keep the pattern
    # moving while the key is held.
    if from_legacy_state and graph['trailer'][0] & 1:
        first, last = graph['trailer'][3:5]
        if 0 <= first < last < len(points) and points[first]['time'] < points[last]['time']:
            start, end = first, last
    valid_loop = 0 <= start < end < len(points)
    return dict(enabled=True, points=points, release=.008,
                sustainIndex=end if 0 <= end < len(points) else -1,
                loopStart=start if valid_loop else -1,
                loopEnd=end if valid_loop else -1,
                sourceControlsRaw=controls, approximate=True)


def _linear_cutoff_map(graph):
    """Read the signed offset around neutral .5 for supported map segments."""
    points = graph['points']
    if (not 1 <= len(points) <= 128
            or all(p['value'] == .5 for p in points)
            or any(not (0 <= p['position'] <= 1.000001 and 0 <= p['value'] <= 1) for p in points)
            or any(p['sourceFlags'] >> 24 != 2 and (p['sourceFlags'] & 0xffff or p['tension'])
                   for p in points[1:])):
        return None
    return [[min(1, p['position']), p['value'] - .5] for p in points]


def _make_patch(state):
    """Map established controls into an independent, explicitly partial engine."""
    matrices = state['matricesRaw']
    muted = state['matrixMutedRaw']
    from_legacy_state = state['version'] in LEGACY_TEXT_OFFSETS
    volume_decay, filter_decay = (state['envelopeDecayRaw'] if
        not from_legacy_state and not state['envelopeTrackingRaw'] and not state['unisonRaw'][6]
        else (None, None))
    if abs(state['globalRaw'][2]) > 256:
        raise SytrusDecodeError('Sytrus transpose exceeds supported range.')

    def matrix(kind, row, column):
        return (0 if muted[kind * 81 + row * 9 + column]
                else matrices[('fm', 'rm')[kind]][row][column])

    operators = []
    for cell in state['cells'][:6]:
        oscillator, common = cell['oscillator'], cell['commonRaw']
        if abs(common[0]) > 65536 or abs(common[1]) > 2048:
            raise SytrusDecodeError('Sytrus operator control exceeds supported range.')
        modifiers = bytes(oscillator['modifiersRaw'])
        shape, amplitude_shape, phase_shape, sine_shape = struct.unpack_from('<4i', modifiers)
        wave_controls = {}
        # Modern operator +0x863 adds the running sample clock at note-on.
        if state['version'] >= 23 and modifiers[23] == 1:
            wave_controls['freeRunningPhase'] = True
        if (state['version'] >= 17 and shape in (0, 256)
                and not (phase_shape or sine_shape or any(modifiers[20:23]))):
            if shape == 256:
                wave_controls['oscillatorShape'] = 'descendingSaw'
            if 0 < abs(amplitude_shape) <= 128:
                wave_controls['amplitudeShapeRaw'] = amplitude_shape
        operators.append(dict(
            enabled=True, ratio=oscillator['ratioRaw'] / 10000,
            offsetHz=oscillator['offsetRaw'] / 100,
            phase=common[0] / 256, level=common[1] / 256,
            pan=matrix(0, cell['index'], 6) / 256,
            waveform='harmonics', harmonics=_trim_spectrum(oscillator['harmonics']),
            harmonicPhases=_trim_spectrum(oscillator['harmonicPhasesRaw']),
            envelope=_envelope(cell['articulations'][1], from_legacy_state, master_decay=volume_decay)
                     or dict(enabled=False, release=.008),
            sourceControls=dict(pitchEnvelopeRangeRaw=common[2],
                                waveformModifiersRaw=oscillator['modifiersRaw']),
            **wave_controls,
        ))
    # The operator block is stored destination-row, source-column. The Meat Loops
    # patch graph stores edge coefficients source-first; its phase unit is rad.
    fm = [[_gain(matrix(0, destination, source))
           * (35 / 128 if source == destination else 4)
           for destination in range(6)] for source in range(6)]
    rm = [[_gain(matrix(1, destination, source))
           for destination in range(6)] for source in range(6)]
    filter_routes = [[0.0] * 3 for _ in range(3)]
    filters = []
    for index, cell in enumerate(state['cells'][6:9]):
        common = cell['commonRaw']
        if index < 2:
            filter_routes[index][index + 1] = _gain(common[9])
        # These normalized controls are authoritative; the independent biquad
        # response and Hz/Q calibration are explicitly approximate until a
        # native response measurement is available.
        cutoff_normalized = common[2] / 256
        resonance_normalized = common[3] / 256
        family = cell['filterRaw'][11]
        # Index order established by the native short/long filter-label tables
        # and runtime branch 12=phaser. Distinct native LP/HP models use an
        # independent biquad approximation; unsupported shelf modes bypass.
        filter_type = {0:'lowpass', 1:'lowpass', 2:'highpass', 3:'lowpass',
                       4:'bandpass', 5:'notch', 6:'highpass', 7:'allpass',
                       11:'lowpass', 12:'phaser'}.get(family, 'bypass')
        cutoff = max(20, min(20000, 20 * 1000 ** max(0, min(1, cutoff_normalized * 2))))
        resonance = max(.1, min(30, .707 + resonance_normalized * 12))
        cutoff_mode = 'normalized'
        if family == 6:
            # Vanilla HP uses a 44.1 kHz reference and a separate resonance law.
            cutoff_mode = 'vanillaHighpass'
            cutoff = 44100 * (.0001 + min(.6001, (1501 ** max(0, min(2, cutoff_normalized)) - 1)
                                          * .00039993334212340415))
            resonance = .1 + (2001 ** max(0, min(1, resonance_normalized)) - 1) * .02495
        order = max(1, min(5, common[0]))
        stages = (order if order <= 3 else order - 2)
        cutoff_articulation = cell['articulations'][2]
        cutoff_maps = {name: points for name in ('key', 'velocity')
                       if (points := _linear_cutoff_map(cutoff_articulation['mappings'][name])) is not None}
        filters.append(dict(
            enabled=common[0] != 0, type=filter_type, stages=stages,
            cutoff=cutoff, resonance=resonance,
            level=1.0, pan=matrix(0, index + 6, 6) / 256,
            cutoffMode=cutoff_mode, cutoffNormalized=cutoff_normalized,
            cutoffEnvelope=_envelope(cutoff_articulation, from_legacy_state, center=.5, master_decay=filter_decay),
            cutoffEnvelopeAmount=1,
            levelEnvelope=_envelope(cell['articulations'][1], from_legacy_state, master_decay=volume_decay),
            levelEnvelopeBeforeFilter=True,
            phaserOrder=order + (5 if cell['filterRaw'][0] & 0x100 else 0),
            phaserFeedback=max(-.95, min(.95, resonance_normalized)),
            inputs=[_gain(matrix(0, index + 6, source)) for source in range(6)],
            output=_gain(matrix(0, index + 6, 8)),
            sourceControls=dict(typeRaw=cell['filterRaw'][11], orderRaw=common[0], cutoffRaw=common[2],
                                resonanceRaw=common[3],
                                cutoffNormalized=cutoff_normalized,
                                resonanceNormalized=resonance_normalized,
                                waveshaperDriveRaw=common[7],
                                waveshaperMixRaw=common[8]),
            approximate=True,
        ))
        if cutoff_maps:
            filters[-1]['cutoffMaps'] = cutoff_maps
        wave_shaper = _filter_waveshaper(cell)
        if wave_shaper is not None:
            filters[-1]['waveShaper'] = wave_shaper
        if family == 11:
            filters[-1]['mango'] = dict(
                drive=max(0, min(1, common[4] / 128)),
                resonance=max(0, min(1, resonance_normalized)),
                forceOversampling=bool(cell['filterRaw'][0] & 0xff),
                normalizeFeedback=bool(cell['filterRaw'][0] & 0xff00),
                spread=order >= 4,
            )
    outputs = [_gain(matrix(0, index, 8)) for index in range(6)]
    fx_send_fallback = False
    if not any(outputs) and not any(band['output'] for band in filters):
        # An FX-only preset still has an audible route. Keep the saved send
        # levels and render that bus dry until the internal rack is supported.
        sends = [_gain(matrix(0, index, 7)) for index in range(9)]
        fx_send_fallback = any(sends)
        if fx_send_fallback:
            outputs = sends[:6]
            for band, send in zip(filters, sends[6:]):
                band['output'] = send
    master = dict(gain=_gain(state['globalRaw'][0], 128), pan=0,
                  transpose=state['globalRaw'][2])
    # Sytrus 0x8629d0 selects one of two host profiles. Only adopt a
    # host-independent interval when both saved selectors agree.
    clock = state.get('filterClockRaw')
    if clock in ((0, 0), (1, 1)):
        master['filterFrames44100'] = (96, 8)[clock[0]]
    unison = _unison(state)
    if unison is not None:
        master['unison'] = unison
    return dict(
        schema='vital-sytrus-patch-v1', version=1, operators=operators,
        fm=fm, rm=rm, fmDepthScale=math.tau,
        outputs=outputs, fxSendFallback=fx_send_fallback,
        filters=filters, filterRoutes=filter_routes, routingMode='sytrus',
        master=master,
        calibration=dict(pitch=True, levels=True, routing=True,
                         fmPhaseScale=True, harmonicPhaseUnits=False,
                         filters=False, articulations=False),
    )


def decode_sytrus(payload: bytes, *, include_raw=False) -> dict | None:
    """Decode a supported state or return None for an unrecognized/invalid blob.

    Callers must retain the original opaque state. Full framing coverage does
    not imply bit-identical synthesis or that every decoded mapping is played.
    """
    try:
        state = _parse(payload)
        patch = _make_patch(state)
    except (SytrusDecodeError, struct.error, OverflowError):
        return None
    active_envelopes = sum(art['envelope']['enabled'] for cell in state['cells']
                           for art in cell['articulations'])
    active_lfos = sum(art['lfo']['enabled'] for cell in state['cells']
                     for art in cell['articulations'])
    result = dict(
        schema='vital-sytrus-state-v1', status='partial', version=state['version'],
        patch=patch,
        summary=dict(sourceSha256=state['sourceSha256'],
                     expandedSha256=state['expandedSha256'],
                     expandedBytes=state['expandedBytes'],
                     operators=6, filters=3, graphPoints=state['pointCount'],
                     activeEnvelopes=active_envelopes, activeLfos=active_lfos),
        diagnostics=[
            'independent-fm-engine-phase-scale-unverified',
            'independent-filter-response-approximate',
            'waveform-modifiers-mappings-unison-and-internal-effects-partial',
            'envelope-time-curves-and-release-approximate',
        ],
        coverage=dict(container=True, operators=True, matrix=True,
                      articulations=True, filters=True, dspExact=False),
    )
    if active_envelopes or active_lfos:
        result['diagnostics'].append('active-articulations-not-yet-calibrated')
    if patch['fxSendFallback']:
        result['diagnostics'].append('fx-only-route-renders-without-internal-effects')
    if include_raw:
        result['state'] = state
    return result
