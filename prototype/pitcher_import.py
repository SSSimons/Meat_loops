"""Bounded Pitcher PTR1 snapshot reader; no original plugin runtime.

REA 0x18001d6e0/0x18001d790: 33 floats, 12 note-enable bytes,
then controller selector float. Automatic Formant/Gender and independent L/R
profiles and the saved octave-aware MIDI harmonization mode execute.
"""
import math
import struct


def decode_pitcher(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=160:return None
    if payload[:12]!=b'SSLF\x98\0\0\x001RTP':return None
    p=list(struct.unpack_from('<33f',payload,12));notes=list(payload[144:156])
    controller=struct.unpack_from('<f',payload,156)[0]
    if any(not math.isfinite(v) for v in p+[controller]):return None
    if any(not 0<=v<=1 for v in p[:28]) or any(v not in (0,1) for v in notes) or not any(notes):return None
    if not (p[28].is_integer() and 0<=p[28]<=11 and p[29].is_integer() and 0<=p[29]<=4):return None
    if p[30:32]!=[0,0] or p[32] not in range(6) or not 0<=controller<=1:return None
    # Parameter22 selects Formant, not MIDI. Gender is used by the native
    # formant-on path only. MIDI/Octaves/Harmonize are parameters25..27.
    if p[4]!=0 or any(p[5:17]) or p[21]!=0 or p[22] not in (0,1) or p[23]!=.5:return None
    harmonize=p[25:28]==[1,1,1]
    if harmonize:
        midi_port=int(controller*256)-1
        if midi_port<0 or p[24] not in (0,1):return None
    elif any(p[25:28]) or controller!=0 or p[1]!=1 or any(v!=.5 for v in p[17:21]):
        return None
    midi=dict(midiPort=midi_port,voicePans=[2*v-1 for v in p[17:21]],stereoSpread=p[1]) if harmonize else {}
    return dict(type='pitcher',speed=p[0],fineCents=200*(p[3]-.5),noteMask=notes,
                referenceChannel={0:0,1:2,2:1}[int(p[24]*2)],
                minFrequency=[220,170,110,80,55,25][int(p[32])],referenceHz=440,
                formantMode='preserve' if p[22] else 'shift',gender=200*p[2]-100,
                nativeFormantEnabled=bool(p[22]),rawControls=p,rawNoteMask=notes,controllerControl=controller,
                implementationStatus='partial',approximate=True,
                **midi,
                fidelity='independent-midi-harmonization' if harmonize else 'decoded-automatic-formant-reference-independent-yin-psola',
                limitations=['Independent monophonic YIN detector and pitch-synchronous overlap-add; native detection, latency and PCM parity are unmeasured.',
                             'MIDI harmony uses up to four project notes on the saved port. Native voice transitions and external MIDI input are unverified.' if harmonize else
                             'Independent formant/gender grain processing and L/R detection differ from native DSP.'])


def decode_midi_out(payload):
    # Version 7, default channel, as saved by the two MIDI Out tracks in Bien Duro.
    if len(payload)!=383 or payload[:24]!=bytes.fromhex('0700000000000000ffffffffffffffffffffffff00000000'):
        return None
    port=struct.unpack_from('<I',payload,24)[0]
    if port>255:
        return None
    return dict(port=port,channel=1)
