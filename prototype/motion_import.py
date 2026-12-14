"""Independent reader of the observed Gross Beat 3/8 envelope-bank layout."""
import math,struct

def decode_motion(payload):
    if len(payload)<50 or struct.unpack_from('<I',payload)[0]!=0x80003:return None
    time_slot,volume_slot,time_mix,volume_mix=struct.unpack_from('<4I',payload,4)
    if time_slot>=36 or volume_slot>=36 or max(time_mix,volume_mix)>256:return None
    attack,release=struct.unpack_from('<2I',payload,20)
    # The saved attack and release share a 0..10000 logarithmic scale.
    attack_ms=math.expm1(math.log(501)*min(attack,10000)/10000)
    release_ms=2*math.expm1(math.log(501)*min(release,10000)/10000)
    click_ms={1:25,2:35}.get(payload[48],0)
    at=49;banks=[];total=0
    try:
        for _ in range(72):
            size=payload[at];at+=1
            name=payload[at:at+size].decode('utf-8');at+=size
            count=struct.unpack_from('<I',payload,at+23)[0];total+=count
            if not 1<=count<=4096 or total>30000 or at+27+24*count+20>len(payload):return None
            points=[];beat=0
            for i in range(count):
                delta,value,tension,flags=struct.unpack_from('<ddfI',payload,at+27+24*i)
                if not all(math.isfinite(v) for v in (delta,value,tension)) or delta<0 or not 0<=value<=1 or abs(tension)>1.001:return None
                beat+=delta
                if beat>64:return None
                # FL stores the segment shape on the right endpoint. The
                # timeline reads Hold from the left endpoint of that segment.
                if points and (flags & 0xff) == 2:
                    points[-1]['curve']='hold'
                points.append(dict(tick=beat,value=value,tension=tension,curve='curve' if abs(tension)>1e-6 else 'linear',sourceFlags=flags))
            banks.append(dict(name=name,points=points));at+=27+24*count+20
        if at!=len(payload):return None
    except (IndexError,struct.error,UnicodeDecodeError):return None
    return dict(type='grossMotion',timeEnvelope=banks[time_slot],volumeEnvelope=banks[36+volume_slot],
                timeMix=time_mix/256,volumeMix=volume_mix/256,cycleBeats=4,bufferBeats=8,
                attackMs=attack_ms,releaseMs=release_ms,clickReductionMs=click_ms,
                sourceAttackCompensation=payload[45]==1,
                implementation='independent-buffer-envelope',
                fidelity='decoded-envelopes-with-hold-and-gain-smoothing-independent-delay')
