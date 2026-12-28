"""Read a bounded Live Set as editable MIDI, without loading linked files or devices."""
from bisect import bisect_right
import gzip
import io
import math
import xml.etree.ElementTree as ET
import zlib
from collections import Counter
from pathlib import PureWindowsPath

PPQ = 9600
MAX_BEATS = 100000
MAX_XML = 32 * 1024**2
BAD = 'ALS · XML'
LIMIT = 'ALS · project limit'


def _root(data):
    if len(data) > 64 * 1024**2:
        raise ValueError(LIMIT)
    try:
        if data.startswith(b'\x1f\x8b'):
            with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
                data = stream.read(MAX_XML + 1)
        if len(data) > MAX_XML or data.count(b'<') > 800000:
            raise ValueError(LIMIT)
        # Parse only UTF-8 data, with no DTD, entities, includes or processing instructions.
        xml = data.decode('utf-8-sig').lstrip()
        if xml.startswith('<?xml '):
            _, end, xml = xml.partition('?>')
            if not end:
                raise ValueError(BAD)
        if '<!DOCTYPE' in xml or '<!ENTITY' in xml or '<?' in xml or '\0' in xml:
            raise ValueError(BAD)
        depth = 0
        parser = ET.iterparse(io.StringIO(xml), events=('start', 'end'))
        for event, _ in parser:
            depth += 1 if event == 'start' else -1
            if depth > 128:
                raise ValueError(LIMIT)
        return parser.root
    except (OSError, EOFError, zlib.error, ET.ParseError, UnicodeError) as exc:
        raise ValueError(BAD) from exc


def value(node, path, default=''):
    item = node.find(path)
    return item.get('Value', default) if item is not None else default


def number(raw):
    x = float(raw)
    if not math.isfinite(x) or abs(x) > MAX_BEATS:
        raise ValueError('ALS · range')
    return x


def ticks(beats):
    return round(beats * PPQ)


def midi_pattern(clip, channel, name, session, counts, budget):
    onset = number(value(clip, 'CurrentStart', clip.get('Time', '0')))
    end = number(value(clip, 'CurrentEnd', onset))
    left = number(value(clip, 'Loop/LoopStart', '0'))
    right = number(value(clip, 'Loop/LoopEnd', end - onset))
    marker = left + number(value(clip, 'Loop/StartRelative', '0'))
    loop = value(clip, 'Loop/LoopOn') == 'true' and right > left
    span = right - left if session and loop else end - onset
    if span <= 0 or onset < 0 or ticks(span) < 1:
        counts['Clip'] += 1
        return None
    if span > MAX_BEATS or onset + span > MAX_BEATS:
        raise ValueError(LIMIT)
    # Represent the repeating body once. A pickup before the loop is a separate
    # one-shot segment. Shorter-than-one-beat cycles need explicit repetitions.
    window = right - left
    if loop and ticks(window) < 1:
        raise ValueError('ALS · loop')
    if loop and marker >= right:
        marker = left + (marker - left) % window
    pickup = min(span, max(0, left - marker)) if loop else 0
    body = span - pickup
    compact = loop and ticks(window) >= PPQ and not session
    groups = [[], []]
    offset = max(0, ticks(marker-left)) if loop else 0

    def add(part, key, start, stop, velocity):
        start, stop = ticks(start), ticks(stop)
        if start >= stop:
            return
        if stop-start>4096*PPQ:
            raise ValueError(LIMIT)
        budget[0] += 1
        if budget[0] > 100000:
            raise ValueError(LIMIT)
        groups[part].append(dict(channel=channel, start=start, length=stop-start, key=key,
                                 velocity=velocity, pan=0, finePitch=120, flags=0))

    for track in clip.iterfind('Notes/KeyTracks/KeyTrack'):
        key = int(value(track, 'MidiKey', '-1'))
        if not 0 <= key <= 127:
            raise ValueError('ALS · MIDI key')
        for note in track.iterfind('Notes/MidiNoteEvent'):
            if note.get('IsEnabled') == 'false':
                counts['Muted note'] += 1
                continue
            start = number(note.get('Time', '0'))
            stop = start + number(note.get('Duration', '0'))
            vel = max(1, min(127, round(number(note.get('Velocity', '100')))))
            if note.get('Probability', '1') not in ('1', '1.0'):
                counts['Probability'] += 1
            if not loop:
                add(1, key, max(0,start-marker), min(span,stop-marker), vel)
                continue
            if pickup:
                add(0, key, max(0,start-marker), min(pickup,stop-marker), vel)
            if body <= 0 or start < left or start >= right:
                continue
            budget[1] += math.ceil(body/window) + 1
            if budget[1] > 400000:
                raise ValueError(LIMIT)
            if compact:
                add(1, key, start-left, min(stop,right)-left, vel)
            else:
                position = start - max(marker,left)
                while position < body:
                    add(1, key, max(0,position), min(body,position+min(stop,right)-start), vel)
                    position += window
    parts = []
    for index, notes in enumerate(groups):
        if not notes:
            continue
        length = ticks(pickup if index == 0 else body)
        natural = ticks(window) if index and compact else length
        if not length or natural > ticks(MAX_BEATS):
            raise ValueError(LIMIT)
        notes.sort(key=lambda n:(n['start'],n['key']))
        parts.append((dict(name=(value(clip, 'Name') or name)[:160], length=natural, notes=notes),
                      ticks(onset)+(ticks(pickup) if index else 0), length, offset if index and compact else 0))
    return parts


