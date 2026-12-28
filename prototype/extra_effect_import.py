"""Bounded saved-control profiles; independent DSP is not native audio parity.

See THREE_EFFECTS.md for evidence, observed versions and remaining limitations.
Unknown versions retain their opaque state through the caller.
"""
import struct


def decode_extra_effect(name, payload):
    if name == 'Fruity Bass Boost':
        if len(payload) != 12:
            return None
        version, frequency, amount = struct.unpack('<3I', payload)
        if version not in (0, 1) or max(frequency, amount) > 1024:
            return None
        return dict(type='bassBoost', bassFrequency=round(20+80*frequency/1024),
                    bassAmount=amount/1024, rawControls=[frequency, amount],
                    fidelity='controls-decoded-independent-low-bass-filter')
    if name == 'Frequency Shifter':
        # v4: ten knobs, flags and a side-input selector. This profile uses
        # the internal oscillator and the two free-running frequency ranges.
        if len(payload)!=52:return None
        version,mix,mode,freq,stereo,left,right,feedback,width,span,phase,flags,side=struct.unpack('<13i',payload)
        if (version!=4 or mode!=0 or span not in (0,1) or flags or side
                or not -70000<=freq<=70000 or (stereo,left,right,width,phase)!=(0,10000,10000,10000,5000)
                or not 0<=mix<=10000 or not 0<=feedback<=10000):return None
        return dict(type='frequencyShifter',shiftPosition=freq/70000,shiftRange=span,
                    shiftMix=mix/10000,shiftFeedback=1.005*(feedback/5000-1),
                    rawControls=list(struct.unpack_from('<10i',payload,4)),
                    implementationStatus='partial',approximate=True,
                    fidelity='independent-quadrature-frequency-shift',
                    limitations=['Independent all-pass quadrature network and feedback smoothing.',
                                 'Free-running HQ profile only. No tempo sync, ring modulation or external input.'])
    if name == 'Frequency Splitter':
        if len(payload) != 113 or struct.unpack_from('<I', payload)[0] != 4:
            return None
        p=list(struct.unpack_from('<14i', payload, 4))
        sends=list(struct.unpack_from('<3i',payload,60))
        mute_mask=struct.unpack_from('<I',payload,84)[0]
        if (any(not 0 <= v <= 65536 for v in p[:2]) or any(not 0 <= v <= 7 for v in p[2:4])
                or p[4] not in (0, 1) or p[5] not in (0, 1) or not 0 <= p[6] <= 5
                or not 0 <= p[7] <= 65536 or any(not -1800 <= v <= 1800 for v in p[8:14])
                or any(not 0 <= v <= 999 for v in sends) or mute_mask > 63):
            return None
        # REA 0x73fac0: 14 controls + 3 send selectors, followed by UI fields
        # and six mute bits at byte 84 (sends first, then main).
        return dict(type='frequencySplitter', splitLowHz=30*(16000/30)**(p[0]/65536),
                    splitHighHz=30*(16000/30)**(p[1]/65536), splitBands=3 if p[5] else 2,
                    splitLowOrder=[1,2,3,4,6,8,12,16][p[2]], splitHighOrder=[1,2,3,4,6,8,12,16][p[3]],
                    splitLowDb=p[11]/100, splitMidDb=p[12]/100, splitHighDb=p[13]/100,
                    splitLowMute=(mute_mask>>3)&1,splitMidMute=(mute_mask>>4)&1,splitHighMute=(mute_mask>>5)&1,
                    sourceSendIndices=sends,sourceSendMuteMask=mute_mask&7,
                    sourceSlopes=[6,12,18,24,36,48,72,96], sourceSlopeIndices=p[2:4],
                    sourceLinearPhase=bool(p[4]), rawControls=p, extraStateHex=payload[60:].hex(),
                    implementationStatus='partial',
                    limitations=['Independent complementary IIR main output; native slope/phase response differs.',
                                 'Patcher can route per-band sends. Standalone mixer sends are not reproduced.'],
                    fidelity='saved-main-levels-independent-crossover')
    if name == 'LuxeVerb':
        if len(payload) < 4:
            return None
        version=struct.unpack_from('<I',payload)[0]
        if (version,len(payload)) not in ((7,165),(8,169)):
            return None
        # REA 0x72f610 reads the same control array at +0x1c0: v7 has
        # 0x98 bytes, v8 0x9c. The added control's semantics are unknown.
        extra=list(struct.unpack_from('<i',payload,165)) if version==8 else []
        if extra and extra != [1]:
            return None  # Only the selected project's observed v8 profile.
        p=list(struct.unpack_from('<38i', payload, 13))
        bounds=[(-600,1500),(40,20000),(20,5000),(0,1),(250,20000),(0,5000),(1,768),
                (0,1000),(0,100),(1,100),(0,1000),(0,100),(0,1000),(0,2),(0,1),(0,1),
                (-120,120),(10,5000),(1,768),(0,1000),(20,5000),(20,5000),(0,1000),
                (-1000,1000),(-6000,0),(50,1000),(50,1000),(0,100),(0,4),(0,1),
                (20,2000),(10,1000),(-600,1500),(-600,1500),(40,10000),(-1800,1800),(25,5000),(0,200)]
        if any(not low <= value <= high for value,(low,high) in zip(p,bounds)):
            return None
        # REA 0x730100 and 0x72deb0: normalize to the DFM range, then
        # low + (high-low) * normalized**(1/shape). These are control units,
        # not linear milliseconds/Hz despite the saved integer ranges.
        curve=lambda value,lo,hi,out_lo,out_hi,shape: out_lo+(out_hi-out_lo)*((value-lo)/(hi-lo))**(1/shape)
        gain=lambda v: 0 if v <= -600 else 10**(curve(v,-600,1500,-60,15,2)/20)
        decay=curve(p[4],250,20000,.25,20,.4)
        predelay=curve(p[5],0,5000,0,500,.5)/1000
        high_cut=curve(p[1],40,20000,40,20000,1.5)
        low_cut=curve(p[2],20,5000,20,5000,.5)
        peak_hz=curve(p[34],40,10000,40,10000,.5)
        peak_q=.25+4.75*(p[36]-25)/4975
        # SaveRestore v7/v8: UI selection uint32 followed by predelay sync,
        # feedback sync, spectrum visibility and two UI flags. Spectrum is not
        # a tempo/DSP flag. Read controls, not current visual wheel visibility.
        predelay_sync, feedback_sync = payload[8], payload[9]
        if predelay_sync not in (0,1) or feedback_sync not in (0,1):
            return None
        feedback_active=bool(p[15] and p[19])
        envelope_active=bool(p[28] and (p[23] or p[27]!=50))
        unsupported=[]
        if p[14]:unsupported.append('native-high-quality-algorithm')
        if envelope_active and p[29]:unsupported.append('external-envelope-sidechain')
        if envelope_active and p[28] not in (1,2):unsupported.append('envelope-mode-'+str(p[28]))
        return dict(type='luxeVerb', luxeInput=gain(p[0]), luxeDry=gain(p[32]), luxeWet=gain(p[33]),
                    luxeDecay=decay, luxePredelay=predelay, luxeSize=p[9]/100,
                    luxeBrightness=p[7]/1000, luxeCharacter=p[8]/100, luxeDiffusion=p[12]/1000,
                    luxeModulation=p[11]/100, luxeModRate=p[10]/1000, luxeLowCut=low_cut, luxeHighCut=high_cut,
                    luxePeakHz=peak_hz, luxePeakDb=p[35]/100, luxePeakQ=peak_q, luxeWidth=p[37]/100,
                    luxeFreeze=p[13], luxeHighQuality=p[14], luxeFeedbackEnabled=p[15],
                    luxeFeedbackPitch=p[16]/10, luxeFeedbackDelay=p[17]/10000,
                    luxeFeedbackGain=p[19]/1000, luxeFeedbackHighCut=curve(p[20],20,5000,20,5000,.5),
                    luxeFeedbackLowCut=curve(p[21],20,5000,20,5000,.5), luxeFeedbackMix=p[22]/1000,
                    luxeEnvScale=p[23]/1000, luxeEnvThresholdDb=p[24]/100,
                    luxeEnvAttack=p[25]/1000, luxeEnvRelease=p[26]/1000,
                    luxeEnvOffset=p[27]/100-.5, luxeEnvMode=p[28] if p[28] in (0,1,2) else 0,
                    luxeEnvSidechain=p[29], luxeEnvLowCut=curve(p[30],20,2000,20,2000,.5),
                    luxeEnvSmoothing=(1+99*(p[31]-10)/990)/1000,
                    luxePredelaySync=predelay_sync, luxeFeedbackSync=feedback_sync,
                    luxePredelayBeats=16*(p[6]-1)/767, luxeFeedbackBeats=16*(p[18]-1)/767,
                    luxeReverb=p[3], rawControls=p, headerHex=payload[4:13].hex(),
                    sourceVersion=version, sourceExtraControls=extra,
                    unsupportedActiveFeatures=unsupported,
                    featureStatus=dict(freeze='independent' if p[13] else 'inactive',
                        pitchFeedback='independent' if feedback_active else 'inactive',
                        envelope=('unsupported-external-sidechain' if p[29] else 'independent' if p[28] in (1,2) else 'unsupported-mode') if envelope_active else 'inactive',
                        tempo='independent' if predelay_sync or feedback_active and feedback_sync else 'inactive',
                        nativeHighQuality='unsupported-active' if p[14] else 'inactive',
                        highQualityInterpolation='four-point-lagrange' if p[14] else 'linear'),
                    implementationStatus='partial',
                    limitations=['Stereo excitation, wet-only output EQ and the internal envelope detector follow the recovered signal path; reverb, modulation and diffusion use an independent FDN.',
                                 'Envelope-to-parameter mapping, freeze/sustain and pitch feedback use independent bounded algorithms; native transient/aliasing equivalence is unmeasured.',
                                 'Saved HQ selects four-point Lagrange fractional-delay interpolation; native HQ delay layout remains approximate. External envelope sidechain is not connected; tempo delays are capped at 2 seconds.']+
                                (['Version 8 additional control 38 is preserved without executing its unknown DSP behavior.'] if extra else []),
                    fidelity=f'v{version}-controls-independent-reverb-approximation')
    return None
