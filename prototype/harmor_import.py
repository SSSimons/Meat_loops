"""Read additive and image-resynthesis parts of Harmor v19/3 from FLP and FST."""

import base64
from functools import lru_cache
import json
import math
from pathlib import Path
import struct


PART_HEADER_BYTES = 1667
GLOBAL_PREFIX_BYTES = 297
MAX_STATE_BYTES = 2 * 1024 * 1024
STAGE_ORDER_OFFSET = 386 * 4
SPECTRAL_TRAILER_OFFSET = STAGE_ORDER_OFFSET + 12 * 4
PHASER_TEMPLATE_OFFSET = SPECTRAL_TRAILER_OFFSET + 0x28
PART_SWITCH_OFFSET = 1660
PLUCK_TO_BLUR_OFFSET = 1662
AUTO_GAIN_MODE_OFFSET = 1663
IMAGE_HEADER_BYTES = 61
MAX_IMAGE_FRAMES = 128
FACTORY_IMAGE_PATH = '%flstudiofactorydata%\\data\\patches\\plugin presets\\generators\\harmor\\samples\\'
HARMOR_LIMITATIONS = (
    'Harmor: спектры, Harmonic Blur и Harmonizer воспроизводятся независимо.',
    'Harmor: часть настроек фильтра, огибающих и фаз приближена. Динамические модуляции и часть встроенных эффектов пока не воспроизводятся.',
)


def _graph(data, start, kind, capture=False):
    graph_kind, version, count = struct.unpack_from('<III', data, start)
    records = start+12
    end = records+count*24+20
    if graph_kind != kind or version != 3 or count > 2048 or end > len(data):
        raise ValueError('Invalid Harmor graph')
    if not capture:
        return end, None
    if not count:
        raise ValueError('Unsupported Harmor spectral curve')
    points, position = [], 0.0
    for delta, amplitude, tension, _ in struct.iter_unpack('<ddfI', data[records:end-20]):
        if (not math.isfinite(delta) or delta < 0 or not 0 <= amplitude <= 1
                or not math.isfinite(tension) or abs(tension) > 1.001):
            raise ValueError('Invalid Harmor spectral point')
        position += delta
        if position > 1.00001 or (not points and position != 0):
            raise ValueError('Invalid Harmor spectral position')
        points.append(dict(position=min(position, 1), amplitude=amplitude,
                           tension=max(-1, min(1, tension))))
    return end, points


def _volume_envelope(data, start, end, attack_from_velocity=False, external_image=False):
    _, _, count = struct.unpack_from('<III', data, start)
    flags, enabled, attack_end, loop_start, sustain = struct.unpack_from('<5i', data, end-20)
    attack, decay, _, release = struct.unpack_from('<4i', data, end)
    if (not enabled or flags != 0 or loop_start != -1 or not 3 <= count <= 8
            or not -1 <= attack_end <= sustain < count-1
            or attack_from_velocity and attack_end < 0
            or not all(0 <= v <= 256 for v in (attack, decay, release))):
        return None
    points, time = [], 0.0
    for index, (delta, value, tension, mode) in enumerate(
            struct.iter_unpack('<ddfI', data[start+12:end-20])):
        if (not math.isfinite(delta) or delta < 0 or not 0 <= value <= 1
                or not -1 <= tension <= 1 or mode & 0xffffff or mode >> 24 not in (0, 1, 2, 255)):
            return None
        knob = attack if index <= attack_end else decay if index <= sustain else release
        # Unsynced envelopes advance by twice the audio block duration
        # (clock setup 0x897710), with the segment length scaled by knob/128.
        time += delta*knob/256
        if time > 120 or (index == 0 and time != 0):
            return None
        points.append(dict(time=time, value=value, tension=0 if mode >> 24 == 2 else tension))
    if points[-1]['time'] <= points[sustain]['time']:
        return None
    envelope = dict(points=points, sustainIndex=sustain)
    if attack_from_velocity:
        envelope['velocityAttackIndex'] = attack_end
    if external_image and sustain == len(points)-2 and points[-1]['value'] == 0:
        envelope['releaseShape'] = 'harmorSymmetric' if mode >> 24 == 1 else 'harmorExponential'
    return envelope


