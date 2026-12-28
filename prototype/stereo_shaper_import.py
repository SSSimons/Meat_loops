"""Saved v0 matrix, LR delay and one-channel all-pass; no FL runtime."""
import math
import struct

def decode_stereo_shaper(payload, *, patcher=False):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=36:return None
    try:version,*raw=struct.unpack('<9i',bytes(payload))
    except (ValueError,TypeError,BufferError,struct.error):return None
    if version!=0 or any(abs(v)>25600 for v in raw[:4]) or any(abs(v)>4096 for v in raw[4:6]) or (raw[6]!=0 and not (patcher and raw[6]==1 and raw[4:6]==[0,0])) or raw[7] not in (0,1):return None
    gain=lambda v:math.copysign((3**(abs(v)/12800)-1)/2,v) if v else 0
    f32=lambda v:struct.unpack('<f',struct.pack('<f',v))[0]
    delay_units=f32(f32(math.expm1(math.log(1001)*f32(abs(raw[4])/4096)))*50)
    # Static REA 0x6ce9e0 / 0x5dbf40: sign selects the channel;
    # magnitude sweeps from 22 kHz down to 10 Hz. Zero disables the filter.
    phase_hz=f32(f32(math.expm1(math.log(5001)*f32(1-abs(raw[5])/4096)))*4.398+10) if raw[5] else 0
    return dict(type='stereoShaper',matrix=[gain(raw[1]),gain(raw[0]),gain(raw[3]),gain(raw[2])],
        differenceBus=raw[6],delaySeconds=delay_units/100000,
        delayChannel=1 if raw[4]>=0 else 0,postMatrix=bool(raw[7]),raw=raw,version=version,
        phaseHz=phase_hz,phaseChannel=1 if raw[5]>=0 else 0,
        implementationStatus='partial',approximate=True,
        fidelity='decoded-matrix-lr-delay-allpass-independent-host',
        limitations=['Matrix, LR delay and signed-channel all-pass execute; Patcher can route the undelayed input-minus-matrix output on bus 1.',
                     'Native smoothing and exact PCM parity have not been established.'])
