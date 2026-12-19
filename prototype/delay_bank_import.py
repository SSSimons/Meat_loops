"""Read the fixed-size Fruity Delay Bank v15/16 carrier without a plugin host."""
import math
import struct


def _level(raw):
    return math.copysign(math.expm1(math.log(11) * abs(raw) / 128) / 10, raw)


def _filter(kind, order, cutoff, resonance):
    return dict(kind=kind, stages=order + 1, cutoff=cutoff / 65536, resonance=resonance / 65536)


def decode_delay_bank(payload, bpm=120):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 792:
        return None
    if not isinstance(bpm, (int, float)) or not 10 <= bpm <= 999:
        return None
    data = bytes(payload)
    if len(data) != 792:
        return None
    version, dry, wet, send, feedback = struct.unpack_from('<5i', data)
    oversample, = struct.unpack_from('<i', data, 532)
    if version not in (15, 16) or oversample not in (0, 1) or not all(0 <= v <= 128 for v in (dry, wet, send, feedback)):
        return None
    banks = []
    for index in range(8):
        controls = list(struct.unpack_from('<16i', data, 20 + 64 * index))
        kind, order, fb_kind, fb_order, post, mode, division, shape, enabled, leave, sync = struct.unpack_from(
            '<4iBi2i3B', data, 536 + 32 * index)
        if enabled not in (0, 1):
            return None
        if not enabled:
            continue
        if version == 15:
            controls[8] *= 10
        bounds = [(-128, 128), (-160, 160), (0, 65536), (0, 65536), (0, 256),
                  (-128, 128), (-128, 128), (-128, 128), (0, 7680), (-512, 512),
                  (0, 65536), (0, 65536), (0, 256), (-128, 128), (-160, 160), (-160, 160)]
        if any(not lo <= v <= hi for v, (lo, hi) in zip(controls, bounds)):
            return None
        if (kind not in range(5) or fb_kind not in range(5) or order not in range(3) or fb_order not in range(3)
                or mode not in range(4) or division != 0 or shape != 0 or max(post, leave, sync) > 1):
            return None
        c = controls
        offset = math.copysign(math.expm1(math.log(1001) * abs(c[9]) / 512) * .0005, c[9])
        banks.append(dict(index=index, inputPan=c[0]/128, inputGain=_level(c[1]),
                          inputFilter=_filter(kind, order, c[2], c[3]), postFilter=bool(post),
                          feedbackPan=c[5]/128, feedback=c[6]/128, separation=c[7]/128,
                          tempoSync=bool(sync), delayBeats=c[8]/1920, delaySeconds=c[8]/3840,
                          stereoOffset=offset, feedbackFilter=_filter(fb_kind, fb_order, c[10], c[11]),
                          outputPan=c[13]/128, outputGain=_level(c[14]), nextGain=_level(c[15]),
                          delayMode=mode, leaveFirst=bool(leave)))
    if not banks:
        return None
    return dict(type='delayBank', version=version, bpm=bpm, banks=banks, oversample=bool(oversample),
                dryLevel=dry/128, wetLevel=wet/128, inputLevel=send/128, feedbackLevel=feedback/128,
                implementationStatus='partial', approximate=True,
                limitations=['Independent filter response, panning, oversampling and tempo transitions are approximate.',
                             'Supports Off, LP, BP, Notch and HP filters without grain modulation.'])