@lru_cache(maxsize=1)
def _image_profiles():
    try:
        return json.loads(Path(__file__).with_name('harmor_image_profiles.json').read_text(encoding='utf8'))
    except (OSError, ValueError):
        return {}


def _external_image(data, values, frames, partials, start, end, fade):
    # Mode 1 stores a reference string in place of PCM/IMG planes. Only
    # references with independent harmonic analysis can be played portably.
    if not 48 < len(data) <= 304 or len(data) != 49+data[48]:
        raise ValueError('Invalid Harmor external image reference')
    source = data[49:].decode('ascii').replace('/', '\\').casefold()
    if not source.startswith(FACTORY_IMAGE_PATH):
        raise ValueError('Unrecognized Harmor image asset family')
    name = source[len(FACTORY_IMAGE_PATH):]
    profile = _image_profiles().get(name)
    if (not profile or (frames, partials) != (profile['frames'], profile['partials'])
            or not 0 <= start < end < frames-1 or not math.isfinite(fade) or fade != 0
            or not 0 <= values[83] <= 1_000_000 or values[87] != 4):
        raise ValueError('Unsupported external Harmor image controls')
    analyzed = profile['analyzedPartials']
    pixels = base64.b64decode(profile['gain'], validate=True)
    if not 1 <= analyzed <= partials or len(pixels) != frames*analyzed:
        raise ValueError('Invalid independent Harmor image profile')
    plane = bytearray(4*frames*partials)
    for frame in range(frames):
        struct.pack_into(f'<{analyzed}f', plane, 4*frame*partials,
                         *pixels[frame*analyzed:(frame+1)*analyzed])
    # Source-time offset in the independent image grid. Keep the raw
    # knob for comparison and keep the initial scan inside the saved region.
    initial = values[83]*profile['sampleRate']/(1_000_000*profile['hopSamples'])
    return dict(gainPlane=base64.b64encode(plane).decode('ascii'), pitchPlane=None,
                sourceReference=name, sourceOffsetRaw=values[83],
                frequencyRatio=profile['frequencyRatio'],
                loop=dict(mode='pingpong', start=start, end=end, initial=max(start, min(end, initial))))


def _image(data, values):
    # Image header stores the time dimension first. The unpadded floats
    # following it are grouped by frame, with separate gain and pitch planes.
    version, mode, loop, options, start, end, fade, frames, partials = struct.unpack_from('<4i3d2i', data)
    embedded = (version, mode, loop, options) == (0, 0, 0, 0) and (start, end, fade) == (-1, -1, 0)
    external = (version, mode, loop, options) == (0, 1, 2, 0)
    if not (embedded or external):
        raise ValueError('Unsupported Harmor image mode')
    fine, coarse = values[84:86]
    if (not 1 <= frames <= MAX_IMAGE_FRAMES or partials not in (255, 516)
            or (embedded and values[83] != 0) or values[89] != 1000 or values[90] != 1
            or not 0 <= values[88] <= 1000 or not -2000 <= values[92] <= 2000
            or not 1 <= fine <= 20000 or not -30000 <= coarse <= 60000):
        raise ValueError('Unsupported Harmor image controls')

    if external:
        image = _external_image(data, values, frames, partials, start, end, fade)
    else:
        offset, size = 48, frames*partials
        planes = []
        for index in range(3):
            count, = struct.unpack_from('<I', data, offset)
            offset += 4
            if count not in ((size,) if index == 0 else (0, size) if index == 1 else (0,)):
                raise ValueError('Invalid Harmor image plane size')
            raw = data[offset:offset+4*count]
            if len(raw) != 4*count:
                raise ValueError('Truncated Harmor image plane')
            minimum, maximum = (0, 255.001) if index == 0 else (-1.001, 1.001)
            if any(not minimum <= v <= maximum for (v,) in struct.iter_unpack('<f', raw)):
                raise ValueError('Invalid Harmor image pixel')
            planes.append(base64.b64encode(raw).decode('ascii') if count else None)
            offset += len(raw)
        if data[offset:] != b'\0':
            raise ValueError('Unsupported Harmor image suffix')
        image = dict(gainPlane=planes[0], pitchPlane=planes[1])
    speed = fine/10000 * 2**(coarse/10000)
    seconds_per_frame = .1/speed
    if not .0005 <= seconds_per_frame <= 1:
        raise ValueError('Unsupported Harmor image speed')
    return dict(image, frames=frames, partials=partials,
                secondsPerFrame=seconds_per_frame, gainScale=values[88]/1000,
                pitchScale=values[92]/1000, interpolatePixels=values[87] == 3 or external)


