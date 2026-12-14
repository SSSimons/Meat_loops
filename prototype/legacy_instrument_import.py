"""Bounded, independent readers for small parts of legacy instrument states.

Only data owned by the project is read. No native plugin, protected sound bank,
or plugin code is loaded. Unknown profiles stay undecoded.
"""
import math
import struct


def _chunks(data, start=0, end=None, limit=4096):
    end = len(data) if end is None else end
    result = []
    while start < end:
        if len(result) >= limit or end - start < 12:
            raise ValueError('Invalid instrument chunk table')
        kind, length = struct.unpack_from('<IQ', data, start)
        begin = start + 12
        if length > end - begin:
            raise ValueError('Instrument chunk exceeds its container')
        result.append((kind, begin, begin + length))
        start = begin + length
    return result


def _text(data, begin, end, maximum=2048):
    if not 0 < end - begin <= maximum:
        raise ValueError('Invalid instrument string length')
    value = data[begin:end].decode('utf-8', errors='strict')
    if any(ord(c) < 32 for c in value):
        raise ValueError('Invalid instrument string')
    return value


def _directwave_filter(data, parts):
    filters = [(start, end) for tag, start, end in parts if tag == 507]
    if not 1 <= len(filters) <= 2 or any(end - start != 20 for start, end in filters):
        return None
    kind, cutoff, resonance, shape, _ = struct.unpack_from('<I4f', data, filters[0][0])
    # This path handles a single unshaped low-pass in Filter 1. Filter 2 can
    # have a distinct routing, so keep dual-filter zones on the original path.
    if (kind != 1 or shape != 0 or (len(filters) == 2 and
            struct.unpack_from('<I', data, filters[1][0])[0] != 0) or
            not 0 <= cutoff <= 1 or not 0 <= resonance <= 1):
        return None
    matrix = [(start, end) for tag, start, end in parts if tag == 516]
    if len(matrix) > 16 or any(end - start != 8 for start, end in matrix):
        return None
    depths = {'keyDepth': 0.0, 'velocityDepth': 0.0}
    for start, _ in matrix:
        source, target, amount = struct.unpack_from('<HHf', data, start)
        if not 0 <= amount <= 1:
            return None
        if target != 7 or amount == .5:
            continue
        if source not in (1, 2):
            return None
        field = 'keyDepth' if source == 1 else 'velocityDepth'
        depths[field] = max(-1, min(1, depths[field] + (2 * amount - 1) ** 3))
    return dict(cutoffPosition=cutoff, resonance=resonance, **depths)


def _directwave_voice(data, parts, program_gain, midi_mix):
    if program_gain is None or midi_mix is None:
        return None
    matrix = [(start, end) for tag, start, end in parts if tag == 516]
    if len(matrix) > 16 or any(end - start != 8 for start, end in matrix):
        return None
    routes = [struct.unpack_from('<HHf', data, start) for start, _ in matrix]
    # This profile sets voice gain through the normal, full-scale velocity route.
    gain_routes = [(source, amount) for source, target, amount in routes
                   if target == 2 and amount != .5]
    if gain_routes != [(2, 1.0)] or any(target == 3 and amount != .5 for _, target, amount in routes):
        return None
    midi_gain, midi_pan, expression = midi_mix
    return dict(gain=program_gain * midi_gain * expression, pan=midi_pan)


