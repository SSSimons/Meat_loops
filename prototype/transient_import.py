"""Transient Processor v1 carrier; independent envelope/saturation processing."""
import struct

PARAMETERS=['attackRaw','driveRaw','releaseRaw','gainRaw','attackShape','releaseShape','splitRaw','balanceRaw','processEnabled']

def decode_transient(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=49:return None
    version,*p=struct.unpack_from('<10i',payload)
    if version!=1:return None
    maxima=[160,160,160,160,2,2,160,160,1]
    if any(not 0<=v<=hi for v,hi in zip(p,maxima)):return None
    flags,freeze,speed=struct.unpack_from('<BII',payload,40)
    if flags>7 or freeze>1 or speed>100:return None
    return dict(type='transientProcessor',**dict(zip(PARAMETERS,p)),version=1,rawControls=p,
                sourceVisualization=dict(flags=flags,freeze=freeze,speed=speed),
                implementationStatus='partial',approximate=True,
                limitations=['Saved controls, split-frequency/gain/balance scales decoded; independent linked envelope followers and saturation.',
                             'Native detector windows, crossover phase, drive curve, smoothing and PCM equivalence remain unmeasured.'])