def _track_settings(track):
    mixer = 'DeviceChain/Mixer/'
    volume = number(value(track,mixer+'Volume/Manual','1'))
    pan = number(value(track,mixer+'Pan/Manual','0'))
    return dict(mixerInsert=0,volume=max(0,min(1.5,volume)),pan=max(-1,min(1,pan)),
                muted=value(track,mixer+'Speaker/Manual','true')=='false')


def _return_effect(device,bpm):
    # Approximate the time and level controls with independent DSP. No device
    # state, external plug-in, or original impulse response is loaded.
    def setting(key,default):
        return number(value(device,key+'/Manual',str(default)))

    common=dict(name='Live · '+device.tag,wet=1,enabled=True,approximate=True,
                implementationStatus='partial',sourcePlugin=device.tag)
    if device.tag=='Reverb' and value(device,'FreezeOn/Manual')!='true':
        mix=max(0,min(1,setting('MixDirect',1)))
        return dict(**common,type='reeverb2',decay=max(.05,min(20,setting('DecayTime',1500)/1000)),
                    predelay=max(0,min(2,setting('PreDelay',0)/1000)),dry=1-mix,
                    early=.25*mix*max(0,min(2,setting('MixReflect',1))),
                    wetLevel=mix*max(0,min(2,setting('MixDiffuse',1))),
                    diffusion=max(0,min(1,setting('AllPassGain',.75))),
                    damping=setting('ShelfHiFreq',6000) if value(device,'ShelfHighOn/Manual')=='true' else 0)
    if device.tag not in ('Delay','CrossDelay') or value(device,'Freeze/Manual')=='true':
        return None
    modern=device.tag=='Delay'
    times=[]
    for side in ('Left','Right'):
        short=side[0]
        if value(device,('DelayLine_Sync'+short if modern else 'SyncMode'+side)+'/Manual')=='true':
            step=setting('DelayLine_SyncedSixteenth'+short if modern else 'BeatDelayEnum'+short,-1)
            if step not in range(8):
                return None
            beats=(1,2,3,4,5,6,8,16)[int(step)]/4
        else:
            seconds=setting('DelayLine_Time'+short,-1) if modern else setting('MsDelay'+side,-1)/1000
            beats=seconds*bpm/60
        if not 0<beats<=4:
            return None
        times.append(beats)
    if value(device,('DelayLine_Link' if modern else 'Linked')+'/Manual')=='true':
        times[1]=times[0]
    offset=(times[1]-times[0])*60/bpm
    if abs(offset)>.5:
        return None
    mix=max(0,min(1,setting('DryWet',1)))
    ping=value(device,'DelayLine_PingPong/Manual')=='true'
    return dict(**common,type='delay2',delayBeats=min(times),stereoOffset=offset,bpm=bpm,
                feedback=max(0,min(.95,setting('Feedback',.25))),delayMode=2 if ping else 0,
                cutoff=1,inputPan=0,inputGain=mix,dryGain=1-mix)


