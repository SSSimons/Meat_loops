"""Bounded Blood Overdrive carrier decoder for an independent approximation.

The saved control bank is preserved separately from the browser DSP; no plugin
code or binary data is needed by the runtime. Control units are normalized knob
positions, not a claim of calibrated native frequency or waveshaper matching.
"""
import struct


def decode_blood(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) not in (32, 36):
        return None
    version, *raw = struct.unpack('<'+'I'*(len(payload)//4), payload)
    if version not in (1, 2, 3) or len(payload) != (36 if version == 3 else 32):
        return None
    # Six serialized controls, followed by two reserved/UI words.
    if any(raw[index] > 10000 for index in (0, 1, 2, 4, 5)) or raw[3] > 1:
        return None
    return dict(type='bloodOverdrive', preBand=raw[0]/10000,
                color=raw[1]/10000, preAmp=raw[2]/10000,
                x100=bool(raw[3]), postFilter=raw[4]/10000,
                postGain=raw[5]/10000, rawBlood=raw,
                stateVersion=version, approximate=True,
                fidelity='independent-overdrive-not-null-tested-against-fl',
                parameterConfidence={
                    'carrier': 'native-reader-v1-v2-32-v3-36-bytes',
                    'controls': 'native-parameter-order-divide-by-10000',
                    'gainCurves': 'native-cubic-preamp-square-postgain',
                    'filterAndShaper': 'independent-response-matched-iir-and-analytic-sine'},
                implementation='independent-response-matched-iir-sine-three-band')
