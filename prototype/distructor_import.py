"""Strict Distructor v5 module profiles recovered from project states.

Retains separate distortion/filter/cabinet selectors and all module banks.
Admitted algorithms are independent; one portable cabinet IR is audio data.
"""
import math
import struct
import json
from pathlib import Path
from classic_effect_import import decode_fast_dist

try:
    CABINET_PROFILES=json.loads(Path(__file__).with_name('distructor-cabinet-profiles.json').read_text(encoding='utf8'))
except FileNotFoundError:
    # Public distributions omit third-party impulse responses.
    CABINET_PROFILES={}


def decode_distructor(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) < 34:
        return None
    data = bytes(payload)
    version, module_count = struct.unpack_from('<2i', data)
    if version != 5 or not 1 <= module_count <= 4 or len(data) != 34 + module_count * 231:
        return None
    trailer = 8 + module_count * 231
    limiter, count = data[trailer], struct.unpack_from('<i', data, trailer + 1)[0]
    order = list(struct.unpack_from('<4i', data, trailer + 5))
    if limiter not in (0,1) or count != 4 or sorted(order) != [0, 1, 2, 3]:
        return None
    if struct.unpack_from('<i', data, trailer + 21)[0] != 0 or data[trailer + 25] not in (0, 1):
        return None
    modules = []
    for i in range(module_count):
        base = 8 + i * 231
        version, kind, algorithm, quality = struct.unpack_from('<4i', data, base)
        dc_block, bypass = data[base + 16:base + 18]
        filter_id=struct.unpack_from('<i',data,base+18)[0]
        cabinet_id=struct.unpack_from('<i',data,base+23)[0]
        bank = list(struct.unpack_from('<49i', data, base + 27))
        if version != 4 or kind not in range(4) or algorithm not in range(18) or filter_id not in range(22) or cabinet_id not in range(59) or quality not in range(5) or dc_block not in (0, 1) or bypass not in (0, 1):
            return None
        if data[base + 22] not in (0, 1) or struct.unpack_from('<2i', data, base + 223) != (0, 0):
            return None
        if any(abs(v) > 100000 for v in bank) or any(not 0 <= bank[j] <= 10000 for j in (36, 37, 38)):
            return None
        module = dict(id=i, section=kind, algorithmId=algorithm, oversamplingSelector=quality,
                      enabled=not bool(bypass), dcBlock=bool(dc_block), raw=bank,
                      inputGain=bank[36] / 5000, mix=bank[37] / 10000, outputGain=bank[38] / 5000)
        module.update(distortionId=algorithm,filterId=filter_id,filterHighQuality=bool(data[base+22]),cabinetId=cabinet_id)
        if kind == 1 and filter_id == 0:
            if not 0 <= bank[39] <= 10000 or bank[40] != 0:
                return None
            module.update(algorithm='lowpass6', name='Low pass 6', cutoffHz=20 * 2 ** (bank[39] / 1000),
                          resonance=bank[40] / 10000)
        elif kind == 1 and filter_id == 14:
            if not 0 <= bank[39] <= 10000 or not 0 <= bank[40] <= 10000:
                return None
            module.update(algorithm='combMinus',name='Comb filter -',cutoffHz=20*2**(bank[39]/1000),resonance=bank[40]/10000)
        elif kind == 3 and cabinet_id == 1 and '1' in CABINET_PROFILES:
            if bank[41] != 0 or bank[42] != 0:
                return None
            module.update(algorithm='cabinet',name='Cabinet Blues',impulse=dict(CABINET_PROFILES['1']))
        elif kind == 0 and algorithm == 0:
            if any(not 0 <= bank[j] <= 10000 for j in range(5)) or bank[5] not in (0,1):
                return None
            module.update(algorithm='bloodOverdrive',name='Blood overdrive',preBand=bank[0]/10000,color=bank[1]/10000,
                          preAmp=bank[2]/10000,postGain=bank[3]/10000,postFilter=bank[4]/10000,x100=bool(bank[5]))
        elif kind == 0 and algorithm == 2:
            if not 0 <= bank[21] <= 127 or not 0 <= bank[22] <= 256:
                return None
            module.update(algorithm='softClipper',name='Soft clipper',knee=bank[21]/128,
                          postGain=1 if bank[22]==128 else (11**(bank[22]/128)-1)/10)
        elif kind == 0 and algorithm == 1:
            pre, threshold, mix, post, mode = bank[16:21]
            fast_dist = decode_fast_dist(struct.pack('<5i', pre, threshold, mode, mix, post))
            if not fast_dist:
                return None
            module.update(algorithm='fastDist', name='Fast dist',
                          fastDist={key: fast_dist[key] for key in ('preRaw', 'thresholdRaw', 'mode', 'mixRaw', 'postRaw')})
        elif kind == 0 and algorithm == 15:
            if any(not 0 <= value <= 10000 for value in bank[10:15]) or bank[15] != 1:
                return None
            module.update(algorithm='aperture', name='Aperture', preGain=1 + bank[10] / 500,
                          crossover=bank[11] / 5000 - 1, bias=bank[12] / 5000 - 1,
                          foldThreshold=.5 + bank[13] / 20000, warp=bank[14] / 5000 - 1)
        elif kind == 0 and algorithm == 5:
            if not (0 <= bank[23] <= 1000 and -500 <= bank[24] <= 500 and bank[25] == 1000 and bank[26] == 0 and 500 <= bank[27] <= 1100):
                return None
            power = 2 ** (bank[23] / 100 - 4)
            module.update(algorithm='harmorFlathat', name='Harmor Flathat', preGain=power * math.pi,
                          asymmetry=bank[24] / 500,
                          postGain=(1 - abs(bank[26] / 1000)) / (math.atan(power) * math.pi),
                          postCutoffHz=None if bank[27] == 1100 else 20 * 2 ** (bank[27] / 100))
        elif bypass:
            module.update(algorithm='bypass', name='Bypassed unsupported module')
        else:
            return None
        modules.append(module)
    for i in range(module_count, 4):
        modules.append(dict(id=i, algorithm='bypass', name='Empty module', enabled=False,
                            dcBlock=False, oversamplingSelector=0, inputGain=1, outputGain=1, mix=0))
    return dict(type='distructor', version=5, modules=modules, order=order, sourceModuleCount=module_count,
                wrapperLimiter=bool(limiter), implementationStatus='partial', approximate=True,
                implementation='independent-ordered-module-chain',
                limitations=['Saved module order executes independently. Fast Dist and Aperture are supported with static controls; Aperture is DC-centered and native transitions differ.',
                             'Admitted LP6/Comb minus, Blood, Soft Clipper, Flathat and cabinet IR use independent DSP; native response/smoothing/oversampling may differ.',
                             'Other active algorithms/IRs and non-neutral cabinet separation remain unsupported; comb resonance law is an independent approximation. Wrapper limiter uses a stateless exponential knee.'])
