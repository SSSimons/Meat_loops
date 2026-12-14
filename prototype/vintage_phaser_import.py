"""Bounded Vintage Phaser v3 controls, independent stationary-profile playback."""
import struct

RANGES = [(125,2048000),(125,2048000),(0,6000),(0,1),(125,2048000),(0,1),
          (1,245760),(0,1),(0,1),(0,6000),(0,6000),(0,6000),(0,1),(0,1),
          (0,6000),(0,6000),(1,768),(0,1),(0,6000),(3200,204800),(2000,204800),
          (0,100),(0,1),(0,6000),(0,1),(0,6000),(5000,650000),(2000,80000),
          (2000,80000),(25,150000),(25,150000),(0,6000),(0,6000),(0,1),(5000,650000),(0,1)]


def decode_vintage_phaser(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=149:
        return None
    try:
        version,*raw=struct.unpack_from('<37i',payload)
        if version!=3 or any(not lo<=v<=hi for v,(lo,hi) in zip(raw,RANGES)) or payload[148]:
            return None
        # The current Stroll profile has delay/noise/HQ off and engine1.
        if raw[5] or raw[7] or raw[12] or raw[23] or raw[24] or raw[33]!=1:
            return None
        return dict(type='vintagephaser',profile='vintagephaser-v3-independent-engine1',raw=raw,
                    minimumRaw=raw[0],maximumRaw=raw[1],feedback=raw[2]/6000,
                    manual=bool(raw[3]),manualRaw=raw[4],speed=raw[6]/245760,
                    waveform=raw[8],tension=(raw[9]-3000)/3000,
                    startPhase=raw[10]/6000,phaseDifference=raw[11]/6000,mix=raw[21]/100,
                    mono=bool(raw[22]),color=raw[25]/6000,colorFrequencyRaw=raw[26],
                    inputHighPassRaw=raw[27],feedbackHighPassRaw=raw[28],
                    rate1=raw[29]/150000,rate2=raw[30]/150000,
                    depthScale=raw[31]/6000,depthPullDown=raw[32]/6000,
                    driveRaw=raw[34],invertFeedback=bool(raw[35]),
                    implementationStatus='partial',approximate=True,
                    limitations=['Independent 8-stage phaser; native embedded DSP and physical control laws are not reproduced.',
                                 'Delay, noise, HQ, host-sync and other engine profiles remain unsupported.'])
    except (ValueError,struct.error,BufferError):
        return None
