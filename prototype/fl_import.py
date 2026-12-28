"""Independent bounded FLP/FSC reader. Never loads FL binaries or plugins.

Format references and supported profiles are documented in COMPATIBILITY.md.
Unknown events are counted; original input is never rewritten.
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path
import hashlib
import math
import struct
import base64
from sampler_model import parse_sampler_events, note_length_info
from effect_import import decode_effect, mixer_gain, parse_mixer_events
from insert_eq_import import EQ_PARAMETERS, decode_insert_eq
from pitcher_import import decode_midi_out
from peak_controller_import import parse_peak_controller_links
from automation_import import parse_automation
from sytrus_import import decode_sytrus
from harmor_import import decode_harmor_state
from flex_import import decode_flex_state
from wave_traveller_import import decode_wave_traveller
from legacy_instrument_import import decode_directwave_zones, decode_three_osc
from kepler_import import decode_kepler_state

MAX_BYTES = 64 * 1024 * 1024
MAX_FST_BYTES = 8 * 1024 * 1024
MAX_NOTES = 100_000
PALETTE = ['#b6d982', '#7dc5db', '#d8ae78', '#b3a4dc', '#dd9290', '#79c3b2']


class ImportError(ValueError):
    pass


def _decode_saved_scalars(header, events, writer_major):
    """Admit the observed FL 26 positional-XOR carrier only after validation.

    The marker also occurs in ordinary files; it is NOT an encryption flag.
    Derive the seed from independent scalar constraints, never a filename or
    project hash. Variable-size plugin/note/audio data remains byte-identical.
    This profile is inferred from serialized artifacts, not a native selector.
    """
    marker = next((off for eid, raw, off in events if eid == 172 and raw == b'\x01\x01\0'), None)
    plain = {'profile': 'plain'}
    if writer_major != 26 or marker is None or header[0] != 0:
        return events, plain
    critical = [(eid, raw, off) for eid, raw, off in events
                if off > marker and eid in (156, 64, 21)]
    if (not critical or all(
            10000 <= int.from_bytes(raw, 'little') <= 999000 if eid == 156 else
            int.from_bytes(raw, 'little') <= (4095 if eid == 64 else 5)
            for eid, raw, _ in critical)):
        return events, plain
    count = header[1]
    if not 4 <= count <= 512 or not any(eid == 172 and raw == b'\0\x01\0'
                                         for eid, raw, _ in events):
        return events, plain

    def value(raw, off, seed):
        return int.from_bytes(bytes(b ^ ((seed-off+3*j) & 255)
                                    for j, b in enumerate(raw)), 'little')

    # At most 128 independent selectors are checked for each of 256 seeds;
    # the complete payload is decoded once, after a unique candidate survives.
    budget, probe = Counter(), []
    for eid, raw, off in critical:
        if budget[eid] < (1 if eid == 156 else 32):
            probe.append((eid, raw, off)); budget[eid] += 1
    if budget[156] != 1 or min(budget[64], budget[21]) < 4:
        return events, plain
    candidates = []
    for seed in range(256):
        if all(10000 <= value(raw, off, seed) <= 999000 if eid == 156 else
               value(raw, off, seed) < count if eid == 64 else
               value(raw, off, seed) <= 5 for eid, raw, off in probe):
            candidates.append(seed)
    if len(candidates) != 1:
        raise ImportError('Неизвестное или повреждённое кодирование числовых событий FLP: безопасно восстановить параметры не удалось.')
    seed = candidates[0]
    decoded = [(eid, bytes(b ^ ((seed-off+3*j) & 255) for j, b in enumerate(raw))
                if off > marker and eid < 192 and eid != 172 else raw, off)
               for eid, raw, off in events]
    ids, types, pats, note_refs = [], [], set(), set()
    channel_section, note_total, tempos, slots = True, 0, [], []
    for eid, raw, off in decoded:
        n = int.from_bytes(raw, 'little') if eid < 192 else 0
        if eid in (98, 236): channel_section = False
        if eid == 64 and channel_section: ids.append(n)
        elif eid == 21 and channel_section: types.append(n)
        elif eid == 65: pats.add(n)
        elif eid == 156: tempos.append(n)
        elif eid == 98: slots.append(n)
        elif eid == 224:
            if len(raw) % 24: break
            note_total += len(raw)//24
            if note_total > MAX_NOTES: break
            note_refs.update(struct.unpack_from('<H', raw, at+6)[0] for at in range(0, len(raw), 24))
    else:
        playlist_valid = True
        for eid, raw, _ in decoded:
            if eid != 233 or not raw: continue
            layouts = []
            for stride in (32, 60, 80, 88):
                if len(raw) % stride: continue
                if all(struct.unpack_from('<H', raw, at+4)[0] == 20480 and
                       struct.unpack_from('<H', raw, at+12)[0] <= 499 and
                       (struct.unpack_from('<H', raw, at+6)[0]-20480 in pats
                        if struct.unpack_from('<H', raw, at+6)[0] > 20480 else
                        struct.unpack_from('<H', raw, at+6)[0] in ids)
                       for at in range(0, len(raw), stride)):
                    layouts.append(stride)
            if len(layouts) != 1:
                playlist_valid = False
                break
        if (ids == list(range(count)) and len(types) == count and all(t <= 5 for t in types)
                and tempos and all(10000 <= t <= 999000 for t in tempos)
                and pats and all(1 <= p <= 2048 for p in pats)
                and 1 <= note_total <= MAX_NOTES and note_refs <= set(ids)
                and all(0 <= s < 10 for s in slots) and playlist_valid):
            return decoded, dict(profile='fl26-positional-xor', confidence='inferred', seed=seed,
                                 markerOffset=marker, decodedScalars=sum(eid < 192 and eid != 172 and off > marker
                                                                         for eid, _, off in decoded))
    raise ImportError('Кодирование FLP распознано неоднозначно: связи каналов, нот или микшера не прошли проверку. Исходный файл не изменён.')


def read_events(data: bytes, *, include_profile=False, max_events=1_000_000):
    if len(data) > MAX_BYTES:
        raise ImportError('Файл больше 64 МБ.')
    if len(data) < 22 or data[:4] != b'FLhd':
        raise ImportError('Ожидается FLP/FSC с заголовком FLhd.')
    pos, header, events, unknown_chunks, saw_data = 0, None, [], [], False
    writer_major = 0
    while pos < len(data):
        if pos + 8 > len(data):
            raise ImportError(f'Обрезан заголовок блока: offset {pos}.')
        tag, size = data[pos:pos+4], struct.unpack_from('<I', data, pos+4)[0]
        start, end = pos+8, pos+8+size
        if end > len(data):
            raise ImportError(f'Блок {tag!r} выходит за конец файла: offset {pos}.')
        if tag == b'FLhd':
            if header is not None or size != 6 or pos != 0:
                raise ImportError('Неподдерживаемый заголовок FLhd.')
            header = struct.unpack_from('<HHH', data, start)
        elif tag == b'FLdt':
            saw_data = True
            at = start
            while at < end:
                event_offset, eid = at, data[at]
                at += 1
                if eid < 192:
                    length = 1 if eid < 64 else 2 if eid < 128 else 4
                    # FL 25+ stores 0xAC in three bytes, despite its DWORD ID.
                    # Consuming four swallows the next opcode (often the banner)
                    # and can hide the following project tempo event entirely.
                    if eid == 172 and writer_major >= 25:
                        length = 3
                else:
                    length, shift = 0, 0
                    while True:
                        if at >= end or shift > 28:
                            raise ImportError(f'Некорректная длина события: offset {event_offset}.')
                        byte = data[at]; at += 1
                        length |= (byte & 127) << shift
                        if not byte & 128:
                            break
                        shift += 7
                if at + length > end:
                    raise ImportError(f'Событие {eid} выходит за FLdt: offset {event_offset}.')
                events.append((eid, data[at:at+length], event_offset))
                if eid == 199:
                    try:
                        writer_major = int(data[at:at+length].split(b'.', 1)[0])
                    except ValueError:
                        writer_major = 0
                if len(events) > max_events:
                    raise ImportError('Слишком много событий.')
                at += length
        else:
            unknown_chunks.append(tag.decode('ascii', 'replace'))
        pos = end
    if header is None or not saw_data:
        raise ImportError('Нет блока данных FLdt.')
    events, profile = _decode_saved_scalars(header, events, writer_major)
    result = (header, events, unknown_chunks)
    return (*result, profile) if include_profile else result


def decode_text(payload: bytes, modern: bool) -> str:
    if modern and len(payload) % 2 == 0:
        try:
            return payload.decode('utf-16-le').rstrip('\0')
        except UnicodeDecodeError:
            pass
    return payload.rstrip(b'\0').decode('utf-8', 'replace')


def read_fst(data):
    if not 22 <= len(data) <= MAX_FST_BYTES:
        raise ImportError('Некорректный размер пресета .fst.')
    if data[:4] != b'FLhd' or data[14:18] != b'FLdt' or struct.unpack_from('<I', data, 18)[0] != len(data)-22:
        raise ImportError('Ожидается один блок данных пресета .fst.')
    return read_events(data, max_events=256)[:2]


def fst_text(payload, wide=None):
    if not 0 < len(payload) <= 512:
        raise ImportError('Некорректное название в .fst.')
    # Older presets can use either encoding, regardless of writer version.
    if wide is None:
        wide = len(payload) % 2 == 0 and payload.endswith(b'\0\0') and b'\0' in payload[:-2]
    label = decode_text(payload, wide)
    if not label or any(ord(char) < 32 for char in label):
        raise ImportError('Некорректное название в .fst.')
    return label


def fst_plugin(events):
    plugin_events = [(event, payload, offset) for event, payload, offset in events if event in (201, 213)]
    if [event for event, _, _ in plugin_events] != [201, 213]:
        raise ImportError('В .fst должно быть одно имя плагина и одно состояние.')
    _, name_bytes, _ = plugin_events[0]
    _, payload, offset = plugin_events[1]
    caption = next((raw for event, raw, _ in events if event == 203), b'')
    wide = len(name_bytes) % 2 == 0 and name_bytes.endswith(b'\0\0') and b'\0' in name_bytes[:-2]
    return fst_text(name_bytes, wide), payload, offset, fst_text(caption, wide) if caption.strip(b'\0') else None


def parse_effect_preset(data: bytes, bpm=120) -> dict:
    """Read the single-plugin FST carrier and dispatch only to independent DSP models."""
    header, events = read_fst(data)
    if header[0] != 48:
        raise ImportError('Выберите .fst одного эффекта, сохранённый через Save preset as.')
    return decode_fst_effect(events, bpm)


def decode_fst_effect(events, bpm):
    name, payload, offset, caption = fst_plugin(events)
    effect = decode_effect(name, payload, offset, bpm)
    if effect['type'] == 'unsupported':
        return {'plugin': name, 'effect': None}
    if caption:
        effect['presetName'] = caption
    return {'plugin': name, 'effect': effect}


def parse_instrument_preset(data):
    header, events = read_fst(data)
    if header[0] not in (32, 48):
        raise ImportError('Выберите .fst одного инструмента или канала.')
    name, payload, _, caption = fst_plugin(events)
    key = name.casefold()
    result = {'plugin': name, 'presetName': caption, 'instrument': None}
    if key == 'sytrus':
        decoded = decode_sytrus(payload)
        if decoded and decoded.get('patch'):
            result['instrument'] = dict(engine='sytrus', preset='imported-sytrus', sytrusPatch=decoded['patch'])
    if key == 'flex':
        decoded = decode_flex_state(payload)
        if decoded and decoded.get('patch'):
            result['instrument'] = dict(engine='flex', preset='imported-flex', flexPatch=decoded['patch'])
            result['presetName'] = caption or decoded['preset']
    if key == 'harmor':
        decoded = decode_harmor_state(payload)
        if decoded:
            result['instrument'] = dict(engine='harmor', preset='imported-harmor', harmorPatch=decoded['patch'])
            result['presetName'] = caption or decoded['preset']
    if key == '3x osc':
        patch = decode_three_osc(payload)
        if patch:
            result['instrument'] = dict(engine='threeOsc', preset='imported-threeOsc', threeOscPatch=patch)
    if key == 'kepler':
        patch = decode_kepler_state(payload)
        if patch:
            result['instrument'] = dict(engine='kepler', preset='imported-kepler', keplerPatch=patch)
    if result['instrument']:
        result['sourcePluginState'] = dict(encoding='base64', data=base64.b64encode(payload).decode('ascii'),
                                           sha256=hashlib.sha256(payload).hexdigest(), decodeStatus='partial')
    return result


def parse_mixer_fst(data, bpm=120):
    header, events = read_fst(data)
    if header[0] == 48:
        return decode_fst_effect(events, bpm)
    if header[0] != 64:
        raise ImportError('Выберите .fst эффекта или одного канала микшера.')
    explicit = any(event == 98 for event, _, _ in events)
    slots, plugin_events, legacy_slot = {}, [], None
    flags = 4
    params = {}
    for event, payload, offset in events:
        if event == 27:
            flags = payload[0]
        elif event == 236 and len(payload) >= 8:
            flags = struct.unpack_from('<I', payload, 4)[0]
        elif event == 201:
            if plugin_events:
                raise ImportError('Не найден конец предыдущего слота .fst.')
            plugin_events = [(event, payload, offset)]
            legacy_slot = None
        elif event in (203, 213) and plugin_events:
            plugin_events.append((event, payload, offset))
        elif event == 212 and plugin_events and len(payload) >= 8:
            legacy_slot = struct.unpack_from('<i', payload, 4)[0]
        elif event == 225:
            if len(payload) % 12 or len(payload) > 12 * 1024:
                raise ImportError('Повреждены параметры канала микшера .fst.')
            for _, parameter, namespace, address, value in struct.iter_unpack('<IBBHi', payload):
                if namespace == 31:
                    params[parameter, address] = value
        if plugin_events and ((explicit and event == 98) or (not explicit and event == 213)):
            slot = int.from_bytes(payload, 'little') if explicit else legacy_slot
            if slot is None or not 0 <= slot < 32 or slot in slots:
                raise ImportError('Некорректный номер слота .fst.')
            name, state, source_offset, caption = fst_plugin(plugin_events)
            effect = decode_effect(name, state, source_offset, bpm)
            effect.update(slot=slot, sourcePlugin=name)
            if caption:
                effect['presetName'] = caption
            slots[slot] = effect
            plugin_events = []
    if plugin_events or (not slots and not params):
        raise ImportError('Неполное состояние канала микшера .fst.')

    # One insert bank per preset. The fader row and slot controls share its base.
    bases = {address for (parameter, address) in params if parameter in (96, 192) and address % 64 == 0}
    if len(bases) > 1:
        raise ImportError('В .fst найдено несколько каналов микшера.')
    base = next(iter(bases), None)
    old = base is not None and (96, base) in params
    mix_scale = 128 if old else 12800
    def knob(parameter, default=None):
        return params.get((parameter-96 if old else parameter, base), default)

    chain = dict(effectsEnabled=bool(flags & 4), effects=[])
    volume, pan = knob(192), knob(193)
    if volume is not None:
        chain['volume'] = mixer_gain(volume * 100 if old else volume)
    if pan is not None:
        chain['pan'] = max(-1, min(1, pan / (64 if old else 6400)))
    eq = {parameter: value for parameter in EQ_PARAMETERS if (value := knob(parameter)) is not None}
    if eq:
        chain['eq'] = decode_insert_eq(eq)
    for slot, effect in sorted(slots.items()):
        if base is not None:
            effect['enabled'] = bool(params.get((0, base+slot), 1))
            effect['wet'] = max(0, min(1, params.get((1, base+slot), mix_scale) / mix_scale))
        if effect.get('sidechainOrdinal', 0):
            effect.update(enabled=False, limitations=[*effect.get('limitations', []), 'Внешний sidechain нужно назначить в проекте.'])
        chain['effects'].append(effect)
    return {'mixerPreset': chain}


def channel(iid: int):
    return dict(id=iid, name=f'Канал {iid+1}', color=PALETTE[iid % len(PALETTE)],
                kind='synth', plugin='', samplePath='', sample=None, rootKey=60,
                volume=0.65, pan=0, muted=False, solo=False, sourceType=None)


def parse_project(data: bytes, filename='Imported.flp', *, impulse_resolver=None) -> dict:
    header, events, chunks, scalar_profile = read_events(data, include_profile=True)
    file_type, channel_count, ppq = header
    if file_type not in (0, 16):
        raise ImportError('В этом прототипе поддержаны проекты FLP и нотные FSC; FST не поддержан.')
    if not 1 <= ppq <= 9600:
        raise ImportError(f'Неподдерживаемое PPQ: {ppq}.')
    version = next((p.rstrip(b'\0').decode('ascii', 'replace') for eid,p,_ in events if eid == 199), '')
    try:
        parts = tuple(int(x) for x in version.split('.')[:3])
    except ValueError:
        parts = ()
    major = parts[0] if parts else 0
    modern_text = parts >= (11,5)
    warnings, channels, patterns, clips = [], {}, {}, []
    current_channel = None
    current_pattern = 1
    pattern_seen = False
    tempo, tempo_coarse, tempo_fine = None, 120, 0
    title = Path(filename).stem
    note_count = 0
    invalid_notes = 0
    expressive_notes = 0
    handled = set()
    arrangement = None
    selected_arrangement = None
    arrangement_names = {}
    playlist_blobs = []
    playlist_tracks = {}
    channel_section = True
    retained_state_bytes = 0
    sampler_events = {}

    def warn(message):
        if message not in warnings:
            warnings.append(message)

    explicit_pattern_lengths = set()

    def get_pattern(iid):
        if iid not in patterns:
            if len(patterns) >= 2048:
                raise ImportError('Слишком много паттернов.')
            patterns[iid] = dict(id=iid, name=f'Pattern {iid}', color=PALETTE[(iid-1) % len(PALETTE)], notes=[], length=ppq*4)
        return patterns[iid]

    for eid, payload, offset in events:
        scalar = int.from_bytes(payload, 'little') if eid < 192 else 0
        used = True
        if eid in (98,236):  # Mixer slot/insert boundary closes the channel/plugin section.
            channel_section = False
            current_channel = None
        if current_channel is not None and eid in (20,70,132,135,142,143,215,218,219,221,229):
            sampler_events.setdefault(current_channel,[]).append((eid,payload))
            handled.add(eid)
        if eid == 199:
            pass
        elif eid == 156:
            tempo = scalar / 1000
        elif eid == 66:
            tempo_coarse = scalar
        elif eid == 93:
            tempo_fine = scalar
        elif eid == 194 and file_type == 0:
            title = decode_text(payload, modern_text) or title
        elif eid == 64 and channel_section:
            current_channel = scalar
            if scalar > 4095 or len(channels) >= 512 and scalar not in channels:
                raise ImportError('Слишком много каналов или неподдерживаемый ID канала.')
            channels.setdefault(scalar, channel(scalar))
        elif eid == 65:
            current_pattern = max(1, scalar)
            pattern_seen = True
            get_pattern(current_pattern)
        elif eid == 193 and pattern_seen:
            get_pattern(current_pattern)['name'] = decode_text(payload, modern_text) or f'Pattern {current_pattern}'
        elif eid == 150 and pattern_seen:
            get_pattern(current_pattern)['color'] = f'#{payload[0]:02x}{payload[1]:02x}{payload[2]:02x}'
        elif eid == 164 and pattern_seen and 0 < scalar < ppq*4096:
            get_pattern(current_pattern)['length'] = scalar
            explicit_pattern_lengths.add(current_pattern)
        elif eid == 224:
            if not payload:
                continue
            if major and major <= 4:
                stride = 20
            elif major >= 8:
                stride = 24
            else:
                warn(f'Версия {version or "неизвестна"}: раскладка нот не подтверждена; событие @{offset} пропущено.')
                continue
            if len(payload) % stride:
                warn(f'Ноты @{offset}: размер {len(payload)} не кратен {stride}; событие пропущено.')
                continue
            pat = get_pattern(current_pattern)
            for at in range(0, len(payload), stride):
                position, flags, rack, length, key, group = struct.unpack_from('<IHHIHH', payload, at)
                pan, velocity = payload[at+stride-4:at+stride-2]
                # Legacy scores store two bytes at +12: key and fine pitch.
                # 3.0.0 instead uses a 16-bit key with no fine pitch.
                if stride == 20 and parts >= (3,3,3):
                    key, fine_pitch = payload[at+12:at+14]
                else:
                    fine_pitch = payload[at+16] if stride == 24 else 120
                if position > ppq*100_000 or key > 131 or rack > 4095 or velocity > 128 or pan > 128:
                    invalid_notes += 1
                    continue
                length_info=note_length_info(length,ppq)
                if length_info['step']:length=length_info['displayTicks']
                if length > ppq*4096:
                    invalid_notes += 1
                    continue
                if flags & 8 or fine_pitch != 120:
                    expressive_notes += 1
                cid = 0 if file_type == 16 else rack
                if cid not in channels and len(channels) >= 512:
                    raise ImportError('Слишком много каналов: лимит 512.')
                channels.setdefault(cid, channel(cid))
                pat['notes'].append(dict(id=f'n{note_count}',channel=cid,start=position,length=length,
                                         key=key,velocity=velocity,pan=(pan-64)/64,
                                         finePitch=fine_pitch,flags=flags,slide=bool(flags&8),colorGroup=payload[at+19]&15 if stride==24 else 0,
                                         group=group,step=length_info['step'],sourceLength=length_info['rawLength']))
                note_count += 1
                if note_count > MAX_NOTES:
                    raise ImportError('Лимит прототипа — 100 000 нот.')
        elif eid == 99:
            arrangement = scalar
        elif eid == 100:
            selected_arrangement = scalar
        elif eid == 241:
            arrangement_names[arrangement] = decode_text(payload, modern_text)
        elif eid == 233:
            playlist_blobs.append((arrangement, payload, offset))
        elif eid == 238 and len(payload) >= 13:
            # The track descriptor uses a one-based forward ID, unlike the
            # reversed zero-based index in a Playlist record. Enabled is a
            # byte at 12; reject unknown values rather than invent a mute.
            track_id = struct.unpack_from('<I', payload)[0]
            if 1 <= track_id <= 500 and payload[12] in (0, 1):
                playlist_tracks.setdefault(arrangement, {})[track_id-1] = bool(payload[12])
            else:
                warn('Playlist: неизвестное состояние дорожки сохранено без интерпретации.')
        elif current_channel is not None and eid in (22,104):
            if scalar<=500:
                channels[current_channel]['mixerInsert']=scalar
                channels[current_channel]['sourceMixerRouteEvent']=eid
            else:warn('Канал с неизвестным номером Mixer Insert направлен на Master.')
        elif current_channel is not None and eid in (0,21,128,135,192,196,201,203,213,219,221,72,73):
            c = channels[current_channel]
            if eid == 0: c['muted'] = not bool(scalar)
            elif eid == 21: c['sourceType'] = scalar
            elif eid in (192,203): c['name'] = decode_text(payload, modern_text) or c['name']
            elif eid == 201: c['plugin'] = decode_text(payload, modern_text)
            elif eid == 213:
                if len(payload)<=4*1024*1024 and retained_state_bytes+len(payload)<=16*1024*1024:
                    c['sourcePluginState']={'encoding':'base64','data':base64.b64encode(payload).decode('ascii'),'sha256':hashlib.sha256(payload).hexdigest(),'decoded':False}
                    retained_state_bytes+=len(payload)
                else:warn('Часть непрозрачных состояний плагинов не сохранена: лимит 4 МБ/канал и 16 МБ/проект.')
            elif eid == 196:
                c['samplePath'] = decode_text(payload, modern_text)
                if c['samplePath']: c['kind'] = 'sample'
            elif eid == 135: c['rootKey'] = max(0,min(131,scalar))
            elif eid == 128: c['color'] = f'#{payload[0]:02x}{payload[1]:02x}{payload[2]:02x}'
            elif eid == 219 and len(payload) >= 8 and c['sourceType'] != 5:
                pan_value, volume = struct.unpack_from('<iI', payload)
                c['pan'] = max(-1,min(1,(pan_value-6400)/6400))
                c['volume'] = max(0,min(1.5,volume/12800))
            elif eid == 72: c['volume'] = max(0,min(1.5,scalar/12800))
            elif eid == 73: c['pan'] = max(-1,min(1,(scalar-6400)/6400))
            elif eid == 221 and len(payload)==9:
                voices, slide_raw, poly_flags=struct.unpack('<IIB',payload)
                c['polyphony']=dict(max=voices,slideRaw=slide_raw,mono=bool(poly_flags&1),portamento=bool(poly_flags&2),timingConfirmed=False)
                if poly_flags&2:warn('Portamento '+c['name']+': режим прочитан; время FL нелинейно и пока приближено. В Meat Loops его можно настроить.')
        else:
            used = False
        if used:
            handled.add(eid)

    bpm = tempo if tempo is not None else tempo_coarse+tempo_fine/1000
    if not 10 <= bpm <= 999:
        bpm = 120
        warn('Некорректный темп заменён на 120 BPM.')
    for pat in patterns.values():
        last = max((n['start']+n['length'] for n in pat['notes']), default=ppq*4)
        # A nonzero event 164 declares the loop period, including short and odd-length patterns.
        if pat['id'] not in explicit_pattern_lengths:
            pat['length'] = max(pat['length'], math.ceil(last/(ppq*4))*ppq*4)
        pat['notes'].sort(key=lambda n:(n['start'],n['key']))
    if not patterns: get_pattern(1)
    if not channels: channels[0] = channel(0)
    for c in channels.values():
        if not c['samplePath']:continue
        model=parse_sampler_events(sampler_events.get(c['id'],[]));c['sampler']=model
        if model['oneShot'] is not None:c['oneShot']=model['oneShot']
        if model['pitchCents'] is not None:c['pitchCents']=model['pitchCents']
        if model['volumeEnvelopeEnabled']:
            profile=model['envelopes']['volume'].get('gateProfile')
            if profile!='minimum-edges-maximum-hold':warn('Огибающая сэмплера '+c['name']+': нестандартная форма пока воспроизводится приближённо.')
            else:warn('Огибающая сэмплера '+c['name']+': используется gate; точные времена краёв и кривизна FL пока не подтверждены.')
        if any(env.get('enabled') for name,env in model['envelopes'].items() if name!='volume') or any(env.get('lfoAmountRaw') for env in model['envelopes'].values()):
            warn('Сэмплер '+c['name']+': модуляционные огибающие/LFO пока не исполнены.')
        if model['stretching']['active']:
            stretch=model['stretching']
            if stretch['mode']==5 and stretch['timeRaw']==0 and stretch['multiplier']==1 and abs(stretch['pitchCents'])<=1200:
                warn('Сдвиг высоты аудиоклипа '+c['name']+': независимый FFT с сохранением длины; алгоритм FL не исполняется.')
            else:
                warn('Time stretch сэмплера '+c['name']+' пока не исполнен; используется обычный resample.')
        if model['useLoopPoints']:
            warn('Loop сэмплера '+c['name']+': поддержан forward-loop из WAV smpl; остальные виды петли пока не исполнены.')
    if file_type == 16:
        channels[0]['name'] = 'FSC • ML Analog'
        warn('FSC содержит партитуру без инструмента. Используется собственный инструмент Meat Loops; можно выбрать другой инструмент или сэмпл.')
    else:
        for c in channels.values():
            if c['samplePath']:continue
            c['kind']='unsupported'
            source=c.get('sourcePluginState')
            if c['plugin'].casefold() == 'wave traveller' and source:
                decoded = decode_wave_traveller(base64.b64decode(source['data'], validate=True))
                if decoded:
                    c.update(kind='sample', sourcePlugin=c['plugin'], oneShot=False,
                             samplePath=decoded.pop('samplePath'), waveTraveller=decoded,
                             soundCompatibility='decoded-partial')
                    source['decodeStatus'] = 'partial'
                    warn('Wave Traveller '+c['name']+': исходный сэмпл, отдельные траектории клавиш, гейты и огибающие прочитаны. Независимый скретч-движок Meat Loops; точное совпадение с FL DSP не подтверждено.')
            if c['plugin'].casefold()=='midi out' and source:
                midi=decode_midi_out(base64.b64decode(source['data'],validate=True))
                if midi:
                    c['midiOut']=midi
                    c['sourcePlugin']=c['plugin']
                    source['decodeStatus']='partial'
            if c['plugin'].casefold()=='flex' and source:
                decoded=decode_flex_state(base64.b64decode(source['data'],validate=True))
                if decoded:
                    c['flex']=decoded;c['kind']='synth';c['sourcePlugin']=c['plugin'];c['soundCompatibility']='decoded-controls-independent-source'
                    c['instrument']=dict(engine='flex',preset='imported-flex',flexPatch=decoded['patch'])
                    source['decodeStatus']='partial'
                    warn('FLEX '+c['name']+': прочитаны 45 контролов и сохранены 128 значений; Meat Loops использует собственный DSP. Поддержка макросов и custom limiter зависит от восстановленного пресета; исходный FLEX не исполняется.')
            if c['plugin'].casefold() == 'directwave' and source:
                decoded_map = decode_directwave_zones(base64.b64decode(source['data'], validate=True))
                if decoded_map:
                    c['sampleMap'] = decoded_map
                    c['kind'] = 'sample'
                    c['sourcePlugin'] = c['plugin']
                    c['soundCompatibility'] = 'decoded-partial'
                    source['decodeStatus'] = 'partial'
                    warn('DirectWave '+c['name']+': прочитаны зоны, диапазоны клавиш/velocity и исходные сэмплы; '
                         'поддерживаются gain/pan, forward loop, амплитудная ADSR и отдельные профили модуляции. '
                         'Низкочастотные фильтры и маршрутизация реализованы частично. '
                         'Независимый сэмплер Meat Loops воспроизводит карту зон; совпадение с FL DSP не подтверждено.')
                else:
                    warn('DirectWave '+c['name']+': карта зон этой версии не прочитана; '
                         'канал не воспроизводится, пока не назначен совместимый инструмент или сэмпл.')
            if c['plugin'].casefold()=='sytrus' and source:
                decoded=decode_sytrus(base64.b64decode(source['data']))
                if decoded:
                    c['sytrus']=decoded
                    source['decodeStatus']=decoded.get('status','partial')
                    if decoded.get('patch'):
                        c['kind']='synth';c['sourcePlugin']=c['plugin'];c['soundCompatibility']='decoded-partial'
                        c['instrument']=dict(engine='sytrus',preset='imported-sytrus',sytrusPatch=decoded['patch'])
                        warn('Sytrus '+c['name']+': матрица и операторы прочитаны; воспроизводит независимый ML FM6. Фильтры и огибающие приближённые; модификаторы формы, сложные модуляции, unison и внутренние эффекты поддержаны не полностью. Совпадение с FL DSP не подтверждено.')
                else:warn('Sytrus '+c['name']+': состояние этой версии не прочитано; сохранена явно обозначенная замена Meat Loops.')
            if c['plugin'].casefold() == 'harmor' and source:
                decoded = decode_harmor_state(base64.b64decode(source['data'], validate=True))
                if decoded:
                    c.update(kind='synth', sourcePlugin=c['plugin'], soundCompatibility='decoded-partial',
                             instrument=dict(engine='harmor', preset='imported-harmor', harmorPatch=decoded['patch']))
                    c['presetName'] = decoded['preset'] or c['name']
                    source['decodeStatus'] = 'partial'
                    for limitation in decoded['limitations']:
                        warn(c['name']+' · '+limitation)
            if c['plugin'].casefold() == 'kepler' and source:
                patch = decode_kepler_state(base64.b64decode(source['data'], validate=True))
                if patch:
                    c.update(kind='synth', sourcePlugin=c['plugin'], soundCompatibility='decoded-partial',
                             instrument=dict(engine='kepler', preset='imported-kepler', keplerPatch=patch))
                    source['decodeStatus'] = 'partial'
                    sequencer = ' Сохранённый арпеджиатор исполняется при воспроизведении.' if 'arpeggiator' in patch else ''
                    warn('Kepler '+c['name']+': прочитаны осциллятор, строй, огибающая, фильтры и режим chorus. Фильтр и chorus исполняются приближённо.'+sequencer)
            if c['plugin'].casefold() == '3x osc' and source:
                patch = decode_three_osc(base64.b64decode(source['data'], validate=True))
                if patch:
                    c.update(kind='synth', sourcePlugin=c['plugin'], soundCompatibility='decoded-partial',
                             instrument=dict(engine='threeOsc', preset='imported-threeOsc', threeOscPatch=patch))
                    source['decodeStatus'] = 'partial'
                    warn('3x Osc '+c['name']+': прочитаны формы, настройка, микс и огибающие громкости и высоты. Шкала времени и уровни независимого движка приближены.')
        unsupported = [c['name'] for c in channels.values() if c['kind']=='unsupported' and c['sourceType'] not in (3,5) and not c.get('midiOut')]
        if unsupported:
            warn('Исходные инструменты FL: '+', '.join(unsupported[:10])+('…' if len(unsupported)>10 else '')+'. Для них доступны явно обозначенные инструменты-замены Meat Loops; исходные пресеты не исполнены.')
        warn('Автономный Meat Loops: поддержанные автоматизация, slide, сэмплеры и эффекты исполняются независимо. Неизвестные инструменты/эффекты и swing не исполняются; совпадение с FL DSP не подтверждено.')
    if expressive_notes:
        warn(f'Нот с slide/fine pitch: {expressive_notes}. Slide исполняется по цветовым группам; тембры/кривые FL могут отличаться.')
    if invalid_notes:
        warn(f'Пропущено неподдерживаемых/некорректных нот: {invalid_notes}.')
    if chunks: warn('Неизвестные блоки: '+', '.join(chunks))

    mixer=parse_mixer_events(events,bpm=bpm,impulse_resolver=impulse_resolver)
    automation=parse_automation(events,channels,patterns,mixer,ppq)
    mixer['controllerLinks']=parse_peak_controller_links(events,mixer,ppq)
    if mixer['controllerLinks']:handled.update((227,230))
    for message in automation['warnings']:warn(message)
    if automation['lanes']:handled.update((227,234))
    if automation['recordedLanes']:handled.add(223)
    available_arrangements = list(dict.fromkeys(arr for arr, _, _ in playlist_blobs))
    active_arrangement = (selected_arrangement if selected_arrangement in available_arrangements else
                         available_arrangements[0] if available_arrangements else None)
    if selected_arrangement is not None and selected_arrangement not in available_arrangements and available_arrangements:
        warn('Сохранённая активная аранжировка не найдена; выбрана первая доступная.')
    for arr, payload, offset in playlist_blobs:
        if arr != active_arrangement or not payload: continue
        # FL 24.2 demo files already use the 80-byte format. Validate the
        # complete table instead of choosing a stride only from the version.
        candidates=[]
        for stride in ((32,60,80,88) if major == 26 else (32,60,80)):
            if len(payload)%stride:continue
            # FL 26.1.7 adds eight bytes after the established 80-byte record.
            # Only the observed neutral extension is admitted; unknown values
            # may change clip semantics and are not silently discarded.
            if stride == 88 and not all(payload[at+72:at+88] == bytes.fromhex('00000000ffffffff0000000000000000')
                                        for at in range(0,len(payload),stride)):continue
            if all(struct.unpack_from('<H',payload,at+4)[0]==20480 and
                   struct.unpack_from('<H',payload,at+12)[0]<=499 and
                   struct.unpack_from('<I',payload,at)[0]<=ppq*100_000 and
                   struct.unpack_from('<I',payload,at+8)[0]<=ppq*100_000
                   for at in range(0,len(payload),stride)):candidates.append(stride)
        if major < 7 or len(candidates)!=1:
            warn(f'Playlist @{offset}: неизвестная раскладка; доступен режим Pattern.')
            continue
        size=candidates[0]
        parsed=[]
        for at in range(0,len(payload),size):
            position, base, item, length, reverse_track = struct.unpack_from('<IHHIH',payload,at)
            if base != 20480 or reverse_track > 499 or position > ppq*100_000 or length > ppq*100_000:
                warn(f'Playlist @{offset}: неизвестные поля; блок не использован.')
                parsed=[]
                break
            track = (499 if parts >= (12,9,1) else 198)-reverse_track
            if track < 0: parsed=[];warn('Playlist: неизвестная нумерация дорожек.');break
            kind='pattern' if item > base else 'audio'
            ref=item-base if kind=='pattern' else item
            if kind=='audio' and channels.get(ref,{}).get('sourceType')==5:kind='automation'
            if kind == 'pattern':
                raw_start, raw_end = struct.unpack_from('<II',payload,at+24)
                start_offset = 0 if raw_start == 0xffffffff else raw_start
                end_offset = 0 if raw_end == 0xffffffff else raw_end
                if start_offset > ppq*100_000:
                    warn('Pattern clip с неизвестным offset пропущен.')
                    continue
            else:
                start_offset, end_offset = struct.unpack_from('<ff',payload,at+24)
                start_offset = 0 if start_offset == -1 else start_offset
                end_offset = 0 if end_offset == -1 else end_offset
                if not math.isfinite(start_offset) or not math.isfinite(end_offset):
                    warn('Audio clip с неизвестными offsets пропущен.')
                    continue
                if start_offset < 0 or end_offset < 0:
                    warn('Audio clip с отрицательными offsets пропущен.')
                    continue
            if size >= 80:
                scale = struct.unpack_from('<d',payload,at+64)[0]
                if not math.isclose(scale,1.0,rel_tol=0.000001):
                    warn('Playlist clips с time scaling пропущены.')
                    continue
            if (kind=='pattern' and ref not in patterns) or (kind=='audio' and (ref not in channels or not channels[ref]['samplePath'])):
                warn('Некоторые clips/automation в Playlist не поддержаны и пропущены.')
                continue
            source_audio = {}
            if kind == 'audio':
                # Modern audio clip windows are absolute source milliseconds,
                # unlike pattern ticks and automation beats. In the selected
                # FL 25 artifact 207 trimmed windows agree with the visible
                # lengths at project tempo (down to saved sample/tick rounding).
                # Never convert these through the current/automated BPM.
                # See research/stroll_playlist_20261019/FINDINGS.md.
                if (start_offset or end_offset) and major < 21:
                    warn('Обрезанные audio clips старого FLP пропущены: профиль смещения не подтверждён.')
                    continue
                if start_offset > 3_600_000 or end_offset > 3_600_000 or (end_offset and end_offset <= start_offset):
                    warn('Audio clip с некорректным окном источника пропущен.')
                    continue
                source_audio['sourceOffsetSeconds'] = start_offset / 1000
                if end_offset:
                    source_audio['sourceEndSeconds'] = end_offset / 1000
                if major>=25 and size>=80:
                    fade_in,curve_in,fade_out,curve_out,clip_gain=struct.unpack_from('<5f',payload,at+36)
                    envelope_flags=struct.unpack_from('<I',payload,at+56)[0]
                    if envelope_flags in (0x8008,0x8009,0x800a,0x800b,10) and math.isfinite(clip_gain) and 0<=clip_gain<=16:
                        source_audio['audioGain']=clip_gain
                        for enabled,seconds,curve,key in [(envelope_flags&1,fade_in,curve_in,'fadeInSeconds'),(envelope_flags&2,fade_out,curve_out,'fadeOutSeconds')]:
                            if enabled and math.isfinite(seconds) and 0<=seconds<=3_600_000:
                                if curve==0:source_audio[key]=seconds/1000
                                else:warn('Нелинейная форма fade аудиоклипа сохранена, но пока не исполнена.')
                # offset remains in ticks for the common Playlist model. Audio
                # source trim has its own unit-bearing fields above.
                start_offset = 0
            if kind=='automation':start_offset*=ppq
            if length:
                track_enabled = playlist_tracks.get(arr, {}).get(track, True)
                source_playlist = dict(recordSize=size, itemFlags=struct.unpack_from('<H',payload,at+18)[0],
                                       trackEnabled=track_enabled,
                                       offsetUnit='milliseconds' if kind == 'audio' else 'beats' if kind == 'automation' else 'ticks',
                                       offsetConfidence='inferred' if kind == 'audio' else 'observed',
                                       rawRecordBase64=base64.b64encode(payload[at:at+size]).decode('ascii'))
                if size >= 80:
                    source_playlist['sourceScale'] = scale
                parsed.append(dict(id=f'clip{len(clips)+len(parsed)}',kind=kind,ref=ref,start=position,length=length,
                                   track=track,offset=max(0,start_offset),muted=not track_enabled,
                                   sourcePlaylist=source_playlist,**source_audio))
            if len(parsed)>20000:raise ImportError('Слишком много clips.')
        clips.extend(parsed)
    playlist_status='imported' if clips else 'empty' if playlist_blobs and all(not blob for _,blob,_ in playlist_blobs) else 'unrecognized' if any(blob for _,blob,_ in playlist_blobs) else 'absent'
    if file_type == 0 and not clips:
        if playlist_status=='empty':warn('В исходном FLP Playlist пуст: сохранены паттерны без клипов аранжировки. Воспроизведение — в режиме PAT.')
        elif playlist_status=='absent':warn('В исходном FLP нет блока Playlist. Воспроизведение — в режиме PAT.')
        else:warn('Аранжировка не импортирована: нераспознанные данные Playlist. Воспроизведение — в режиме PAT.')
    if not note_count:
        warn('Нот не найдено. Можно добавить их в Piano Roll или включить шаги в Channel Rack.')
    for message in mixer['warnings']:
        if message.startswith('Parametric EQ 2:'):message='Parametric EQ 2: параметры прочитаны; форма фильтров, Q, фаза и oversampling в Meat Loops приближены.'
        elif message.startswith('Soft Clipper:'):message='Soft Clipper: параметры прочитаны; используется независимая реализация Meat Loops. Совпадение с оригинальным FL DSP не измерено.'
        elif message.startswith('Unsupported effect:'):message='Эффект пока не исполнен: '+message.split(':',1)[1].strip()
        elif message.startswith('Mixer built-in EQ'):message='Встроенный EQ микшера не плоский; его обработка пока не исполнена.'
        warn(message)
    for insert in mixer['inserts']:
        for effect in insert['effects']:effect['sourcePlugin']=effect['name']
    if mixer['inserts']:handled.update((98,204,213,225,235,236))
    if playlist_blobs:handled.update((99,100,233,238,241))
    counts=Counter(eid for eid,_,_ in events)
    ignored={str(eid):count for eid,count in counts.items() if eid not in handled}
    audio_channels={clip['ref'] for clip in clips if clip['kind']=='audio'}
    automated_channel_levels={target['id'] for lane in automation['lanes'] for link in lane['links']
                              if (target := link.get('target')) and target['scope']=='channel' and target['parameter']=='volume'}
    automated_channel_levels.update(target['id'] for pattern in patterns.values() for lane in pattern.get('automation', [])
                                    if (target := lane.get('target')) and target['scope']=='channel' and target['parameter']=='volume')
    for c in channels.values():
        # The default 78% Sampler knob is approximately -5.2 dB at the voice.
        # Treat that confirmed anchor as linear gain for a static note-only Sampler.
        if (file_type == 0 and major >= 8 and c['sourceType'] == 0 and c['kind'] == 'sample'
                and c['samplePath'] and not c['plugin'] and c['volume'] == 10000/12800
                and c['id'] not in audio_channels and c['id'] not in automated_channel_levels):
            c['volume'] = .55
        if c['sourceType'] in (3,5):
            c['muted'] = True
            if c['sourceType']==3:warn('Layer channels отключены: их поведение не реализовано.')
    return dict(schema='vital-project-v1',name=title,bpm=bpm,ppq=ppq,channels=list(channels.values()),patterns=list(patterns.values()),clips=clips,mixer=mixer,automation=automation['lanes'],
                report=dict(format='FSC' if file_type==16 else 'FLP',version=version,source=filename,sha256=hashlib.sha256(data).hexdigest(),
                            notes=note_count,events=len(events),unknownEventCounts=ignored,warnings=warnings,headerChannelCount=channel_count,scalarEncoding=scalar_profile,
                            playlist={'status':playlist_status,'blocks':len(playlist_blobs),'sourceBytes':sum(len(blob) for _,blob,_ in playlist_blobs),'importedClips':len(clips),
                                      'activeArrangement':active_arrangement,'savedArrangement':selected_arrangement,
                                      'arrangements':[{'id':arr,'name':arrangement_names.get(arr,'')} for arr in available_arrangements]},
                            stepNotes=sum(n.get('step',False) for pat in patterns.values() for n in pat['notes']),
                            automation={'lanes':len(automation['lanes']),'points':automation['pointCount'],'recordedLanes':automation['recordedLanes'],
                                        'supportedLinks':sum(link['supported'] for lane in automation['lanes'] for link in lane['links'])},
                            dependencies=[dict(channel=c['id'],name=c['name'],plugin=c['plugin'] or 'Unknown',kind=c['kind']) for c in channels.values() if c['kind']=='unsupported' and c['sourceType'] not in (3,5) and not c.get('midiOut')],
                            profile='legacy20' if major<=4 else 'modern24' if major>=8 else 'unsupported'))
