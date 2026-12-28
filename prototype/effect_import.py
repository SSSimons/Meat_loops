"""Bounded independent decoding of observed FL mixer/effect state profiles.

No native code is executed. Physical EQ controls are statically decoded, but
the independent Web Audio filters are approximations of proprietary EQ DSP.
"""
import base64
import math
import struct
from classic_effect_import import decode_balance, decode_delay2, decode_effector, decode_fast_dist, decode_filter
from transient_import import decode_transient
from multiband_import import decode_multiband
from motion_import import decode_motion
from insert_eq_import import EQ_PARAMETERS, decode_insert_eq
from dynamics_import import decode_limiter
from blood_import import decode_blood
from reverb_import import decode_legacy_reeverb, decode_reverb
from maximus_import import decode_maximus
from extra_effect_import import decode_extra_effect
from patcher_import import decode_patcher
from patcher_effect_import import decode_patcher_effect, decode_stereo_enhancer
from patcher_modulation_import import decode_patcher_modulation
from flangus_import import decode_flangus
from soundgoodizer_import import decode_soundgoodizer
from convolver_import import decode_convolver
from delay_bank_import import decode_delay_bank
from waveshaper_import import decode_waveshaper
from stroll_dynamics_import import decode_fruity_compressor, decode_delay3, decode_fruity_phaser
from hyperchorus_import import decode_hyperchorus
from vintage_phaser_import import decode_vintage_phaser
from stereo_shaper_import import decode_stereo_shaper
from vintage_chorus_import import decode_vintage_chorus
from distructor_import import decode_distructor
from peak_controller_import import decode_peak_controller
from fastlp_import import decode_fastlp
from pitch_shifter_import import decode_pitch_shifter
from spreader_import import decode_spreader
from panomatic_import import decode_panomatic
from pitcher_import import decode_pitcher
from love_philter_import import decode_love_philter
from equo_import import decode_equo
from squeeze_import import decode_squeeze
from emphasis_import import decode_emphasis

EQ_TYPES = ('disabled', 'lowpass', 'bandpass', 'highpass', 'notch', 'lowshelf', 'peaking', 'highshelf')
MIXER_PARAMETER_BANKS = (0x2000, 0x7000)


def mixer_gain(value):
    return math.expm1(math.log(11) * max(0, min(16000, value)) / 12800) / 10


def _decode_legacy_eq(payload):
    if len(payload) != 116:
        return None
    raw = struct.unpack('<29i', payload)
    if (any(not -1800 <= x <= 1800 for x in raw[:7])
            or any(not 0 <= x <= 65536 for x in raw[7:21])
            or any(not 0 <= x < len(EQ_TYPES) for x in raw[21:28])
            or not 0 <= raw[28] <= 256):
        return None
    bands = []
    for index, (gain, frequency, width, kind) in enumerate(zip(raw[:7], raw[7:14], raw[14:21], raw[21:28])):
        bandwidth = width / 65536
        # EQ v1 has a different frequency scale and Q law from EQ 2.
        hz = 10 + 159.9 * math.expm1(math.log(100) * frequency / 65536)
        if kind == 6:
            q = .1 + .0999 * math.expm1(math.log(1001) * bandwidth)
        elif kind in (1, 2, 3, 4):
            q = .1 + 18.9 * bandwidth
        else:
            q = math.sqrt(.5)
        bands.append(dict(index=index, enabled=kind != 0, type=EQ_TYPES[kind],
                          frequency=hz, gainDb=gain / 100, bandwidth=bandwidth, q=q,
                          order=2, qMode='single',
                          raw=dict(gain=gain, frequency=frequency, bandwidth=width, type=kind)))
    gain = 1.0 if raw[28] == 128 else math.expm1(math.log(11) * raw[28] / 128) / 10
    return dict(type='parametricEQ', bands=bands, outputGainDb=max(-36, 20 * math.log10(gain)) if gain else -36,
                outputMuted=raw[28] == 0, raw=dict(outputGain=raw[28]), implementationStatus='partial',
                fidelity='physical-controls-decoded-filter-shape-approximate',
                limitations=['Independent biquads; shelf bandwidth and native PCM response differ.'])