def decode_directwave_zones(data):
    """Read v38 TLV assignments, zone levels, loop bounds and amplitude controls.

    Root keys in the selected project independently agree with all 12 RIFF smpl
    unity-note fields. Time conversion uses a documented independent empirical
    fit, not original DSP. A single low-pass with supported cutoff modulation
    is decoded. Supported velocity-to-gain profiles retain their MIDI mix.
    Other filters, modulation and program processing are partial.
    Returns None for unsupported, truncated or inconsistent states.
    """
    if not isinstance(data, bytes) or not 16 <= len(data) <= 4 * 1024 * 1024:
        return None
    if struct.unpack_from('<I', data)[0] != 38:
        return None
    try:
        programs = []
        chunks = _chunks(data, 4)
        midi_parts = [a for kind, a, b in chunks if kind == 5 and b-a == 0x274
                      and struct.unpack_from('<I', data, a)[0] == 0]
        midi_mix = None
        if len(midi_parts) == 1:
            values = struct.unpack_from('<3f', data, midi_parts[0] + 0x23c)
            if all(0 <= value <= 1 for value in values):
                midi_mix = values
        for kind, begin, end in chunks:
            if kind != 1:
                continue
            if len(programs) >= 128:
                return None
            program_name = ''
            zones = []
            program_parts = _chunks(data, begin, end)
            program_headers = [a for tag, a, b in program_parts if tag == 100 and b-a == 30]
            program_gain = None
            if len(program_headers) == 1:
                value = struct.unpack_from('<f', data, program_headers[0] + 6)[0]
                if 0 <= value <= 1:
                    program_gain = value
            for tag, a, b in program_parts:
                if tag == 102:
                    program_name = _text(data, a, b, 256)
                if tag != 3:
                    continue
                if len(zones) >= 128:
                    return None
                parts = _chunks(data, a, b, 512)
                selected = {}
                for zone_tag, za, zb in parts:
                    if zone_tag in (500, 501, 502, 503, 509):
                        if zone_tag in selected:
                            return None
                        selected[zone_tag] = (za, zb)
                if not {500, 501, 502}.issubset(selected):
                    return None
                mapping_start, mapping_end = selected[500]
                if mapping_end - mapping_start != 25:
                    return None
                root, low, high, vlow, vhigh = data[mapping_start:mapping_start + 5]
                if not (0 <= low <= root <= high <= 127 and 0 <= vlow <= vhigh <= 127):
                    return None
                name = _text(data, *selected[501], 256)
                path = _text(data, *selected[502])
                if not path.lower().endswith(('.wav', '.ogg', '.flac', '.aiff', '.aif', '.wv')):
                    return None
                zone=dict(name=name, samplePath=path, rootKey=root,
                          lowKey=low, highKey=high,
                          lowVelocity=vlow, highVelocity=vhigh)
                gain, pan = struct.unpack_from('<2f', data, mapping_start + 9)
                if not (math.isfinite(gain) and 0 <= gain <= 16 and
                        math.isfinite(pan) and 0 <= pan <= 1):
                    return None
                zone.update(gain=gain, pan=pan * 2 - 1)
                lowpass = _directwave_filter(data, parts)
                if lowpass is not None:
                    zone['directWaveLowpass'] = lowpass
                voice = _directwave_voice(data, parts, program_gain, midi_mix)
                if voice is not None:
                    zone['directWaveVoice'] = voice
                settings={}
                if 503 in selected:
                    a, b=selected[503]
                    if b-a != 40:
                        return None
                    frames=struct.unpack_from('<I',data,a)[0]
                    rate=struct.unpack_from('<f',data,a+16)[0]
                    loop_mode, loop_start, loop_end=struct.unpack_from('<3I',data,a+20)
                    if not math.isfinite(rate) or not 8000<=rate<=384000 or not frames or loop_mode>4:
                        return None
                    zone['sourceLoopMode']=loop_mode
                    if loop_mode in (0,2):
                        zone['oneShot']=False
                        settings['loop']=loop_mode==2
                    if loop_mode==2:
                        if not 0<=loop_start<loop_end<=frames+512 or loop_start>=frames:
                            return None
                        settings['loopRegion']=dict(start=loop_start/rate,end=min(loop_end,frames)/rate)
                if 509 in selected:
                    a,b=selected[509]
                    if b-a!=16:
                        return None
                    attack,decay,sustain,release=struct.unpack_from('<4f',data,a)
                    if not all(math.isfinite(v) and 0<=v<=1 for v in (attack,decay,sustain,release)):
                        return None
                    # Independent measured fit; native phase curvature is unknown.
                    seconds=lambda value:9.07*value**3.96
                    zone['amplitudeControls']=[attack,decay,sustain,release]
                    zone['envelopeTimeLaw']='independent-fit-9.07*x^3.96'
                    settings['envelope']=dict(enabled=True,delay=0,attack=seconds(attack),hold=0,
                                              decay=seconds(decay),sustain=sustain,release=seconds(release))
                if settings:
                    zone['sampleSettings']=settings
                zones.append(zone)
            programs.append(dict(name=program_name, zones=zones))
        populated = [(i, p) for i, p in enumerate(programs) if p['zones']]
        # No guessed MIDI/program selection for multitimbral states.
        if len(populated) != 1 or populated[0][0] != 0:
            return None
        _, program = populated[0]
        return dict(profile='directwave-v38-zone-map', version=38,
                    program=0, name=program['name'], zones=program['zones'],
                    soundCompatibility='decoded-partial',
                    limitations=['DirectWave amplitude envelope controls are decoded; times use an independent measured fit and native curves remain approximate.',
                                 'Only disabled/forward zone loops execute. A single low-pass with key/velocity cutoff modulation is approximate; other filters, modulation, crossfades and program effects remain partial.'])
    except (ValueError, UnicodeDecodeError, struct.error, OverflowError):
        return None


