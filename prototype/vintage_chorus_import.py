"""Vintage Chorus v1 controls; no original DLL/code is loaded."""
import struct


def decode_vintage_chorus(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=72:
        return None
    try:
        version,*raw=struct.unpack('<18i',payload)
        if version!=1 or raw[0] not in (0,1,2) or not 1<=raw[2]<=245760:
            return None
        if any(raw[i] not in (0,1) for i in [1,3,8,9,14,15]):
            return None
        if any(not 0<=raw[i]<=6000 for i in [4,5,6,7,10,11,12,13,16]):
            return None
        # Host-synced native subdivision law is not established; actual project is free-running.
        if raw[15]:
            return None
        return dict(type='vintagechorus',profile='vintage-chorus-v1',raw=raw,
                    mode=raw[0],linked=bool(raw[1]),speed=(raw[2]-1)/245759,
                    waveform=raw[3],phaseDifference=raw[4]/6000,
                    time1=raw[5]/6000,time2=raw[6]/6000,mix=raw[7]/6000,
                    mono=bool(raw[8]),invertWet=bool(raw[9]),feedback=raw[10]/6000,
                    highPass=raw[11]/6000,gain=raw[12]/6000,noise=raw[13]/6000,
                    noiseGate=bool(raw[14]),tempoSync=False,startPhase=raw[16]/6000,
                    implementationStatus='partial',approximate=True,
                    limitations=['Saved controls and I/II/Edit preset dispatch are decoded; independent delay/filter/noise DSP is approximate.',
                                 'Original BBD model, resampling, noise transients and native PCM parity are not established; host-sync is unsupported.'])
    except (ValueError,struct.error,BufferError):
        return None