def decode_effect(name, payload, offset=0, bpm=120, _depth=0, *, impulse_resolver=None):
    result = dict(name=name, type='unsupported', enabled=True, wet=1,
                  sourceOffset=offset, approximate=True,
                  rawState=base64.b64encode(payload).decode('ascii'),
                  stateBytes=len(payload))
    if name in ('Fruity NoteBook','Fruity NoteBook 2','Fruity HTML NoteBook'):
        result.update(audioProcessing=False,role='project-notes')
    elif name in ('EQUO', 'Fruity Squeeze', 'Emphasis'):
        decoder = {'EQUO': decode_equo, 'Fruity Squeeze': decode_squeeze, 'Emphasis': decode_emphasis}[name]
        decoded = decoder(payload)
        if decoded:
            result.update(decoded)
        else:
            result['decodeWarning'] = 'Unsupported saved effect profile; original state retained.'
    elif name == 'Fruity Multiband Compressor':
        decoded=decode_multiband(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Multiband Compressor controls/profile; original state retained.'
    elif name == 'Transient Processor':
        decoded=decode_transient(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Transient Processor controls/profile; original state retained.'
    elif name == 'Fruity Filter':
        decoded=decode_filter(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Fruity Filter controls/profile; original state retained.'
    elif name == 'Fruity Fast Dist':
        decoded=decode_fast_dist(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Fast Dist controls/profile; original state retained.'
    elif name == 'Effector':
        decoded=decode_effector(payload,bpm)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Effector mode/modulation/gain profile; original state retained.'
    elif name == 'Fruity Delay Bank':
        decoded = decode_delay_bank(payload, bpm)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Delay Bank version, filter or grain controls.'
    elif name in ('Fruity Balance', 'Fruity Delay 2'):
        decoded = decode_balance(payload) if name == 'Fruity Balance' else decode_delay2(payload, bpm)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported saved utility/delay profile; original state retained.'
    elif name == 'Patcher':
        try:
            result.update(decode_patcher(payload, lambda n,p,o,d: decode_effect(n,p,o,bpm,d,impulse_resolver=impulse_resolver), offset, _depth))
        except (ValueError, struct.error, UnicodeError) as error:
            result['decodeWarning'] = str(error)
    elif name in ('Fruity Compressor','Fruity Delay 3','Fruity Phaser','Fruity WaveShaper','Fruity Convolver','Hyper Chorus','Vintage Phaser','Vintage Chorus','Distructor','Fruity Fast LP','Pitch Shifter','Fruity Peak Controller'):
        decoder={'Fruity Compressor':decode_fruity_compressor,'Fruity Delay 3':decode_delay3,
                 'Fruity WaveShaper':decode_waveshaper,'Fruity Convolver':lambda data:decode_convolver(data,impulse_resolver),
                 'Fruity Phaser':decode_fruity_phaser,'Hyper Chorus':decode_hyperchorus,'Vintage Phaser':decode_vintage_phaser,
                 'Vintage Chorus':decode_vintage_chorus,'Distructor':decode_distructor,'Fruity Fast LP':decode_fastlp,'Pitch Shifter':decode_pitch_shifter,'Fruity Peak Controller':decode_peak_controller}[name]
        decoded=decoder(payload)
        if decoded:
            result.update(decoded)
            if name=='Fruity Delay 3':result['bpm']=bpm
        else:result['decodeWarning']='Unsupported saved effect profile; original state retained.'
    elif name == 'Soundgoodizer':
        decoded=decode_soundgoodizer(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Soundgoodizer profile; original state retained.'
    elif name == 'Pitcher':
        decoded=decode_pitcher(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Pitcher MIDI/controller/reference/state profile; original state retained.'
    elif name == 'Fruity Love Philter':
        decoded=decode_love_philter(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Love Philter articulator/filter/WS profile; original state retained.'
    elif name == 'Fruity Flangus':
        decoded=decode_flangus(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Flangus saved profile; original state retained.'
    elif name in ('Fruity Flanger','Fruity Chorus'):
        decoded=decode_patcher_modulation(name,payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported modulation saved profile; original state retained.'
    elif name in ('Fruity PanOMatic','Fruity Stereo Shaper','Fruity Stereo Enhancer'):
        decoded=decode_patcher_effect(name,payload)
        if decoded is None and name=='Fruity PanOMatic':decoded=decode_panomatic(payload)
        if decoded is None and name=='Fruity Stereo Shaper':decoded=decode_stereo_shaper(payload,patcher=_depth>0)
        if decoded is None and name=='Fruity Stereo Enhancer':decoded=decode_stereo_enhancer(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Patcher utility profile; original state retained.'
    elif name=='Spreader':
        decoded=decode_spreader(payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported Spreader profile; original state retained.'
    elif name in ('Fruity Bass Boost','Frequency Splitter','Frequency Shifter','LuxeVerb'):
        decoded=decode_extra_effect(name,payload)
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported saved profile; original state retained.'
    elif name == 'Fruity Reeverb':
        decoded = decode_legacy_reeverb(payload)
        if decoded:
            result.update(decoded)
        else:
            result['decodeWarning'] = 'Unsupported original Reeverb controls/profile; original state retained.'
    elif name in ('Fruity Blood Overdrive','Fruity Reeverb 2','Maximus'):
        decoded=(decode_blood(payload) if name=='Fruity Blood Overdrive' else decode_reverb(payload,bpm) if name=='Fruity Reeverb 2' else decode_maximus(payload))
        if decoded:result.update(decoded)
        else:result['decodeWarning']='Unsupported or invalid saved effect profile; original state retained.'
    elif name == 'Fruity Soft Clipper' and len(payload) == 8:
        threshold, post = struct.unpack('<2I', payload)
        if threshold > 127 or post > 160:
            result['decodeWarning'] = 'Soft Clipper parameters exceed the observed public ranges.'
            return result
        result.update(type='softClipper', thresholdRaw=threshold, postRaw=post,
                      knee=threshold / 128, postGain=mixer_gain(post * 100),
                      fidelity='independent-transfer-not-null-tested-against-fl')
    elif name == 'Gross Beat':
        motion=decode_motion(payload)
        if motion:result.update(motion)
    elif name == 'Fruity Limiter':
        decoded=decode_limiter(payload)
        if decoded:result.update(decoded)
    elif name == 'Fruity Parametric EQ':
        decoded = _decode_legacy_eq(payload)
        if decoded:
            result.update(decoded)
        else:
            result['decodeWarning'] = 'Unsupported Parametric EQ controls/profile; original state retained.'
    elif name == 'Fruity Parametric EQ 2' and len(payload) in (305, 309, 350, 354):
        version = struct.unpack_from('<I', payload)[0]
        # SaveRestore v2 ends before the flag added by v3. Band mutes
        # were introduced in v4: older states initialize all seven to enabled.
        # v7 adds the final four-byte latency option also present in v8.
        if not ((version == 2 and len(payload) == 305) or
                (version == 3 and len(payload) == 309) or
                (version in (6, 8) and len(payload) in (350, 354)) or
                (version == 7 and len(payload) == 354)):
            result['decodeWarning'] = 'Unknown Parametric EQ 2 state version.'
            return result
        params = list(struct.unpack_from('<36i', payload, 4))
        if any(not -1800 <= n <= 1800 for n in params[:7]) or not -1800 <= params[35] <= 1800:
            result['decodeWarning'] = 'EQ gains exceed supported +/-18 dB.'
            return result
        if any(not 0 <= n <= 65536 for n in params[7:21]):
            result['decodeWarning'] = 'EQ frequency or bandwidth is outside its observed range.'
            return result
        if any(not 0 <= n <= 7 for n in params[21:28]) or any(not -3 <= n <= 3 for n in params[28:35]):
            result['decodeWarning'] = 'Unknown EQ filter type or order.'
            return result
        bands = []
        # SaveRestore in observed v6/v8 stores 36 active + 36 spare controls,
        # then metadata. Seven band mute toggles are packed at byte 318.
        band_mask = 127 if version < 4 else struct.unpack_from('<I', payload, 318)[0]
        ui_flags = 0 if version < 4 else payload[317]
        for index in range(7):
            kind = params[21 + index]
            bandwidth = params[14 + index] / 65536
            raw_order = params[28 + index]
            is_pass = kind in (1, 3)
            q_mode, q_base = 'single', math.sqrt(.5)
            if is_pass:
                q_mode = 'butterworth' if raw_order < 0 else 'single'
                q_base = (1 - bandwidth) ** 3 * 9.9 + .1
            elif kind == 6 and raw_order == 0:
                # A single PEQ2 bell stores bandwidth from 0.1 to 5 octaves.
                q_mode = 'octave'
                q_base = .5 / math.sinh(math.log(2) * .5 * (.1 + 4.9 * bandwidth))
            elif kind in (5, 7) and raw_order == 0 and abs(params[index]) <= 1800:
                q_mode = 'peq2Shelf'
                shelf_slope = (1 - bandwidth) * (98 / 57) + 1 / 3
                amplitude = 10 ** (params[index] / 4000)
                q_base = 1 / math.sqrt((amplitude + 1 / amplitude) * (1 / shelf_slope - 1) + 2)
            bands.append(dict(index=index, enabled=kind != 0 and bool(band_mask & (1 << index)),
                              type=EQ_TYPES[kind], frequency=20 * 1000 ** (params[7 + index] / 65536),
                              gainDb=params[index] / 100, bandwidth=bandwidth, q=q_base,
                              qMode=q_mode,
                              order=(abs(raw_order) + 1) * 2,
                              slope='steep' if raw_order < 0 else 'gentle' if raw_order > 0 else '12dB',
                              raw=dict(gain=params[index], frequency=params[7 + index],
                                       bandwidth=params[14 + index], type=kind, order=raw_order)))
        result.update(type='parametricEQ', bands=bands, outputGainDb=params[35] / 100,
                      version=version, linearPhase=bool(ui_flags & 1),
                      oversampling=2 if ui_flags & 2 else 1,
                      fidelity='physical-controls-decoded-filter-shape-approximate',
                      raw=dict(activeParams=params, spareParams=list(struct.unpack_from('<36i', payload, 148)),
                               bandMask=band_mask, metadataHex=payload[292:].hex()))
    return result


def parse_mixer_events(events,bpm=120,*,impulse_resolver=None):
    inserts = []
    warnings = []
    pending = None
    current = None
    mixer_params = []
    next_name = None

    def text(payload):
        try:
            return payload.decode('utf-16-le').rstrip('\0')
        except UnicodeDecodeError:
            return payload.rstrip(b'\0').decode('utf-8', 'replace')

    for event, payload, offset in events:
        if event == 236 and len(payload) >= 8:
            if len(inserts) >= 512:
                warnings.append('Mixer insert count exceeds the supported bound.')
                break
            flags = struct.unpack_from('<I', payload, 4)[0]
            current = dict(id=len(inserts), name=next_name or ('Master' if not inserts else 'Insert ' + str(len(inserts))),
                           enabled=bool(flags & 8), effectsEnabled=bool(flags & 4), effects=[],
                           volume=1, pan=0, routes=[], sourceOffset=offset, sourceFlags=flags)
            inserts.append(current)
            pending = None
            next_name = None
        elif event == 204 and current is not None:
            # Name precedes its insert flags, after the previous insert output.
            next_name = text(payload)
        elif event == 201 and current is not None:
            pending = dict(name=text(payload), offset=offset, data=None)
        elif event == 213 and current is not None and pending is not None:
            pending['data'] = payload
            pending['dataOffset'] = offset
        elif event == 98 and current is not None and len(payload) == 2:
            slot = int.from_bytes(payload, 'little')
            if pending is not None and pending['data'] is not None:
                effect = decode_effect(pending['name'], pending['data'], pending['dataOffset'],bpm,impulse_resolver=impulse_resolver)
                effect['slot'] = slot
                effect['pluginEventOffset'] = pending['offset']
                current['effects'].append(effect)
                if effect['type'] == 'unsupported':
                    warnings.append('Unsupported effect: ' + pending['name'])
            pending = None
        elif event == 235 and current is not None:
            current['sourceRoutingHex'] = payload.hex()
            current['routes'] = [dict(to=index, amount=1) for index, enabled in enumerate(payload[:512]) if enabled]
        elif event == 225:
            if len(payload) % 12:
                warnings.append('Mixer parameter event is not an exact 12-byte record sequence.')
                continue
            for position in range(0, min(len(payload), 12 * 20000), 12):
                _, parameter, namespace, address, value = struct.unpack_from('<IBBHi', payload, position)
                mixer_params.append((parameter, namespace, address, value, offset + position))

    # Event 225 uses the same 64-address insert stride in both observed banks.
    # Fader and pan records anchor the bank even if other parameter groups are
    # present. Partial state blocks may contain only slots, EQ or sends.
    def addresses_in(bank):
        return [(parameter, namespace, address - bank)
                for parameter, namespace, address, _, _ in mixer_params
                if namespace in (31, 32) and bank <= address < bank + 64 * len(inserts)]

    in_bank = {bank: addresses_in(bank) for bank in MIXER_PARAMETER_BANKS}
    anchored = [bank for bank, rows in in_bank.items() if any(
        namespace == 31 and parameter in (192, 193) and address % 64 == 0
        for parameter, namespace, address in rows)]
    candidates = anchored or [bank for bank, rows in in_bank.items() if rows]
    bank = candidates[0] if len(candidates) == 1 else None
    if len(candidates) > 1:
        warnings.append('Mixer parameter address bank ambiguous; static parameters left at defaults.')

    by_id = {insert['id']: insert for insert in inserts}
    eq_values={}
    for parameter, namespace, address, value, offset in mixer_params:
        # The final 0xed40 block is the special current insert, not master/53.
        if bank is None or namespace not in (31,32) or not bank <= address < bank + 64 * len(inserts):
            continue
        insert_id, slot = divmod(address - bank, 64)
        insert = by_id.get(insert_id)
        if insert is None:
            continue
        if namespace==32:
            for route in insert['routes']:
                if route['to']==parameter:
                    route.update(amount=mixer_gain(value),sourceRaw=value,kind='sidechain' if value==0 else 'audio')
        elif parameter in (0, 1):
            for effect in insert['effects']:
                if effect['slot'] == slot:
                    effect['enabled' if parameter == 0 else 'wet'] = bool(value) if parameter == 0 else max(0, min(1, value / 12800))
                    effect['enabledSourceRaw' if parameter == 0 else 'wetSourceRaw'] = value
        elif parameter == 192:
            insert['volume'] = mixer_gain(value)
            insert['sourceVolumeRaw'] = value
        elif parameter == 193:
            insert['pan'] = max(-1, min(1, value / 6400))
            insert['sourcePanRaw'] = value
        elif 64 <= parameter < 192:
            target = parameter - 64
            for route in insert['routes']:
                if route['to'] == target:
                    route['amount'] = mixer_gain(value)
                    route['sourceRaw'] = value
        elif parameter in EQ_PARAMETERS:
            eq_values.setdefault(insert_id,{})[parameter]=value
    for insert in inserts:
        if insert['id'] in eq_values:
            insert['eq']=decode_insert_eq(eq_values[insert['id']])
            if any(b['gainDb'] for b in insert['eq']['bands']):warnings.append('Insert EQ: gain decoded; frequency and resonance conversion are approximate.')
        if insert['id'] == 0:
            insert['routes'] = []
        insert['effects'].sort(key=lambda effect: effect['slot'])
        for effect in insert['effects']:
            if effect.get('implementationStatus')=='partial':
                warnings.append(effect['name']+': independent partial DSP; see FX limitations.')
            if effect['type']=='patcher':
                # The upper bytes of an external audio port select an incoming
                # mixer route, not a local Patcher node or an absolute insert.
                for node in effect['graph']['nodes']:
                    ordinal=node.get('detectorOrdinal')
                    if ordinal is None:continue
                    incoming=sorted(i['id'] for i in inserts if any(r['to']==insert['id'] for r in i['routes']))
                    if not 1<=ordinal<=len(incoming):
                        effect['type']='unsupported'
                        effect['decodeWarning']='Patcher detector source could not be resolved.'
                        warnings.append(effect['decodeWarning'])
                        break
                    node['effect']['sidechainFrom']=incoming[ordinal-1]
            if effect['type']=='sidechainCompressor':
                incoming=sorted(i['id'] for i in inserts if any(r['to']==insert['id'] for r in i['routes']))
                ordinal=effect['sidechainOrdinal'];effect['sidechainFrom']=incoming[ordinal-1] if 0<ordinal<=len(incoming) else None
                if ordinal and effect['sidechainFrom'] is None:effect['enabled']=False;warnings.append('Sidechain source index could not be resolved; compressor disabled.')
                warnings.append('Fruity Limiter: independent RMS compressor, peak limiter/lookahead and gate; raw ratio/time scales and DSP equivalence remain approximate.')
            if effect['type']=='grossMotion':warnings.append('Gross Beat: envelope banks, attack/release and click reduction decoded. Independent time interpolation and curves; attack compensation and tension adjustment are partial.')
            if effect['type'] == 'parametricEQ':
                warnings.append('Parametric EQ 2: decoded controls; independent filter order/Q/phase are approximate.')
            if effect['type'] == 'softClipper':
                warnings.append('Soft Clipper: independent transfer; native DSP equivalence has not been measured.')
            if effect['type'] in ('bloodOverdrive','reeverb2','maximus'):
                warnings.append(effect['name']+': saved controls decoded; independent processing, native DSP/impulse response/aliasing equivalence not measured.')
    return dict(inserts=inserts, warnings=list(dict.fromkeys(warnings)),
                profile=f'observed-mixer-{bank:#06x}' if bank is not None else 'unidentified-mixer-bank',
                sourceParameterAddressBase=bank, approximate=True)
