"""Bounded WaveShaper controls/curve reader; no native plugin execution."""
import math
import struct


def decode_waveshaper(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or not 106 <= len(payload) <= 24636:
        return None
    try:
        version, pre, mix, post, bipolar, dc, oversampling = struct.unpack_from('<4I2BI', payload)
        if version not in (1,0x20003,0x40003) or not (0 <= pre <= 256 and 0 <= mix <= 128 and 0 <= post <= 256):
            return None
        legacy = version == 1
        if bipolar not in ((0, 1) if legacy else (0,)) or dc not in (0, 1) or oversampling not in range(5):
            return None
        kind, graph_version, count = struct.unpack_from('<3I', payload, 22)
        record = '<fffI' if legacy else '<ddfI'
        stride = struct.calcsize(record)
        overhead = {1: 54, 0x20003: 58, 0x40003: 60}[version]
        if ((kind, graph_version) != (3, 1 if legacy else 3)
                or not 2 <= count <= 1024 or len(payload) != overhead + stride * count):
            return None
        points, x = [], 0.0
        for i in range(count):
            delta, y, tension, flags = struct.unpack_from(record, payload, 34 + stride * i)
            if (not all(math.isfinite(v) for v in (delta, y, tension))
                    or not 0 <= delta <= 1 or not 0 <= y <= 1 or abs(tension) > 1
                    or (flags & ~0x10000) not in (0, 0x01000000, 0x02000000, 0xff000000,
                                                                9, 0x01000009, 0x02000009, 0xff000009)):
                return None
            x += delta
            if x > (1.000002 if legacy else 1.000001):
                return None
            points.append(dict(x=min(x, 1), y=y, tension=tension, sourceFlags=flags))
        if legacy and points[0]['x'] <= .000002 and abs(x - 1) <= .000002:
            points[0]['x'], points[-1]['x'] = 0, 1
        if points[0]['x'] != 0 or abs(points[-1]['x'] - 1) > .000001:
            return None
        at = 34 + stride * count
        if struct.unpack_from('<5i', payload, at) != (0, -1, -1, -1, -1):
            return None
        flags=0 if legacy else struct.unpack_from('<I',payload,at+20)[0]
        interpolate,smooth=struct.unpack_from('<BB',payload,at+24) if version==0x40003 else (0,0)
        # Native field+0x768 is SettingsBtn, not an audio/graph transform.
        if flags not in (0,1) or interpolate not in (0,1) or smooth not in (0,1):
            return None
        result=dict(type='waveshaper', profile='waveshaper-v4-curve3', raw=[pre, mix, post],
                    preGain=(4 ** (pre / 128) - 1) / 3, mix=mix / 128,
                    postGain=1 if post == 128 else (11 ** (post / 128) - 1) / 10,
                    bipolar=bool(bipolar), removeDC=bool(dc), oversample=1 << oversampling,
                    interpolate=bool(interpolate), smooth=bool(smooth), points=points,
                    implementationStatus='partial', approximate=True,
                    limitations=['Independent oversampling and DC filter; native PCM parity is not established.',
                                 'Native parameter smoothing and unobserved curve/flag modes are not reproduced.'])
        if smooth:result['limitations'][1]='Gain smoothing reconstructed independently from the observed5ms/-20dB law; native rounding and full PCM parity unmeasured.'
        if flags:result['sourceUiFlags']=flags
        if version==0x20003:result['carrierVersion']=2
        if legacy:result.update(carrierVersion=1, profile='waveshaper-v1-curve1')
        return result
    except (ValueError, struct.error, BufferError, OverflowError):
        return None