def _part(data):
    # The third native container field is a permutation of the spectral stages.
    order = struct.unpack_from('<12i', data, STAGE_ORDER_OFFSET)
    if sorted(order) != list(range(12)):
        raise ValueError('Invalid Harmor stage order')
    offset = PART_HEADER_BYTES
    volume_graph = None
    for i in range(43):
        version, = struct.unpack_from('<I', data, offset)
        if version != 3:
            raise ValueError('Unsupported Harmor articulation')
        start = offset+16
        offset, _ = _graph(data, start, 1)
        if i == 1:
            volume_graph = (start, offset)
        offset, _ = _graph(data, offset+16, 2)
        offset += 20
        for _ in range(9):
            offset, _ = _graph(data, offset, 3)
    curves = {}
    for i in range(43, 69):
        if i == 44:
            phase_start = offset
        if i == 57:
            pluck_shape_start = offset
        offset, graph = _graph(data, offset, 3, i in (45, 46, 59, 66, 67))
        if graph is not None:
            curves[i] = graph
    values = struct.unpack_from('<95i', data)
    image = None
    if len(data)-offset != IMAGE_HEADER_BYTES or data[offset:offset+8] != bytes(8):
        image = _image(data[offset:], values)
        _, image['phaseCurve'] = _graph(data, phase_start, 3, True)
        envelope = _volume_envelope(data, *volume_graph, attack_from_velocity=values[14] == 1,
                                    external_image='sourceReference' in image)
        if envelope is not None:
            image['volumeEnvelope'] = envelope
        mode, = struct.unpack_from('<i', data, AUTO_GAIN_MODE_OFFSET)
        if mode in (0, 1) and -1000 <= values[13] <= 1000:
            image['autoGain'] = dict(amount=abs(values[13])/1000,
                                     mode='relative' if mode else 'absolute')
    timbre, phase, volume, blur_mix, blur_amount, lower, upper, mix, width, strength = (
        values[i] for i in (0, 1, 11, 20, 23, 24, 25, 27, 28, 29)
    )
    cutoff, key_track, resonance = values[52], values[55], values[57]
    shift_offset, shift_step, gap_offset, gap_step = values[30:34]
    ratio = values[40]/(10000*values[41]) if values[41] > 0 else 0
    if (not all(0 <= v <= 1000 for v in (timbre, blur_mix, lower, upper, mix, width, resonance))
            or not -1000 <= phase <= 1000 or not -2000 <= key_track <= 2000
            or not 0 <= volume <= 2000 or not 0 <= cutoff <= 8192
            or not 0 <= blur_amount <= 10000 or not 0 <= strength <= 1024
            or not -2 <= shift_offset <= 128 or not -1 <= gap_offset <= 128
            or not all(-128 <= v <= 128 for v in (shift_step, gap_step))
            or not 1/64 <= ratio <= 64):
        raise ValueError('Unsupported Harmor controls')
    result = dict(
        timbres=[curves[45], curves[46]], timbreMix=timbre/1000, phaseRandomness=phase/1000,
        partVolume=volume/1000, cutoff=cutoff/8192, keyTrack=key_track/1000,
        resonance=resonance/1000, pitchRatio=ratio,
        blurFirst=order.index(8) < order.index(3),
        harmonizer=dict(mix=mix/1000, width=width/1000, strength=strength/1024,
                        shiftOffset=shift_offset, shiftStep=shift_step,
                        gapOffset=gap_offset, gapStep=gap_step,
                        power=order[0] != 0 and order.index(3) < order.index(0),
                        levels=curves[59], mask=curves[66]),
        harmonicBlur=dict(mix=blur_mix/1000, amount=blur_amount/10000,
                          lowerTension=lower/1000, upperTension=upper/1000, mask=curves[67]),
    )
    if image is not None:
        result['image'] = image
        voices, distribution, alternate, pan, pitch, phase = values[34:40]
        if (image.get('sourceReference') and 2 <= voices <= 9 and distribution == 1 and not alternate
                and 0 <= pan <= 256 and 0 <= pitch <= 256 and 0 <= phase <= 1000):
            result['unison'] = dict(voices=voices, distribution=distribution, panRaw=pan,
                                    pitchRaw=pitch, phaseRaw=phase)
    else:
        envelope = _volume_envelope(data, *volume_graph, attack_from_velocity=values[14] == 1)
        if envelope is not None:
            result['volumeEnvelope'] = envelope
        decay, phaser_mix, scale, width_raw, phase_offset, speed, tracking = values[75:82]
        template, = struct.unpack_from('<i', data, PHASER_TEMPLATE_OFFSET)
        # Harmonic scale and the template ID occupy separate fields. Only the
        # two recovered templates with a stationary phase are admitted here.
        if (template in (200, 202) and scale == 2 and speed == 0 and 0 < phaser_mix <= 1000
                and 0 <= width_raw <= 10000 and -1000 <= phase_offset <= 1000
                and -1000 <= tracking <= 1000):
            result['spectralPhaser'] = dict(
                type='classic' if template == 200 else 'eggs', mix=phaser_mix / 1000,
                width=width_raw / 10000, offset=phase_offset / 1000, keyTrack=tracking / 1000,
                position=sum(order.index(stage) < order.index(6) for stage in (3, 8)))
        # The alternate voice mode builds different decay tables. The ordinary
        # curve can be applied at the output when no later stage spreads it.
        voice_mode, = struct.unpack_from('<i', data, SPECTRAL_TRAILER_OFFSET)
        if (0 <= decay < 1000 and voice_mode != 5 and not data[PLUCK_TO_BLUR_OFFSET]
                and (not mix or not width or order.index(3) < order.index(7))
                and (not blur_mix or not blur_amount or order.index(8) < order.index(7))):
            try:
                _, shape = _graph(data, pluck_shape_start, 3, True)
            except ValueError:
                shape = None
            if shape is not None:
                result['pluck'] = dict(decaySeconds=20000 * 2 ** (17 * (decay/1000 - 1)) + .25,
                                       shape=shape)
    return result


