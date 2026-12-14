"""Strict Love Philter v12 saved-bank reader. Independent SVF, output articulator and XY-map subset.

Native SaveRestore 0x8551e0 / group 0x8542e0, inspected as PE data only.
Unknown articulators, WaveShaper and unimplemented filter types stay opaque.
"""
import math
import struct
import zlib


BIQUAD_TYPES = {3: "biquadLP", 4: "biquadBP", 6: "biquadHP"}
CURVE_FLAGS = {base + mode for base in (0,0x1000000,0x2000000,0xff000000) for mode in (0,1,2)}


def _curve(points):
    result=[];time=0
    for delta,value,tension,flags in points:
        if delta<0 or not 0<=value<=1 or abs(tension)>1 or (flags&~0x10000) not in CURVE_FLAGS:return None
        time+=delta
        result.append(dict(x=time,y=value,tension=tension,sourceFlags=flags))
    return result if result[0]['x']==0 and 0<time<=1024 else None


def _pan_lfo(envelope):
    kind,points,footer,extra=envelope
    if kind!=2 or footer!=(1,-1,-1,-1,-1):
        return None
    speed,tension,skew,pulse,phase=extra
    level=points[0][1]
    if (not 0<speed<=65536 or not -128<=tension<=128 or skew or pulse or
            not 0<=level<=1 or points[0][0]!=0 or
            any(value!=level or delta<0 or (flags&~0x10000) not in CURVE_FLAGS
                for delta,value,_,flags in points)):
        return None
    # The saved speed feeds a phase accumulator in beat-synced mode.
    # This portable oscillator uses continuous phase and the recovered shape law.
    cycles=.0016*math.expm1(math.log(10001)*speed/65536)
    shape=math.copysign(math.log(999999984306749440)*.05*math.expm1(math.log(21)*abs(tension)/128),tension)
    return dict(cyclesPerBeat=cycles,shape=shape,phase=(.5+phase/2**32)%1,
                amplitude=2*(level-.5),sourceControls=list(extra))


def _modulator(group,index):
    base,a,b,envs,maps=group
    if base!=[0,1,0,0][index]:return None
    neutral=[.5,1,.5,.5][index];result={}
    if any(e[2][1]!=0 for e in envs[1:10]):return None
    if envs[10][2][1]!=0:
        lfo=_pan_lfo(envs[10]) if index==0 else None
        if lfo is None:return None
        result['lfo']=lfo
    if envs[0][2][1]!=0:
        e=envs[0];curve=_curve(e[1])
        if index not in (1,2) or e[0]!=1 or e[2]!=(1,-1,-1,0,len(e[1])-1) or e[3]!=(128,128,0,128) or curve is None:return None
        result['pattern']=dict(points=curve,loopStart=0,loopEnd=curve[-1]['x'],timeUnit='beats')
    for i,e in enumerate(maps):
        if all(p[1]==neutral for p in e[1]):continue
        curve=_curve(e[1])
        if i==2 or e[0]!=3 or curve is None or abs(curve[-1]['x']-1)>1e-7:return None
        result['modX' if i==0 else 'modY']=curve
    if (a,b)!=(1,1) and not (index==2 and (a,b)==(0,0) and not result):
        return None
    return result


