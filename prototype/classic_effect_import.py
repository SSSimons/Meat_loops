"""Bounded saved-state profiles; no native effect code is loaded."""
import math
import struct


def decode_filter(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload) not in (28,29):return None
    version,*p=struct.unpack_from('<7i',payload)
    if (version,len(payload)) not in ((1,28),(2,29)):return None
    if any(not 0<=v<=1024 for v in p[:5]) or p[5] not in (0,1):return None
    if version==2 and payload[28] not in (0,1):return None
    return dict(type='fruityFilter',cutoff=p[0]/1024,resonance=p[1]/1024,lowpass=p[2]/1024,
                bandpass=p[3]/1024,highpass=p[4]/1024,doubleFilter=p[5],
                removeDC=payload[28] if version==2 else 0,version=version,rawControls=p,
                implementationStatus='partial',approximate=True,
                limitations=['Decoded saved controls and independent state-variable low/band/high mixing with optional second stage.',
                             'Independent DC blocker and automation transitions; original x2 oversampling/rounding and PCM parity not established.'])


def decode_fast_dist(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=20:return None
    pre,threshold,mode,mix,post=struct.unpack('<5i',payload)
    if not (64<=pre<=192 and 1<=threshold<=10 and mode in (0,1) and 0<=mix<=128 and 0<=post<=128):return None
    return dict(type='fastDist',preRaw=pre,thresholdRaw=threshold,mode=mode,mixRaw=mix,postRaw=post,
                rawControls=[pre,threshold,mode,mix,post],implementationStatus='partial',approximate=True,
                limitations=['Saved controls and pre/mix/post gain routing decoded; independent A/B clipping curves.',
                             'Native transfer curve, aliasing and smoothing parity have not been measured.'])


def decode_effector(payload, bpm=120):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload) != 316 or payload[:4] != b'SSLF' or payload[8:12] != b'10XF':
        return None
    if struct.unpack_from('<I', payload, 4)[0] != 308 or any(payload[12:268]):
        return None
    p = list(struct.unpack_from('<12f', payload, 268))
    if not all(math.isfinite(v) and 0 <= v <= 1 for v in p):return None
    # The selector is quantized by the engine (0x180017600), including
    # older projects with 1/256 steps instead of exact multiples of 1/11.
    mode = int(p[0]*11 + .5)
    if p[1] not in (0,1) or mode not in (1,6,8,10):return None
    common = dict(rawControls=p, effectBypass=bool(p[1]), mix=p[2], rateControl=p[5],
                  tempoReduce=p[6], bpm=bpm, implementationStatus='partial', approximate=True)
    if mode == 8:
        if p[7:9] != [.5,.5] or p[10:] != [1,.5]:return None
        return dict(**common, type='effectorTrans', releaseControl=p[3], depth=p[4],
                    limitations=['TRANS uses song phase and neutral gain. Native PCM parity is unmeasured.'])
    kind = {1:'Crusher',6:'Reverb',10:'Vowel'}[mode]
    return dict(**common, type='effector'+kind, x=p[3], y=p[4], modX=p[7], modY=p[8],
                shape=int(2*p[9]+.5), inputGain=p[10]**2, outputDb=48*(p[11]-.5),
                limitations=[kind+' uses independent DSP and transport-synced modulation. '
                             'Block timing, smoothing and native PCM parity are unverified.'] +
                            (['Approximate stereo tank, damping and output taps.'] if mode==6 else []))


def decode_effector_trans(payload, bpm=120):
    effect = decode_effector(payload, bpm)
    return effect if effect and effect['type']=='effectorTrans' else None


def decode_balance(payload):
    if len(payload) != 8:
        return None
    pan, volume = struct.unpack('<2i', payload)
    # Only the centered profile observed in all 54 demo instances is supported.
    if pan != 0 or not 0 <= volume <= 320:
        return None
    gain = 1.0 if volume == 256 else math.expm1(math.log(11)*volume/256)/10
    return dict(type='patcherGain', gain=gain, raw=[pan, volume], staticOnly=False,
                controlEvaluation=True, implementationStatus='partial',
                fidelity='centered-balance-independent-volume-automation',
                limitations=['Centered saved pan only; volume automation is supported, pan automation remains unsupported.'])


def decode_delay2(payload, bpm=120):
    if len(payload) != 32:
        return None
    raw = list(struct.unpack('<8i', payload))
    bounds = [(-128, 128), (0, 160), (0, 160), (0, 128), (0, 768), (-512, 512), (0, 2), (0, 128)]
    if any(not low <= value <= high for value, (low, high) in zip(raw, bounds)):
        return None
    gain = lambda n: 1.0 if n == 128 else math.expm1(math.log(11)*n/128)/10
    return dict(type='delay2', raw=raw, inputPan=raw[0]/128, inputGain=gain(raw[1]),
                dryGain=gain(raw[2]), feedback=raw[3]/128, delayBeats=raw[4]/192,
                stereoOffset=math.copysign(math.expm1(math.log(1001)*abs(raw[5])/512)*.0005, raw[5]),
                delayMode=raw[6], cutoff=raw[7]/128, bpm=bpm,
                implementationStatus='partial', approximate=True,
                limitations=['Independent delay/filter/smoothing; no native PCM parity claim.',
                             'Internal controls and tempo automation use independent parameter laws; native smoothing remains approximate.'])
