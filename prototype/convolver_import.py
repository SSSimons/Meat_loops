"""Embedded PCM impulse subset of Fruity Convolver v15, no filesystem lookup.

The four top-level controls are read from the statically observed16-byte bank.
Impulse editor envelopes/EQ/normalization remain independent approximations.
"""
import base64
import hashlib
import math
import struct

def decode_convolver(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or not 64<=len(payload)<=5*1024*1024:return None
    data=bytes(payload)
    if struct.unpack_from('<I',data)[0]!=0x000f0003:return None
    dry,wet,input_sep,output_sep=struct.unpack_from('<4i',data,4)
    if not (dry in (0,1000) and 0<=wet<=1000 and -1000<=input_sep<=1000 and -1000<=output_sep<=1000):return None
    # An embedded IR can have an empty source name. Its length prefix then
    # starts at byte 22. Never follow a reference to an external file.
    if data[20]!=0:return None
    offset=data.find(b'RIFF',26,8192)
    if offset<26 or (offset<28 and offset!=26+data[21]):return None
    if offset+12>len(data) or data[offset+8:offset+12]!=b'WAVE':return None
    size=struct.unpack_from('<I',data,offset+4)[0]+8
    if not 44<=size<=4*1024*1024 or struct.unpack_from('<I',data,offset-4)[0]!=size or offset+size>len(data):return None
    wave=data[offset:offset+size];fmt=None;pcm=None;at=12
    while at+8<=size:
        name=wave[at:at+4];length=struct.unpack_from('<I',wave,at+4)[0];start=at+8;end=start+length
        if end>size:return None
        if name==b'fmt ':
            if fmt or length!=16:return None
            fmt=struct.unpack_from('<HHIIHH',wave,start)
        if name==b'data':
            if pcm is not None:return None
            pcm=wave[start:end]
        at=end+(length&1)
    if at!=size or fmt is None or pcm is None:return None
    tag,channels,rate,byte_rate,align,bits=fmt
    if (tag,bits) not in ((1,16),(3,32)) or channels not in (1,2) or not 8000<=rate<=192000:return None
    if align!=channels*(bits//8) or byte_rate!=rate*align or len(pcm)%align:return None
    frames=len(pcm)//align
    if not 1<=frames<=rate*8:return None
    if tag==3 and any(not math.isfinite(v[0]) or abs(v[0])>32 for v in struct.iter_unpack('<f',pcm)):return None
    return dict(type='convolver',impulseWave=base64.b64encode(wave).decode('ascii'),
        impulseSha256=hashlib.sha256(wave).hexdigest(),impulseFrames=frames,
        impulseRate=rate,impulseChannels=channels,impulseSeconds=frames/rate,
        dryGain=dry/1000,
        inputSeparation=input_sep/1000,wetSeparation=output_sep/1000,
        wetGain=1 if wet==1000 else math.expm1(math.log(1001)*wet/1000)/1000,
        normalizeImpulse=False,rawConvolver=[dry,wet,input_sep,output_sep],
        implementationStatus='partial',approximate=True,
        implementation='embedded-pcm-impulse-independent-host-convolution',
        limitations=['Embedded impulse and dry/wet execute; impulse-editor envelopes, EQ, native normalization and delay options are not reproduced.',
                     'Stereo separation uses an independent mid/side curve. Exact gain, latency and PCM parity are unverified.'])