def decode_boobass_controls(data):
    """Preserve v1 three raw controls; no unverified native DSP law is assumed."""
    if not isinstance(data, bytes) or len(data) != 16:
        return None
    version, *raw = struct.unpack('<4I', data)
    if version != 1 or any(v > 65535 for v in raw):
        return None
    return dict(profile='boobass-v1-raw-controls', version=version,
                controlsRaw=raw, decoded=False,
                limitations=['Three raw controls preserved; native scaling and DSP are not established.'])


_OSCILLATOR_SHAPES = {0: 'sine', 1: 'triangle', 2: 'square', 3: 'sawtooth', 5: 'noise'}


def _oscillator_envelope(raw, pitch=False):
    flags, enabled, delay, attack, hold, decay, sustain, release, amount = raw[:9]
    if not enabled:
        return None
    if (enabled not in (-1, 1) or flags not in (0, 4) or raw[11]
            or not all(0 <= time <= 65536 for time in (delay, attack, hold, decay, release))
            or not 0 <= sustain <= 100 or pitch and not -2400 <= amount <= 2400):
        raise ValueError('Unsupported 3x Osc envelope')
    # Independent approximation. The Bass Drop frequency sweep gives 1.34 s
    # at the saved attack value of 29736.
    seconds = lambda value: 6.55 * (max(0, value-100) / (65536-100)) ** 2
    level = amount if pitch else 1
    start, attack_time = seconds(delay), seconds(attack)
    hold_end = start + attack_time + seconds(hold)
    sustain_time = hold_end + seconds(decay)
    points = [(0, 0, 0), (start, 0, 0),
              (start + attack_time, level, raw[14]), (hold_end, level, 0),
              (sustain_time, level * sustain/100, raw[15]),
              (sustain_time + max(.008, seconds(release)), 0, raw[16])]
    return dict(points=[dict(time=t, value=y, tension=max(-1, min(1, bend/100)))
                        for t, y, bend in points], sustainIndex=4)


def decode_three_osc(data):
    """Read the v14 stock-wave profile and embedded volume/pitch articulations."""
    if not isinstance(data, bytes) or len(data) != 460:
        return None
    version, flags = struct.unpack_from('<2i', data)
    # Phase randomisation, AM, custom waves and other unobserved flags stay opaque.
    if version != 14 or flags or data[84:96] != bytes(12) or data[436:460] != bytes(9)+b'\1'+bytes(14):
        return None
    try:
        envelopes = struct.unpack_from('<85i', data, 96)
        if any(envelopes[17*i+1] or envelopes[17*i+11] for i in (0, 2, 3)):
            return None
        amp = _oscillator_envelope(envelopes[17:34]) or dict(attack=.002, decay=0, sustain=1, release=.008)
        pitch = _oscillator_envelope(envelopes[68:85], pitch=True)
        mixes = [struct.unpack_from('<i', data, at)[0] for at in (28, 56)]
        if not all(0 <= mix <= 128 for mix in mixes):
            return None
        second, third = (mix/128 for mix in mixes)
        levels = ((1-second)*(1-third), second*(1-third), third)
        operators = []
        for at, gain in zip((8, 36, 64), levels):
            shape, coarse, fine, phase, detune = struct.unpack_from('<5i', data, at)
            pan, = struct.unpack_from('<i', data, at-4)
            if not gain:
                continue
            if shape not in _OSCILLATOR_SHAPES or not -24 <= coarse <= 24 or not -100 <= fine <= 100 or phase or detune or pan:
                return None
            oscillator = dict(waveform=_OSCILLATOR_SHAPES[shape], ratio=2**(coarse/12),
                              detuneCents=fine, level=gain, envelope=amp)
            if pitch:
                oscillator['pitchEnvelope'] = pitch
            if shape == 5:
                operators.extend(dict(oscillator, pan=side) for side in (-1, 1))
            else:
                operators.append(oscillator)
        return dict(operators=operators, outputs=[1]*len(operators), master=dict(gain=.25))
    except (ValueError, struct.error):
        return None
