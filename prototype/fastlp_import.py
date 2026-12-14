"""Fast LP v1 controls recovered statically; independent dynamic DSP."""
import struct


def decode_fastlp(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 12:
        return None
    version, cutoff, resonance = struct.unpack('<3i', payload)
    if version != 1 or not 0 <= cutoff <= 1024 or not 0 <= resonance <= 1024:
        return None
    return dict(type='fastLP', cutoff=cutoff/1024, resonance=resonance/1024,
                rawFastLP=[cutoff, resonance], profile='fast-lp-v1-controls',
                implementationStatus='partial', neutralAudio=cutoff==1024 and resonance==0,
                approximate=True,
                limitations=['Recovered normalized coefficient laws and independent two-state filter; stationary open cutoff/zero resonance is exact passthrough.',
                             'Native x87 rounding, host-block coefficient ramps and parameter transition smoothing are not bit-identically reconstructed.'])
