"""Independent bounded decoding of FL automation data; never executes plugins.

References and the observed modern address profile are in AUTOMATION_MIXER.md.
Opaque links/curve flags remain visible rather than being bound by their names.
"""
import math
import struct

MAX_POINTS = 100_000


def target_for(tag, channels, mixer):
    parameter, address = tag & 65535, tag >> 16
    if tag == 0x40000005:
        return dict(scope='tempo', parameter='bpm')
    # Explicit approximate substitute profile for this exact saved FLEX patch.
    # Macro meanings vary by preset; never apply globally or guess by lane name.
    c=channels.get(address,{})
    if c.get('plugin','').casefold()=='flex' and c.get('flex',{}).get('profile')=='flex-v1-controls128' and parameter==0x8012:
        return dict(scope='channel',id=address,parameter='flexCutoff')
    if c.get('plugin')=='FLEX' and c.get('sourcePluginState',{}).get('sha256')=='fa421abb4b1d20bcf8f9d18ec73a4b2f144988adb9aed4cce67f2486cb4158f5' and parameter in (0x800a,0x800b):
        return dict(scope='channel',id=address,parameter='highpass' if parameter==0x800a else 'timbre',approximate=True)
    base=mixer.get('automationAddressBase',0x7000)
    if base is not None and base <= address < base + 64*501:
        insert_id, slot = divmod(address-base, 64)
        insert = next((i for i in mixer['inserts'] if i['id'] == insert_id), None)
        if insert is None:
            return None
        if parameter in (0x1fc0, 0x1fc1):
            return dict(scope='insert', id=insert_id, parameter='volume' if parameter == 0x1fc0 else 'pan')
        if 0x1f40 <= parameter < 0x1fc0:
            return dict(scope='send', id=insert_id, to=parameter-0x1f40, parameter='amount')
        if 0x2000<=parameter<0x2000+501:
            return dict(scope='send',id=insert_id,to=parameter-0x2000,parameter='amount')
        effect = next((e for e in insert['effects'] if e['slot'] == slot), None)
        if effect and effect['type'] != 'unsupported':
            common = dict(scope='effect', id=insert_id, slot=slot)
            if parameter in (0x1f00, 0x1f01):
                return dict(**common, parameter='enabled' if parameter == 0x1f00 else 'wet')
            if effect['type']=='patcherGain' and effect.get('name')=='Fruity Balance' and parameter==0x8001:
                return dict(**common,parameter='volume')
            if effect['type']=='reeverb2' and effect.get('name')=='Fruity Reeverb' and parameter in (0x8008,0x8009):
                return dict(**common,parameter='dry' if parameter==0x8008 else 'wetLevel')
            if effect['type']=='frequencyShifter' and parameter in (0x8000,0x8002,0x8006):
                return dict(**common,parameter={0x8000:'shiftMix',0x8002:'shiftPosition',0x8006:'shiftFeedback'}[parameter])
            if effect['type']=='delay2' and 0x8000<=parameter<=0x8007:
                return dict(**common,parameter=['inputPan','inputGain','dryGain','feedback','delayBeats','stereoOffset','delayMode','cutoff'][parameter-0x8000])
            if effect['type']=='delayBank' and 0x8000<=parameter<=0x8003:
                return dict(**common,parameter=('dryLevel','wetLevel','inputLevel','feedbackLevel')[parameter-0x8000])
            if effect['type'] in ('effectorCrusher','effectorReverb','effectorVowel') and 0x8002<=parameter<=0x8004:
                return dict(**common,parameter=('mix','x','y')[parameter-0x8002])
            if effect['type']=='delay3':
                field={0:'inputGain',7:'spread',11:'diffusionAmount',12:'diffusionSpread',14:'feedback',16:'cutoffControl',17:'resonance',18:'distortion',21:'rateReductionControl',22:'bitReductionControl',23:'wetGain',24:'tone',25:'dryGain'}.get(parameter-0x8000)
                if field:return dict(**common,parameter=field)
            if effect['type']=='fastDist' and 0x8000<=parameter<=0x8004:
                return dict(**common,parameter=['preRaw','thresholdRaw','mode','mixRaw','postRaw'][parameter-0x8000])
            if effect['type']=='waveshaper' and 0x8000<=parameter<=0x8002:
                return dict(**common,parameter=['preRaw','mixRaw','postRaw'][parameter-0x8000])
            if effect['type']=='fruityFilter' and 0x8000<=parameter<=0x8005:
                return dict(**common,parameter=['cutoff','resonance','lowpass','bandpass','highpass','doubleFilter'][parameter-0x8000])
            if effect['type']=='transientProcessor' and 0x8000<=parameter<=0x8008:
                return dict(**common,parameter=['attackRaw','driveRaw','releaseRaw','gainRaw','attackShape','releaseShape','splitRaw','balanceRaw','processEnabled'][parameter-0x8000])
            if effect['type']=='fastLP' and parameter in (0x8000,0x8001):
                return dict(**common,parameter='cutoff' if parameter==0x8000 else 'resonance')
            if effect['type']=='pitchShifter' and parameter==0x8001 and effect.get('engine')=='fft':
                return dict(**common,parameter='formantCents')
            if effect['type']=='pitchShifter' and (parameter==0x8003 or parameter==0x8000 and effect.get('engine')=='granular'):
                return dict(**common,parameter='mix' if parameter==0x8003 else 'pitchCents')
            if effect['type']=='pitcher' and parameter in (0x8000,0x8002,0x8003):
                return dict(**common,parameter={0x8000:'speed',0x8002:'gender',0x8003:'fineCents'}[parameter])
            if effect['type']=='lovePhilter' and parameter in (0x8006,0x8007):
                return dict(**common,parameter='modX' if parameter==0x8006 else 'modY')
            if effect['type']=='lovePhilter' and 0x8008<=parameter<0x8167:
                bank,control=divmod(parameter-0x8008,44)
                if control in (0,1,2) and any(b['index']==bank for b in effect['banks']):
                    return dict(**common,parameter=f'bank{bank}'+{0:'CutoffAmount',1:'Cutoff',2:'Resonance'}[control])
            if effect['type'] == 'parametricEQ' and 0x8000 <= parameter <= 0x800d:
                index = parameter-0x8000
                return dict(**common, parameter='gainDb' if index < 7 else 'frequency', band=index % 7)
    elif address in channels and parameter in (0, 1):
        return dict(scope='channel', id=address, parameter={0:'volume', 1:'pan'}[parameter])
    return None