def _groups(live,counts,bpm):
    specs = list(live.iterfind('Tracks/GroupTrack'))
    returns=list(live.iterfind('Tracks/ReturnTrack'))
    if len(specs)+len(returns)>500:
        raise ValueError(LIMIT)
    index = {t.get('Id'):i+1 for i,t in enumerate(specs)}
    if len(index)!=len(specs) or None in index:
        raise ValueError(BAD)

    def output(track):
        target=value(track,'DeviceChain/AudioOutputRouting/Target')
        if target and target not in ('AudioOut/GroupTrack','AudioOut/Group'):
            if target not in ('AudioOut/Main','AudioOut/Master'):
                counts['Routing']+=1
            return 0
        return index.get(value(track,'TrackGroupId'),0)

    inserts=[dict(id=0,name='Master',effects=[])]
    for i,track in enumerate(specs,1):
        parent=output(track)
        settings=_track_settings(track)
        name=value(track,'Name/UserName') or value(track,'Name/EffectiveName') or 'Group '+str(i)
        inserts.append(dict(id=i,name=name[:160],effects=[],volume=settings['volume'],pan=settings['pan'],
                            enabled=not settings['muted'],routes=[dict(to=parent,amount=1)]))
    for i in range(1,len(inserts)):
        visited=set()
        while i:
            if i in visited:
                raise ValueError('ALS · GroupTrack')
            visited.add(i)
            i=inserts[i]['routes'][0]['to']
    # A send addresses the return by slot order, not by Live's Track Id.
    # Never play an unsupported wet return as a second dry signal.
    base=len(inserts)
    for slot,track in enumerate(returns):
        settings=_track_settings(track)
        effects=[]
        blocked=False
        for device in track.iterfind('DeviceChain/DeviceChain/Devices/*'):
            if value(device,'On/Manual')=='false':
                continue
            fx=_return_effect(device,bpm)
            if not fx or len(effects)>=10:
                blocked=True
                continue
            fx['slot']=len(effects)
            effects.append(fx)
            counts['Devices']-=1
            counts['Return FX ≈']+=1
        if blocked:
            counts['Return muted']+=1
        name=value(track,'Name/UserName') or value(track,'Name/EffectiveName') or 'Return '+str(slot+1)
        inserts.append(dict(id=base+slot,name=name[:160],effects=effects,volume=settings['volume'],
                            pan=settings['pan'],enabled=not (settings['muted'] or blocked),
                            routes=[dict(to=0,amount=1)]))

    def sends(track):
        result={}
        for pos,holder in enumerate(track.iterfind('DeviceChain/Mixer/Sends/TrackSendHolder')):
            if value(holder,'EnabledByUser')=='false':
                continue
            amount=number(value(holder,'Send/Manual','0'))
            slot=int(holder.get('Id',pos))
            if amount<=.00031623:
                continue
            if (not 0<=slot<len(returns) or track.tag=='ReturnTrack' or
                    value(live,'SendsPre/SendPreBool[@Id="'+str(slot)+'"]')=='true'):
                counts['Unsupported send']+=1
                continue
            result[base+slot]=min(1,amount)
        return [dict(to=k,amount=v) for k,v in result.items()]

    for track in returns:
        sends(track)
    for i,track in enumerate(specs,1):
        inserts[i]['routes'].extend(sends(track))

    def bus(track):
        parent=output(track)
        routes=sends(track)
        if not routes:
            return parent
        if len(inserts)>=501:
            raise ValueError(LIMIT)
        i=len(inserts)
        name=value(track,'Name/UserName') or value(track,'Name/EffectiveName') or 'Track '+str(i)
        inserts.append(dict(id=i,name=name[:160],volume=1,pan=0,enabled=True,effects=[],
                            routes=[dict(to=parent,amount=1),*routes]))
        return i

    return inserts,bus


