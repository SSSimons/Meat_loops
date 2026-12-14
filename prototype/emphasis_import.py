"""Emphasis v8 Versatile profile with saved gain and detector controls."""
import struct


def decode_emphasis(data):
    if len(data) != 64:
        return None
    version, *raw = struct.unpack('<16i', data)
    bypass, delta, envelope, true_peak, mid_side, mode, drive, link, amount, output, comp, os, hardness = raw[:13]
    if (version != 8 or bypass not in (0, 1) or delta or not 1 <= envelope <= 4
            or true_peak or mid_side not in (0, 1) or mode or comp
            or not all(0 <= x <= 10000 for x in (drive, link, amount, output))
            or not 0 <= hardness <= 9 or not 0 <= os <= 4):
        return None
    return dict(type='emphasis', version=version, raw=raw,
                internalBypass=bool(bypass), midSide=bool(mid_side), mode='versatile',
                envelopeOrder=envelope, inputGainDb=24 * drive / 10000,
                outputGain=(11 ** (output / 10000) - 1) / 10, link=link / 10000,
                amount=amount / 10000, hardness=hardness / 9, sourceOversampling=1 << os,
                lookaheadMs=50,
                implementationStatus='partial',
                limitations=['The two main look-ahead delays total 50 ms in this profile. '
                             'The clean detector uses its saved drive and a spectral estimate. '
                             'Oversampling, release, transient shaping and final peak processing remain approximate.'])
