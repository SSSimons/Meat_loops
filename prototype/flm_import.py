"""FLM3 projects. Data-only reader, no native modules or host path lookups.
Format reference: github.com/Ka1-S/LYNX-SHARE/blob/main/docs/analise/FLM_FORMAT.md
"""
import colorsys
import math
import struct
from collections import Counter
from pathlib import PureWindowsPath

PPQ=128
LIMIT='FLM · project limit'
INVALID='FLM · 10LF / 20HC / 20LC'
NOTE=struct.Struct('<IdhBBHbB')


def chunks(body, offset):
    while offset<len(body):
        if offset+8>len(body):
            raise ValueError(INVALID)
        key,n=struct.unpack_from('<4sI',body,offset)
        offset+=8
        if n>len(body)-offset:
            raise ValueError(INVALID)
        yield key,body[offset:offset+n]
        offset+=n


def text(raw):
    return bytes(raw).split(b'\0',1)[0].decode('utf-8','replace').strip()


def number(x,low=0,high=100000):
    if not math.isfinite(x) or not low<=x<=high:
        raise ValueError(INVALID)
    return x


def gain(x):
    return min(1.5,10**(3.3*number(x,0,1)**.6-3)) if x>0 else 0


def sample(body):
    if body[:4]!=b'20LS':
        return None
    data={t:x for t,x in chunks(body,4) if t in (b'MAIN',b'PTH1',b'PRMS')}
    path=data.get(b'PTH1',b'')
    header=data.get(b'MAIN',b'')
    if len(path)<3 or len(header)<1037:
        return None
    size=struct.unpack_from('<H',path)[0]
    if size>4096 or size+2>len(path):
        return None
    raw=bytes(path[2:2+size]).removeprefix(b'@R@\0').rstrip(b'\0')
    leaf=PureWindowsPath(raw.decode('utf-8','replace')).name
    if not leaf or '\0' in leaf or len(leaf)>240:
        return None
    settings=data.get(b'PRMS',b'')
    level,balance,speed=struct.unpack_from('<fff',settings) if len(settings)>=12 else (.853,.5,.5)
    delay=number(struct.unpack_from('<d',header,1037)[0],-100,100) if len(header)>=1045 else 0
    return dict(name=text(header[12:524]) or leaf,kind='sample',samplePath=leaf,
                sample=dict(name=leaf,resolved=False,path=''),sampleSettings=dict(reverse=bool(header[1036])),
                volume=gain(level),pan=2*number(balance,0,1)-1,pitchCents=100*int(48*number(speed,0,1)-24),
                shift=round(delay*PPQ))


# FLM3 RMOd. Only known normalized parameter layouts are interpreted.
GENERATORS={0:('MiniSynth',44),1:('DirectWave',34),2:('GMSynth',75),23:('SuperSaw',60)}
CONTROLS={(0,9):'mobileCutoff',(0,25):'mobileRelease',(23,19):'mobileCutoff',
          (23,36):'mobilePitch',(2,28):'mobilePitch',(1,3):'mobilePitch'}