def mixer_address_profile(events, channels, mixer):
    # Infer only from tags with a real matching object, never a track name or
    # file hash. Both verified banks remain available; ambiguity stays opaque.
    tags=set();link_count=recorded_count=0
    for eid,payload,_ in events:
        if eid==227 and len(payload)%20==0:
            link_count+=len(payload)//20
            if link_count>10000:raise ValueError('Too many automation links.')
            tags.update(struct.unpack_from('<I',payload,at+8)[0] for at in range(0,len(payload),20))
        elif eid==223 and len(payload)%12==0:
            recorded_count+=len(payload)//12
            if recorded_count>MAX_POINTS:raise ValueError('Too many recorded automation events.')
            tags.update(struct.unpack_from('<I',payload,at+4)[0] for at in range(0,len(payload),12))
    scores={}
    for base in (0x2000,0x7000):
        probe={**mixer,'automationAddressBase':base}
        scores[base]=sum(bool((t:=target_for(tag,channels,probe)) and t['scope'] in ('insert','send','effect')) for tag in tags)
    present=[base for base,count in scores.items() if count]
    return present[0] if len(present)==1 else None if present else 0x7000


def parse_automation(events, channels, patterns, mixer, ppq):
    links, blobs, warnings, recorded, ranges = {}, {}, [], [], {}
    mixer['automationAddressBase']=mixer_address_profile(events,channels,mixer)
    if mixer['automationAddressBase'] is None:warnings.append('Automation mixer address bank ambiguous; mixer targets remain unbound.')
    current, pattern = None, 1
    point_total = 0
    link_total = 0
    for eid, payload, offset in events:
        if eid == 64:
            current = int.from_bytes(payload, 'little')
        elif eid in (98, 236):
            current = None
        elif eid == 65:
            pattern = max(1, int.from_bytes(payload, 'little'))
        elif eid == 227:
            if len(payload) % 20:
                warnings.append('Automation link: неизвестный размер; привязка не исполнена.')
                continue
            for at in range(0, len(payload), 20):
                source = struct.unpack_from('<H', payload, at+2)[0]
                tag = struct.unpack_from('<I', payload, at+8)[0]
                link_total += 1
                if link_total>10000 or len(links.get(source, []))>=512:
                    raise ValueError('Too many automation links.')
                links.setdefault(source, []).append(dict(tag=tag, sourceOffset=offset+at))
        elif eid == 234 and current is not None:
            blobs[current] = (payload, offset)
        elif eid == 219 and current is not None and len(payload) >= 8:
            ranges[current] = struct.unpack_from('<ii', payload)
        elif eid == 223:
            if len(payload) % 12:
                warnings.append('Recorded automation: неизвестный размер записи.')
                continue
            for at in range(0, len(payload), 12):
                tick, tag, raw = struct.unpack_from('<III', payload, at)
                if tick > ppq*100000:
                    raise ValueError('Recorded automation position exceeds limit.')
                recorded.append((pattern, tick, tag, raw))
                if len(recorded) > MAX_POINTS:
                    raise ValueError('Too many recorded automation events.')
    lanes = []
    for cid, (payload, offset) in blobs.items():
        if channels.get(cid, {}).get('sourceType') != 5:
            continue
        if len(payload) < 21:
            warnings.append('Automation channel '+str(cid)+': обрезан заголовок.')
            continue
        count = struct.unpack_from('<I', payload, 17)[0]
        point_total += count
        if count > MAX_POINTS or point_total > MAX_POINTS or 21+24*count > len(payload):
            raise ValueError('Invalid or oversized automation points.')
        points, position, approximate = [], 0.0, False
        for i in range(count):
            delta, value, tension, flags = struct.unpack_from('<ddfI', payload, 21+24*i)
            if not all(math.isfinite(x) for x in (delta, value, tension)) or delta < 0 or not -.001 <= value <= 1.001 or abs(tension) > 1.001:
                raise ValueError('Invalid automation point.')
            position += delta*ppq
            if position > ppq*100000:
                raise ValueError('Automation position exceeds limit.')
            single=(flags & 0xffff)==0 and ((flags>>16)&255)<=1 and (flags>>24) in (0,1,2,255)
            curved = abs(tension) > 1e-6
            approximate |= not single
            curve='flCurve' if single and curved else 'linear' if single else 'curve'
            points.append(dict(tick=position, value=max(0, min(1, value)), tension=tension,
                               curve=curve, sourceFlags=flags))
        targets = []
        for link in links.get(cid, []):
            target = target_for(link['tag'], channels, mixer)
            if target and target['scope']=='tempo':
                # Admit the observed flat spans / duplicate-time jumps only.
                # Smooth BPM ramps need integration of tempo, not BPM sampling.
                if any(b['tick']>a['tick'] and abs(b['value']-a['value'])>1e-7 for a,b in zip(points,points[1:])):target=None
            if target and target.get('approximate'):warnings.append('Автоматизация '+channels[cid]['name']+': явно приближённая замена макроса FLEX фильтром Meat Loops; исходный синтез не восстановлен.')
            targets.append(dict(**link, target=target, supported=target is not None))
        lfo_raw = struct.unpack_from('<i', payload, 4)[0]
        # 64 occurs on every observed disabled-LFO blob; preserve rather than
        # claiming that this scalar alone proves enabled LFO behavior.
        lane = dict(id='auto'+str(cid), channel=cid, name=channels[cid]['name'], points=points,
                    links=targets, enabled=not channels[cid].get('muted',False), sourceOffset=offset, lfoAmountRaw=lfo_raw,
                    minRaw=0, maxRaw=12800, approximateCurves=approximate,
                    trailerBytes=len(payload)-(21+24*count))
        if cid in ranges:
            lane['minRaw'], lane['maxRaw'] = ranges[cid]
            if any(abs(x)>12800 for x in ranges[cid]):
                lane['enabled']=False;warnings.append('Automation Min/Max вне подтверждённого диапазона; lane отключена.')
        if any(t.get('target',{}).get('scope')=='tempo' for t in targets if t.get('target')):
            lane['valueDomain']='flNormalizedTempo'
        lanes.append(lane)
        if not targets or any(not t['supported'] for t in targets):
            warnings.append('Автоматизация '+lane['name']+': неизвестная цель сохранена, но не исполнена.')
        if approximate:
            warnings.append('Автоматизация '+lane['name']+': сложная FL-кривая приближена независимой интерполяцией.')
    grouped = {}
    for pat, tick, tag, raw in recorded:
        target = target_for(tag, channels, mixer)
        # Only these recorded-value domains are currently established. A clip
        # target address alone does not establish its recorded Events encoding.
        if target and target['scope']=='effect' and target['parameter']=='volume':
            target=None
        if target and target['scope'] != 'tempo' and target['parameter'] not in ('volume','pan'):
            target = None
        if target is None:
            warnings.append('Recorded automation: неизвестные цели сохранены, но не исполнены.')
        if target is None:
            value = 0  # opaque sourceRaw is retained without inventing a value domain
        elif target['scope'] == 'tempo':
            value = raw/1000
            if not 10 <= value <= 999:
                raise ValueError('Invalid automated tempo.')
        elif target and target['parameter'] == 'pan':
            value = max(0, min(1, (struct.unpack('<i', struct.pack('<I', raw))[0]+6400)/12800))
        elif target and target['parameter'] == 'volume':
            value = max(0, min(1.25, raw/12800))
        else:
            value = struct.unpack('<f', struct.pack('<I', raw))[0]
            if not math.isfinite(value):
                warnings.append('Recorded automation: неконечное значение пропущено.');continue
        row = grouped.setdefault((pat, tag), dict(id=f'recorded-{pat}-{tag}', pattern=pat,
            name=f'Events {tag:08x}', target=target, points=[], enabled=target is not None))
        row['points'].append(dict(tick=tick, value=value, curve='hold', sourceRaw=raw))
    for row in grouped.values():
        row['points'].sort(key=lambda p:p['tick'])
        if row['pattern'] in patterns:
            patterns[row['pattern']].setdefault('automation', []).append(row)
    return dict(lanes=lanes, warnings=list(dict.fromkeys(warnings)),
                pointCount=point_total+len(recorded), recordedLanes=len(grouped), profile='remote-'+(hex(mixer['automationAddressBase']) if mixer['automationAddressBase'] is not None else 'ambiguous'))