def _warp(node,start,end,offset):
    markers=[(number(p.get('BeatTime','0')),number(p.get('SecTime','0')))
             for p in node.iterfind('WarpMarkers/WarpMarker')]
    if len(markers)<2 or any(x[0]>=y[0] or x[1]>=y[1] for x,y in zip(markers,markers[1:])):
        return []
    beats=[m[0] for m in markers]
    loop=value(node,'Loop/LoopOn')=='true'
    left=number(value(node,'Loop/LoopStart','0'))
    right=number(value(node,'Loop/LoopEnd','0'))
    if loop and right-left<1/PPQ:
        return []
    segments=[]
    now=start
    while now<end-1e-9:
        if loop and offset>=right-1e-9:
            offset=left+max(0,offset-right)%(right-left)
        i=max(0,min(len(beats)-2,bisect_right(beats,offset)-1))
        beat,second=markers[i]
        slope=(markers[i+1][1]-second)/(beats[i+1]-beat)
        length=end-now
        if i+2<len(beats):
            length=min(length,beats[i+1]-offset)
        if loop:
            length=min(length,right-offset)
        source=second+(offset-beat)*slope
        stop=source+length*slope
        if not (1/1024<=slope<=60 and -1e-6<=source<stop<=3600) or ticks(now+length)<=ticks(now):
            return []
        segments.append((now,now+length,max(0,source),dict(sourceEndSeconds=stop,sourceSecondsPerBeat=slope)))
        if len(segments)>20000:
            raise ValueError(LIMIT)
        now+=length
        offset+=length
    return segments


def _session_layout(live):
    """Offer a sequential view of Session when there is no Arrangement to overwrite."""
    if live.find('Tracks/MidiTrack/DeviceChain/MainSequencer/ClipTimeable/ArrangerAutomation/Events/MidiClip') is not None:
        return {}
    if live.find('Tracks/AudioTrack/DeviceChain/MainSequencer/Sample/ArrangerAutomation/Events/AudioClip') is not None:
        return {}
    lengths={}
    members=[]
    for track in live.find('Tracks'):
        if track.tag not in ('MidiTrack','AudioTrack'):
            continue
        tag='AudioClip' if track.tag=='AudioTrack' else 'MidiClip'
        slots=track.iterfind('DeviceChain/MainSequencer/ClipSlotList/ClipSlot')
        for index,slot in enumerate(slots):
            clip=slot.find('ClipSlot/Value/'+tag)
            if clip is None:
                continue
            start=number(value(clip,'CurrentStart','0'))
            length=number(value(clip,'CurrentEnd',start))-start
            if length<=0:
                continue
            lengths[index]=max(lengths.get(index,0),length)
            members.append((clip,index,start))
    offsets={}
    position=0
    for index in sorted(lengths):
        offsets[index]=position
        position+=lengths[index]
        if position>MAX_BEATS:
            raise ValueError(LIMIT)
    names=[value(scene,'Name')[:120] for scene in live.iterfind('Scenes/Scene')]
    return {clip:(offsets[index]-start,index,names[index] if index<len(names) else '')
            for clip,index,start in members}


def _scene(layout,node):
    if node not in layout:
        return {}
    _,index,name=layout[node]
    return dict(sceneIndex=index,sceneName=name)


def _tempo(main,patterns,clips,counts):
    address=main.find('DeviceChain/Mixer/Tempo/AutomationTarget')
    if address is None or not clips:
        return
    for env in main.iterfind('AutomationEnvelopes/Envelopes/AutomationEnvelope'):
        if value(env,'EnvelopeTarget/PointeeId')!=address.get('Id'):
            continue
        points=[]
        for event in env.iterfind('Automation/Events/FloatEvent'):
            beat=float(event.get('Time','0'))
            bpm=number(event.get('Value','0'))
            if not math.isfinite(beat) or beat>MAX_BEATS or not 10<=bpm<=999:
                return
            tick=ticks(max(0,beat))
            if points and tick<points[-1]['tick']:
                return
            if points and tick==points[-1]['tick']:
                points.pop()
            elif points and bpm!=points[-1]['value']:
                counts['BPM ramp']+=1
                return
            points.append(dict(tick=tick,value=bpm,curve='hold'))
            if len(points)>100000:
                raise ValueError(LIMIT)
        if len(points)>1:
            if len(patterns)>=2048 or len(clips)>=20000:
                raise ValueError(LIMIT)
            ref=len(patterns)+1
            length=max(PPQ,max(c['start']+c['length'] for c in clips))
            patterns.append(dict(id=ref,name='Tempo',length=length,notes=[],automation=[dict(
                name='BPM',target=dict(scope='tempo',parameter='bpm'),points=points)]))
            clips.append(dict(id='als-tempo',kind='pattern',ref=ref,start=0,length=length,offset=0,
                              track=min(499,max(c['track'] for c in clips)+1)))
            counts['Automation']-=1
        return