def _title(data):
    offset = GLOBAL_PREFIX_BYTES
    size = data[offset]
    offset += 1
    if size == 255:
        size, = struct.unpack_from('<I', data, offset)
        offset += 4
    end = offset+size*2
    if size > 8192 or len(data) != end+1 or data[end] not in (0, 1):
        raise ValueError('Invalid Harmor description')
    return data[offset:end].decode('utf-16-le').split('||', 1)[0].split('\r', 1)[0].strip()


def _image_effects(data):
    # The global block starts at native +0xd48. Stages 1–3 are Chorus, Delay and Reverb.
    order = struct.unpack_from('<6i', data, 0xd4)
    if sorted(order) != list(range(6)):
        return []
    reverb = struct.unpack_from('<10i', data, 22*4)
    chorus = struct.unpack_from('<7i', data, 32*4)
    delay = struct.unpack_from('<10i', data, 39*4)
    stages = {}
    if chorus[0] in (1, 2) and all(lo <= n <= hi for n, (lo, hi) in zip(
            chorus[1:], ((0, 1024), (0, 1024), (0, 128), (0, 128), (0, 128), (-1000, 1000)))):
        stages[1] = dict(type='chorus', raw=list(chorus))
    if reverb[0] == 1 and reverb[8] == 2 and all(lo <= n <= hi for n, (lo, hi) in zip(
            reverb[1:], ((0, 1000), (400, 1050), (-384, 384), (1, 100),
                         (0, 100), (0, 764), (400, 1050), (2, 2), (0, 1000)))):
        stages[3] = dict(type='reverb', raw=list(reverb[1:]))
    if delay[0] == 1 and delay[1] == 2 and delay[-1] == 0 and all(lo <= n <= hi for n, (lo, hi) in zip(
            delay[2:-1], ((0, 950), (1, 768), (-512, 512), (0, 1000),
                          (-128, 128), (0, 1000), (400, 1050)))):
        stages[2] = dict(type='delay', raw=list(delay[1:]))
    return [stages[stage] for stage in order if stage in stages]