def decode_love_philter(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)<8 or payload[:4]!=b'\x03\0\x0c\0':return None
    try:
        z=zlib.decompressobj();data=z.decompress(payload[4:],131073)
        if len(data)>131072 or not z.eof or z.unused_data or z.unconsumed_tail:return None
        at=0
        def take(fmt):
            nonlocal at
            n=struct.calcsize(fmt)
            if at+n>len(data):raise ValueError('Truncated state')
            values=struct.unpack_from(fmt,data,at);at+=n;return values
        def envelope():
            kind,version,count=take('<3I')
            if kind not in (1,2,3) or version!=3 or not 1<=count<=256:raise ValueError('Envelope version/count')
            points=[take('<ddfI') for _ in range(count)]
            if any(not all(math.isfinite(v) for v in p[:3]) or abs(p[0])>1000000 or abs(p[1])>100 for p in points):raise ValueError('Invalid envelope')
            footer=take('<5i');extra=take('<4i') if kind==1 else take('<5i') if kind==2 else ()
            return kind,points,footer,extra
        header=take('<6i');misc=bytes(take('<33B'));ui,selected=take('<Bi');chars=take('<B')[0]
        name=bytes(take('<'+str(chars*2)+'B')).decode('utf-16-le')
        solo=struct.unpack_from('<i',misc,16)[0];quality=struct.unpack_from('<i',misc,24)[0]
        if not 0<=header[0]<=160 or header[1:]!=(128,128,4096,8192,1) or solo not in range(-1,8) or quality not in range(5):return None
        gain=lambda x:math.copysign(1 if abs(x)==128 else math.expm1(math.log(11)*abs(x)/128)/10,x) if x else 0
        banks=[];raw_banks=[];executable=True
        mod_x,mod_y=struct.unpack_from('<2i',misc)
        if not 0<=mod_x<=1024 or not 0<=mod_y<=1024 or misc[28] not in (0,1):return None
        for index in range(8):
            controls=take('<12i');flags=take('<2i3B');ws=envelope();choice=take('<B')[0];groups=[]
            if not 0<=flags[0]<=5 or not 0<=flags[1]<=11 or any(v not in (0,1) for v in flags[2:]):raise ValueError('Bank flags')
            for g in range(8):
                version,base,a,b=take('<Ifff')
                if version!=1 or not all(math.isfinite(v) for v in (base,a,b)):raise ValueError('Modulator')
                envs=[envelope() for _ in range(11)];maps=[envelope() for _ in range(3)]
                groups.append((base,a,b,envs,maps))
            raw_banks.append(dict(controls=controls,flags=flags))
            if not flags[3]:continue
            bounds=[(0,256),(0,256),(0,256),(0,128),(0,128),(0,128),(64,192),(0,128),(-128,128),(0,160),(-160,160),(-160,160)]
            if any(not lo<=v<=hi for v,(lo,hi) in zip(controls,bounds)):raise ValueError('Bank controls')
            pan_mod=_modulator(groups[0],0);volume_mod=_modulator(groups[1],1);cutoff_mod=_modulator(groups[2],2)
            resonance_mod=_modulator(groups[3],3)
            if pan_mod is None or volume_mod is None or cutoff_mod is None or resonance_mod is None:executable=False
            for g,(base,a,b,envs,maps) in enumerate(groups[4:],4):
                if not (base==[0,1,0,0,1,1,1,1][g] and a==b==1 and all(e[2][1]==0 for e in envs) and
                        all(all(p[1]==[.5,1,.5,.5,1,1,1,1][g] for p in e[1]) for e in maps)):executable=False
            if (flags[0] and flags[1] not in (0,1,11,*BIQUAD_TYPES)) or flags[2] or flags[4]:executable=False
            ladder=flags[0]>0 and flags[1]==11
            if ladder:
                # This bank uses control 3 as drive in the type-11 coefficient
                # setup. Other stage counts and extra bands are unverified.
                if flags[0]!=1 or controls[4:6]!=(0,0):executable=False
            elif flags[0] and flags[1]!=0 and controls[3:6]!=(128,0,0):executable=False
            if flags[0]>3:executable=False
            banks.append(dict(index=index,stages=flags[0],cutoff=controls[1]/256,resonance=controls[2]/256,
                              lowGain=1 if ladder else gain(controls[3]),bandGain=gain(controls[4]),highGain=gain(controls[5]),
                              inputGain=gain(controls[10]),outputGain=gain(controls[9]) if solo in (-1,index) else 0,
                              toNextGain=gain(controls[11]),pan=controls[8]/128,panMod=pan_mod or {},volumeMod=volume_mod or {}))
            if flags[0] and flags[1]==1:banks[-1].update(filterType='lp',sourceFilterId=1)
            if flags[0] and flags[1] in BIQUAD_TYPES:
                banks[-1].update(filterType=BIQUAD_TYPES[flags[1]],sourceFilterId=flags[1])
            if ladder:
                banks[-1].update(filterType='ladderLP',sourceFilterId=11,drive=controls[3]/128)
            if resonance_mod:
                banks[-1]['resonanceMod']=resonance_mod
            if cutoff_mod:banks[-1].update(cutoffMod=cutoff_mod,cutoffAmount=controls[0]/128)
        final=take('<B')[0]
        if at!=len(data) or final not in (0,1) or not executable:return None
        return dict(type='lovePhilter',banks=banks,masterGain=gain(header[0]),oversample=1<<quality,
                    modX=mod_x/1024,modY=mod_y/1024,smoothMod=bool(misc[28]),sourceHeader=list(header),sourceGlobalState=misc.hex(),sourceBanks=raw_banks,
                    sourcePresetInfo=name,sourceVersion=0xc0003,implementationStatus='partial',approximate=True,
                    fidelity='decoded-banks-svf-lp-cutoff-output-patterns-xy-independent',
                    limitations=['Independent SVF, two-integrator LP, biquad and nonlinear ladder banks, mixing/sends and FIR oversampling; native response and PCM parity are unmeasured.',
                                 'Beat-synced cutoff/output-volume patterns and cutoff/resonance/output-pan/volume XY maps execute independently. Constant-depth beat-synced PAN LFO executes independently. Other active articulators, IEF, WaveShaper and filter topologies remain unsupported.',
                                 'Native modulation interpolation/smoothing, DC centering, MIDI pattern selection and output pan response are not parity-verified.'])
    except (ValueError,TypeError,struct.error,zlib.error,UnicodeError,OverflowError):return None