def _audio(live, channels, clips, counts, bus, session_layout):
    missing = []
    for track in live.iterfind('Tracks/AudioTrack'):
        sources = {}
        row = len(channels)
        settings = _track_settings(track)
        settings['mixerInsert']=bus(track)
        path = 'DeviceChain/MainSequencer/Sample/ArrangerAutomation/Events/AudioClip'
        if session_layout:
            path='DeviceChain/MainSequencer/ClipSlotList/ClipSlot/ClipSlot/Value/AudioClip'
        for node in track.iterfind(path):
            if session_layout and node not in session_layout:
                continue
            if value(node,'SampleRef/IsReversed') == 'true':
                continue
            reference = next((value(node, 'SampleRef/FileRef/'+key) for key in ('RelativePath','Path','Name')
                              if value(node, 'SampleRef/FileRef/'+key)), '')
            leaf = PureWindowsPath(reference).name
            if not leaf or len(leaf)>240 or PureWindowsPath(leaf).suffix.lower() not in (
                    '.wav','.ogg','.flac','.mp3','.aif','.aiff','.m4a'):
                continue
            start = number(value(node,'CurrentStart',node.get('Time','0')))
            end = number(value(node,'CurrentEnd',start))
            offset = number(value(node,'Loop/LoopStart','0')) + number(value(node,'Loop/StartRelative','0'))
            gain = number(value(node,'SampleVolume','1'))
            if start<0 or ticks(end)<=ticks(start) or not 0<=gain<=16:
                continue
            cents=100*number(value(node,'PitchCoarse','0'))+number(value(node,'PitchFine','0'))
            if value(node,'IsWarped')=='true':
                segments=_warp(node,start,end,offset)
                if not segments:
                    continue
                counts['Warp → Re-Pitch']+=1
                if cents:
                    counts['Warp pitch']+=1
            else:
                if not 0<=offset<3600 or abs(cents)>4800 or value(node,'Loop/LoopOn')=='true':
                    continue
                segments=[(start,end,offset,dict(audioRate=2**(cents/1200)) if cents else {})]
            if reference not in sources:
                cid=len(channels)
                if cid>=500:
                    raise ValueError(LIMIT)
                sources[reference]=cid
                missing.append(leaf)
                channels.append(dict(id=cid,name=(value(track,'Name/UserName') or leaf)[:160],
                                     kind='sample',rootKey=60,samplePath=leaf,
                                     sample=dict(name=leaf,resolved=False,path=''), **settings))
            if len(clips)+len(segments)>20000:
                raise ValueError(LIMIT)
            shift=session_layout[node][0] if session_layout else 0
            for a,b,source,attrs in segments:
                clips.append(dict(id='als-wav'+str(len(clips)),kind='audio',ref=sources[reference],
                                  track=row,start=ticks(a+shift),length=ticks(b+shift)-ticks(a+shift),offset=0,
                                  muted=value(node,'Disabled')=='true',sourceOffsetSeconds=source,audioGain=gain,**_scene(session_layout,node),**attrs))
            counts['AudioClip']-=1
            if session_layout:
                counts['Session → Playlist']+=1
    return missing