def mobile_zones(custom,v):
    if custom[:4]!=b'10WD':
        return []
    pitch=int(48*v[3]-24)
    zones=[]
    for tag,z in chunks(custom,4):
        if tag!=b'ZONE' or len(z)!=1065:
            continue
        raw=bytes(z[:1024]).removeprefix(b'@R@\0').removeprefix(b'@L@\0')
        leaf=PureWindowsPath(text(raw)).name
        if not leaf or leaf in ('.','..') or len(leaf)>240 or ':' in leaf:
            continue
        root,lo,hi,quiet,loud,level,_,mode,start,end=struct.unpack_from('<BBBBBffiii',z,1024)
        if root>127 or lo>hi or quiet>loud or quiet>127 or not math.isfinite(level):
            raise ValueError(INVALID)
        lo,hi=max(0,lo-pitch),min(131,hi-pitch)
        if hi<lo:
            continue
        if len(zones)>=128:
            raise ValueError(LIMIT)
        loop=v[9]>.5 and mode>=2 and 0<=start<=end and v[8]<=.5
        settings=dict(reverse=v[8]>.5,loop=loop,envelope=dict(enabled=True,
                      attack=.001+10*v[1]**4,decay=.001+10*v[5]**4,sustain=v[6],release=.001+10*v[2]**4))
        if loop and start<end:
            settings['loopFrames']=dict(start=start,end=end)
        zones.append(dict(lowKey=lo,highKey=hi,lowVelocity=quiet,highVelocity=min(127,loud),
                          rootKey=root,tuneCents=100*(pitch+2*v[4]-1),samplePath=leaf,
                          gain=min(level,16) if v[9]>.5 and level>.0001 else 1,
                          sample=dict(name=leaf,path='',resolved=False),sampleSettings=settings,oneShot=False))
    return zones


def mobile_layer(body,stats):
    if len(body)<8:
        return None
    kind,mid=struct.unpack_from('<II',body)
    if kind not in GENERATORS or not 0<mid<2**31:
        return None
    label,count=GENERATORS[kind]
    fields={t:x for t,x in chunks(body,8) if t in (b'ADD1',b'PRMS',b'CSTM',b'HEAD',b'DESC')}
    prms=fields.get(b'PRMS',b'')
    header=fields.get(b'HEAD',b'')
    bounds=fields.get(b'ADD1',b'\0\0\x7f')
    if len(prms)!=4*count or len(bounds)!=3 or bounds[1]>bounds[2] or (header and header[:4]!=body[:4]):
        return None
    values=list(struct.unpack('<%df'%count,prms))
    for value in values:
        number(value,0,1)
    custom=fields.get(b'CSTM',b'')
    desc=fields.get(b'DESC',b'')
    preset=text(desc[256:512]) if len(desc)==514 else ''
    if preset=='Default' or any(mark in preset for mark in ('/',chr(92),':','\n','\r')):
        preset=''
    asset=dict(sourcePlugin=label,presetName=preset or label,mobileEnabled=values[0]>=.5)
    if kind==1:
        zones=mobile_zones(custom,values)
        if not zones:
            stats['DirectWave · no sample map'+(' · '+preset if preset else '')]+=1
            return None
        asset.update(kind='sample',sampleMap=dict(zones=zones),mobileTuning=values[3])
    else:
        patch=dict(type=kind,values=values)
        if kind==2 and len(custom)==20:
            patch['waves']=list(struct.unpack_from('<II',custom))
        asset['instrument']=dict(engine='mobile',mobilePatch=patch)
    return mid,kind,bounds[1],bounds[2],asset