def decode_harmor_state(payload):
    if not isinstance(payload, bytes) or not 8 <= len(payload) <= MAX_STATE_BYTES:
        return None
    version, flags = struct.unpack_from('<II', payload)
    if version != 0x130003 or flags not in (5, 6, 7):
        return None
    try:
        offset, parts = 8, []
        for part_flag in (1, 2):
            if not flags & part_flag:
                continue
            size, = struct.unpack_from('<I', payload, offset)
            offset += 4
            if not PART_HEADER_BYTES <= size <= len(payload)-offset:
                return None
            enabled = payload[offset+PART_SWITCH_OFFSET]
            if enabled not in (0, 1):
                return None
            if enabled:
                parts.append(_part(payload[offset:offset+size]))
            offset += size
        title = _title(payload[offset:])
        effects = _image_effects(payload[offset:]) if any(
            part.get('image', {}).get('sourceReference') for part in parts) else []
        part_mix = None
        if len(parts) == 2 and all('unison' in part for part in parts):
            balance, input_level, output_level = struct.unpack_from('<3i', payload, offset+10*4)
            if 0 <= balance <= 1000 and input_level == output_level == 1000:
                part_mix = balance/1000
    except (IndexError, ValueError, struct.error):
        return None
    if not parts:
        return None
    limitations = list(HARMOR_LIMITATIONS)
    if any('spectralPhaser' in part for part in parts):
        limitations.append('Harmor Phaser: статическая маска Classic/Eggs по гармоникам. Движение маски и модуляции не восстановлены.')
    if any('pluck' in part for part in parts):
        limitations.append('Harmor Pluck: сохранённая частотная карта экспоненциального затухания гармоник. Режим Pluck to Blur не поддержан.')
    if any('unison' in part for part in parts):
        limitations.append('Harmor IMG Unison: независимые голоса, сохранённый разброс высоты и панорамы для профиля распределения 1. Фазы приближены.')
    if any('image' in part for part in parts):
        limitations.append('Harmor IMG: поддерживаются стартовые фазы, кадровые плоскости, огибающая громкости, начальная позиция атаки от velocity и спектральный автогейн. Масштаб громкости и встроенные эффекты с оригиналом не сверены.')
    if any(part.get('image', {}).get('sourceReference') for part in parts):
        limitations.append('Harmor IMG: внешняя фонограмма восстановлена независимым анализом гармоник. Поддерживается петля Ping Pong и исходная огибающая. Форма частичных и начальная позиция приближены.')
    patch = dict(schema='vital-harmor-patch-v2', parts=parts)
    if part_mix is not None:
        patch['partMix'] = part_mix
    if effects:
        patch['effects'] = effects
        limitations.append('Harmor FX: поддерживаемые Chorus, Ping Pong Delay и нейтральный Reverb обрабатываются после суммы голосов в сохранённом порядке.')
    return dict(preset=title, patch=patch, limitations=limitations)