def import_als(data, filename):
    root = _root(data)
    live = root.find('LiveSet')
    creator = root.get('Creator', '')
    if root.tag != 'Ableton' or live is None or live.find('Tracks') is None:
        raise ValueError(BAD)
    version = creator.removeprefix('Ableton Live ').strip()[:40]
    if creator=='Meat Loops':
        version=root.get('MinorVersion','').partition('_')[0]
    if version.partition('.')[0] not in ('9','10','11','12'):
        raise ValueError('ALS · Live 9–12')
    main = live.find('MainTrack')
    if main is None:
        main = live.find('MasterTrack')
    if main is None:
        raise ValueError(BAD)
    bpm = number(value(main, 'DeviceChain/Mixer/Tempo/Manual', '120'))
    if not 10 <= bpm <= 999:
        raise ValueError('ALS · BPM')
    channels, patterns, clips, counts, budget = [], [], [], Counter(), [0,0]
    counts['AudioClip'] = sum(1 for _ in live.iterfind('Tracks//AudioClip'))
    counts['Devices'] = sum(1 for _ in live.iterfind('Tracks//Devices/*'))
    counts['Automation'] = sum(1 for _ in live.iter('AutomationEnvelope'))
    inserts,bus=_groups(live,counts,bpm)
    session_layout=_session_layout(live)

    for track in live.iterfind('Tracks/MidiTrack'):
        cid = len(channels)
        name = (value(track,'Name/UserName') or value(track,'Name/EffectiveName') or 'MIDI '+str(cid+1))[:160]
        path = 'DeviceChain/MainSequencer/'
        before = len(patterns)
        for session, suffix in [(False, 'ClipTimeable/ArrangerAutomation/Events/MidiClip'),
                                (True, 'ClipSlotList/ClipSlot/ClipSlot/Value/MidiClip')]:
            for clip in track.iterfind(path + suffix):
                parts = midi_pattern(clip,cid,name,session,counts,budget)
                if not parts:
                    if session:
                        counts['Session · empty MIDI']+=1
                    continue
                if session and clip in session_layout:
                    counts['Session → Playlist']+=1
                for pattern, start, length, offset in parts:
                    if cid >= 500 or len(patterns) >= 2048:
                        raise ValueError(LIMIT)
                    ref = len(patterns)+1
                    pattern['id'] = ref
                    patterns.append(pattern)
                    if session and clip in session_layout:
                        clips.append(dict(id='als-session'+str(ref),kind='pattern',ref=ref,track=cid,
                                          start=start+ticks(session_layout[clip][0]),length=length,offset=offset,
                                          **_scene(session_layout,clip),
                                          muted=value(clip,'Disabled')=='true'))
                    elif session:
                        pattern['name'] = 'Session · ' + pattern['name']
                        counts['Session → PAT'] += 1
                    else:
                        clips.append(dict(id='als'+str(ref), kind='pattern', ref=ref, track=cid, start=start,
                                          offset=offset, length=length, muted=value(clip,'Disabled')=='true'))
        if len(patterns) == before:
            continue
        channels.append(dict(id=cid,name=name,kind='synth',instrument={'preset':'glass-fm'},rootKey=60,
                             **_track_settings(track)))
        channels[-1]['mixerInsert']=bus(track)
    missing = _audio(live,channels,clips,counts,bus,session_layout)
    if sum(len(i.get('routes',[])) for i in inserts)>4096:
        raise ValueError(LIMIT)
    _tempo(main,patterns,clips,counts)
    if not patterns:
        if not clips:
            raise ValueError('ALS · MIDI × 0 · AudioClip × '+str(counts['AudioClip']))
        patterns.append(dict(id=1,name='Pattern 1',length=4*PPQ,notes=[]))
    warnings=['ALS · 4/4 · BPM']
    if budget[0]:
        warnings.append('Для нот выбран Glass FM.')
    warnings.extend(k+' × '+str(n) for k,n in counts.items() if n)
    return dict(schema='vital-project-v1', name=PureWindowsPath(filename).stem[:160], bpm=bpm, ppq=PPQ,
                channels=channels, patterns=patterns, clips=clips, mixer=dict(inserts=inserts), report=dict(
                    format='ALS',version=version,source=PureWindowsPath(filename).name,notes=budget[0],warnings=warnings,
                    samples=dict(resolved=0,missing=len(missing),missingNames=missing)))
