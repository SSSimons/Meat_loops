"""Fruity Multiband Compressor v0 snapshot; no native code execution."""
import math,struct

def decode_multiband(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=124:return None
    version,*p=struct.unpack('<31i',payload)
    if version!=0:return None
    bounds=[(0,65536),(0,1),(0,1)]
    for n in range(3):
        if n==1:bounds.extend([(0,2),(20,20000),(20,20000),(0,65536),(0,65536),(0,65536),(1,1000),(100,10000),(0,65536)])
        else:bounds.extend([(0,2),(20,20000),(0,65536),(0,65536),(0,65536),(1,1000),(100,10000),(0,65536)])
    bounds.extend([(0,1),(-1,100)])
    if len(bounds)!=30 or any(not lo<=v<=hi for v,(lo,hi) in zip(p,bounds)):return None
    frequency=lambda v:19+19981**math.sqrt((v-20)/19980)
    bands=[]
    for start,output in [(3,5),(11,14),(20,22)]:
        gain,threshold,ratio,attack,release,knee=p[output:output+6]
        bands.append(dict(mode=['active','muted','bypass'][p[start]],gain=8**(gain/65536)-1,
                          threshold=-60+60*threshold/65536,ratio=1/max(1e-9,1-ratio/65536),
                          attack=attack/10000,release=release/10000,knee=24*(1-knee/65536)))
    # These indices follow native parameter IDs, not the visual wheel order.
    low,mid_low,mid_high,high=[frequency(p[i]) for i in [21,13,12,4]]
    if (mid_low>mid_high and bands[1]['mode']!='muted') or low>high:return None
    return dict(type='multibandCompressor',version=0,masterGain=4**(p[0]/65536)-1,
                limiter=bool(p[1]),filterMode='fir' if p[2] else 'iir',
                lowFrequency=low,midLowFrequency=mid_low,midHighFrequency=mid_high,highFrequency=high,
                bands=bands,rawControls=p,implementationStatus='partial',approximate=True,
                limitations=['Decoded master/band gains, thresholds, ratios, timing, modes and four independent boundaries.',
                             'Independent Butterworth IIR/windowed-sinc FIR, peak detectors, soft knee and output limiter; native phase/latency/PCM parity unmeasured.',
                             'Internal parameter automation is not executed; slot wet/bypass remain supported.'])