def import_flm(data,filename):
    if len(data)>64*1024**2 or not data.startswith(b'10LF'):
        raise ValueError(INVALID)
    racks=[]
    parts=[]
    head=None
    for tag,body in chunks(memoryview(data),4):
        if tag==b'HEAD':
            head=body
        elif tag==b'RACK':
            racks.append(body)
        elif tag==b'CHNL':
            parts.append(body)
        if max(len(parts),len(racks))>501:
            raise ValueError(LIMIT)
    if not parts or len(racks)!=len(parts) or head is None or len(head)<272:
        raise ValueError(INVALID)
    bpm=number(struct.unpack_from('<d',head,264)[0],10,999)
    channels,patterns,clips,inserts=[],[],[],[]
    stats=Counter()
    mobile=Counter()
    total=0
    track=0
    controls=0

    def automate(scope,owner,parameter,points,start,duration,cycle,trim):
        nonlocal controls
        controls+=len(points)
        if controls>100000 or len(patterns)>=2048 or len(clips)>=20000:
            raise ValueError(LIMIT)
        # Pattern event values are in engine units. The insert fader uses
        # a logarithmic scale, whereas the channel fader is linear gain.
        events=[]
        for tick,value in points:
            if tick>100000*PPQ:
                raise ValueError(LIMIT)
            if parameter=='volume':
                value=gain(value)
                if scope=='insert':
                    value=math.log1p(value*10)/math.log(11)
            events.append(dict(tick=tick,value=value,curve='linear'))
        events.sort(key=lambda p:p['tick'])
        target=dict(scope=scope,id=owner,parameter=parameter)
        label=name+' · '+parameter
        ref=len(patterns)+1
        patterns.append(dict(id=ref,name=label,color=color,length=cycle,notes=[],
                             automation=[dict(name=label,target=target,points=events)]))
        clips.append(dict(id='flm'+str(len(clips)),kind='pattern',ref=ref,start=start,
                          length=duration,track=track,offset=trim))

    for index,(rack,part) in enumerate(zip(racks,parts)):
        if rack[4:8]!=b'10KR' or part[4:8] not in (b'10HC',b'20HC') or part[:4]!=rack[:4]:
            raise ValueError(INVALID)
        header=next((x for tag,x in chunks(part,8) if tag==b'CHHD'),None)
        if header is None or len(header)<1024:
            raise ValueError(INVALID)
        name=text(header[:1024]) or 'Channel '+str(index)
        hue=struct.unpack_from('<f',header,1036)[0] if len(header)>=1040 else .5
        rgb=colorsys.hls_to_rgb((.83+.73*number(hue,0,1))%1,.63,.9)
        color='#'+''.join('%02x'%round(c*255) for c in rgb)
        pads=[]
        layers=[]
        keyed=any(t==b'TRKH' and any(a==b'DESc' and b[:1]==b'\0' for a,b in chunks(lane,0))
                  and any(a==b'CLIP' for a,b in chunks(lane,0)) for t,lane in chunks(part,8))
        level,pan,mute,solo=1,0,False,False
        for tag,x in chunks(rack,8):
            if tag==b'RPRM' and len(x)>=16:
                v,b,m,s=struct.unpack_from('<ffff',x)
                level,pan,mute,solo=gain(v),number(b,0,1)*2-1,m>.5,s>.5
            elif tag==b'RSMP' and x[:4]==b'10MS':
                for t,y in chunks(x,8):
                    if t in (b'SMPL',b'SMPl'):
                        if len(pads)>=512:
                            raise ValueError(LIMIT)
                        pads.append(sample(y))
            elif tag in (b'RMOd',b'RMOD'):
                layer=mobile_layer(x,stats) if keyed and tag==b'RMOd' else None
                if layer:
                    if len(layers)>=16:
                        raise ValueError(LIMIT)
                    layers.append(layer)
                else:
                    stats['Modules']+=1
        inserts.append(dict(id=index,name=name,volume=level,pan=pan,enabled=not mute,solo=solo,
                            effects=[],routes=[dict(to=0,amount=1)] if index else []))
        channel_ids={}
        shifts={}

        def instrument(key,asset=None,one_shot=False):
            if key not in channel_ids:
                if len(channels)>=512:
                    raise ValueError(LIMIT)
                cid=len(channels)
                channel_ids[key]=cid
                c=dict(id=cid,name=name,kind='synth',color=color,volume=.72,pan=0,rootKey=60,
                       mixerInsert=index,muted=False,solo=False)
                if asset:
                    c.update(asset)
                    shifts[cid]=c.pop('shift',0)
                    c['oneShot']=one_shot
                else:
                    c['instrument']=dict(preset='glass-fm')
                    stats['Glass FM']+=1
                channels.append(c)
            return channel_ids[key]

        voices={}
        for mid,k,low,high,asset in layers:
            if mid in voices:
                raise ValueError(INVALID)
            title=asset['sourcePlugin']
            if asset['presetName'] not in (title,name):
                title+=' · '+asset['presetName']
            asset['name']=name+' · '+title
            cid=instrument(('module',mid),asset)
            voices[mid]=(cid,k,low,high)
            mobile[asset['sourcePlugin']]+=1
            mobile['zones']+=len(asset.get('sampleMap',{}).get('zones',[]))
            if mobile['zones']>2048:
                raise ValueError(LIMIT)

        switches=set()
        for tag,lane in chunks(part,8):
            if tag!=b'TRKH':
                continue
            desc=next((x for tag,x in chunks(lane,0) if tag==b'DESc'),None)
            if desc is None or len(desc)<20:
                raise ValueError(INVALID)
            kind=desc[0]
            module,parameter=struct.unpack_from('<ii',desc,4)
            target=None
            if kind==1 and module in voices:
                cid,k,_,_=voices[module]
                control='mobileEnable' if parameter==0 else CONTROLS.get((k,parameter))
                if control:
                    target=('channel',cid,control)
            elif kind==1 and module==0 and parameter in (0,1):
                target=('insert',index,('volume','pan')[parameter])
            if kind not in (0,2,3) and not target:
                stats['Automation' if kind==1 else 'Lane']+=1
                continue
            swing=number(struct.unpack_from('<d',desc,12)[0],0,1) if kind==3 else 0
            shared={}
            used=False
            for tag,clip in chunks(lane,0):
                if tag!=b'CLIP':
                    continue
                if clip[4:8]!=b'20LC':
                    raise ValueError(INVALID)
                start=struct.unpack_from('<I',clip)[0]
                body={t:x for t,x in chunks(clip,8) if t in (b'CLHd',b'EVN2',b'CLSm')}
                h=body.get(b'CLHd',b'')
                if len(h)<28:
                    raise ValueError(INVALID)
                span,period,offset,link=struct.unpack_from('<dddI',h)
                duration=round(number(span or period)*PPQ)
                cycle=round(number(period,1/PPQ)*PPQ)
                trim=round(number(offset)*PPQ)
                if duration<1 or start+duration>PPQ*100000:
                    raise ValueError(LIMIT)
                events=body.get(b'EVN2',b'')
                if events and (len(events)<2 or events[:2]!=b'\x14\0' or (len(events)-2)%20):
                    raise ValueError(INVALID)
                if kind==1:
                    if len(events)>2:
                        if (len(events)-2)//20>100000-controls:
                            raise ValueError(LIMIT)
                        points=[(n[0],n[5]/65535) for n in NOTE.iter_unpack(events[2:])]
                        automate(*target,points,start,duration,cycle,trim)
                        if target[0]=='channel':
                            mobile['automationClips']+=1
                            if target[2]=='mobileEnable':
                                switches.add(target[1])
                        used=True
                    continue
                if kind==2:
                    info=sample(body.get(b'CLSm',b''))
                    if not info:
                        stats['AudioClip']+=1
                        continue
                    curves={}
                    if len(events)>2:
                        if (len(events)-2)//20>100000-controls:
                            raise ValueError(LIMIT)
                        for n in NOTE.iter_unpack(events[2:]):
                            param=abs(n[2])
                            if param not in (1,2):
                                stats['Audio automation']+=1
                                continue
                            curves.setdefault(param,[]).append((n[0],min(1,n[5]/65534)))
                    moving={}
                    for param,points in curves.items():
                        key=('volume','pan')[param-1]
                        v=points[0][1]
                        if points[0][0]==0 and all(point[1]==v for point in points):
                            info[key]=gain(v) if param==1 else 2*v-1
                        else:
                            moving[key]=points
                    ref=instrument(('audio',info['samplePath'],info['volume'],info['pan'],info['pitchCents'],
                                    info['sampleSettings']['reverse'],len(clips) if moving else None),info)
                    for key,points in moving.items():
                        automate('channel',ref,key,points,start,duration,cycle,trim)
                    point=trim%cycle
                    while duration:
                        length=min(cycle-point,duration)
                        if len(clips)>=20000:
                            raise ValueError(LIMIT)
                        clips.append(dict(id='flm'+str(len(clips)),kind='audio',ref=ref,track=track,start=start,
                                          offset=0,length=length,sourceOffsetSeconds=point*60/PPQ/bpm))
                        used=True
                        start+=length
                        duration-=length
                        point=0
                    continue
                identity=(link,cycle,bytes(events))
                if identity not in shared:
                    notes=[]
                    for pos,beats,key,velocity,balance,fine,repeats,slide in NOTE.iter_unpack(events[2:]):
                        if pos>100000*PPQ or repeats<0 or repeats>32:
                            raise ValueError(LIMIT)
                        shift=0
                        if kind==3:
                            if not 0<=key<len(pads) or not pads[key]:
                                stats['Pad']+=1
                                continue
                            cid=instrument(('pad',key),pads[key],not desc[1]&1)
                            shift=shifts[cid]
                            key=60
                            ids=[cid]
                        elif 0<=key<=127:
                            ids=[cid for cid,_,lo,hi in voices.values() if lo<=key<=hi] if voices else [instrument(('keys',))]
                        else:
                            raise ValueError(INVALID)
                        length=max(1,round(number(beats,0,4096)*PPQ))
                        width=32+(16*swing if (pos//32)%2==0 else -16*swing)
                        for repeat in range(repeats+1):
                            total+=len(ids)
                            if total>100000:
                                raise ValueError(LIMIT)
                            extra=int(width*repeat/(repeats+1))
                            notes.extend(dict(channel=cid,start=max(0,pos+shift+extra),length=max(1,length-extra),
                                              key=key,velocity=round(velocity*128/255),pan=(balance-127)/128,
                                              finePitch=round(fine*240/65534) if kind==3 else 120,slide=kind==0 and bool(slide)) for cid in ids)
                    if not notes:
                        continue
                    if len(patterns)>=2048:
                        raise ValueError(LIMIT)
                    ref=len(patterns)+1
                    shared[identity]=ref
                    patterns.append(dict(id=ref,name=name,color=color,length=cycle,notes=notes))
                if len(clips)>=20000:
                    raise ValueError(LIMIT)
                clips.append(dict(id='flm'+str(len(clips)),kind='pattern',ref=shared[identity],start=start,
                                  length=duration,track=track,offset=trim))
                used=True
            if used:
                track+=1
                if track>500:
                    raise ValueError(LIMIT)
        for cid,_,_,_ in voices.values():
            if cid not in switches:
                channels[cid]['muted']=not channels[cid].pop('mobileEnabled')
    if not channels or not clips:
        raise ValueError('FLM · 0 clips')
    if not patterns:
        patterns.append(dict(id=1,name='Pattern 1',length=4*PPQ,notes=[]))
    missing=[item['samplePath'] for c in channels for item in c.get('sampleMap',{}).get('zones',[c]) if item.get('samplePath')]
    warnings=[k+' × '+str(v) for k,v in stats.items() if v]
    if mobile:
        warnings.append('FLM · '+', '.join(k+' × '+str(mobile[k]) for k,_ in GENERATORS.values() if mobile[k])+' · приближённое воспроизведение.')
    if stats['Glass FM']:
        warnings.insert(0,'Для партий без прочитанного инструмента выбран Glass FM.')
    return dict(schema='vital-project-v1',name=text(head[8:264]) or PureWindowsPath(filename).stem,
                bpm=bpm,ppq=PPQ,channels=channels,patterns=patterns,clips=clips,mixer=dict(inserts=inserts),
                report=dict(format='FLM',version='10LF',source=PureWindowsPath(filename).name,notes=total,automationPoints=controls,
                            mobile=dict(mobile),warnings=warnings,samples=dict(resolved=0,missing=len(missing),missingNames=missing)))
