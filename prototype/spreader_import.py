"""Strict saved-state decoder; independent Spreader DSP is approximate.

See research/stroll_fx_20261024/spreader/FINDINGS.md. UI monitor state is
preserved separately and is never interpreted as audio routing.
"""
import struct


def decode_spreader(payload):
    if len(payload) != 30:
        return None
    version, width, separation, low, mono, enabled, display, pre, post = struct.unpack('<7i2B', payload)
    # Static REA 0x6d97d1 / 0x6d99f0: normalize the 1000..1000000
    # control first. The frequency mapping is piecewise linear, not raw Hz.
    if not (version == 65539 and 0 <= width <= 10000
            and -10000 <= separation <= 10000 and 0 <= low <= 1000000
            and mono in (0, 1) and enabled in (0, 1) and display == 0
            and pre in (0, 1) and post in (0, 1)):
        return None
    normalized=max(0,(low-1000)/999000)
    hz=1000*normalized if normalized<=.5 else 500+9500*(normalized-.5)*2
    if 0<hz<10:return None  # Unverified near-zero profiles must not create unbounded tails.
    return dict(type='spreader', version=version,
                raw=[width, separation, low, mono, enabled],
                # Portable separation is positive toward mono. The FL wheel
                # is positive toward separated; existing Stroll snapshots use 0.
                width=width / 10000, separation=-separation / 10000,
                lowBypassHz=hz, monoBass=bool(mono), effectEnabled=bool(enabled),
                monitorState=[display, pre, post],
                approximate=True, implementationStatus='partial',
                response='two-delay',
                fidelity='recovered-static-two-delay-crossover-routing',
                limitations=['Fixed-control two-delay response uses the observed crossover and phase network.',
                             'Live parameter transitions and native PCM parity remain unverified.'])
