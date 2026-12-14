"""Bounded independent reader for the observed FLEX v1 saved-state carrier.

No plugin, protected bank or native code is loaded. Framing observations and
control-name evidence are recorded in research/flex_state_20261019.
Unknown bytes remain opaque rather than being interpreted as synthesis data.
"""
from __future__ import annotations

import hashlib
import math
import struct


_STATE_BYTES = 2707
_IDENTITY_BYTES = 2066
_TAIL_VERSION = 65537

# DFM component tags are forwarded unchanged as parameter IDs by the native
# callbacks. The engine saves this same normalized parameter vector. These are
# names/addresses, not recovered native timing, frequency or synthesis laws.
_CONTROL_NAMES = (
    'ampAttack', 'ampHold', 'ampDecay', 'ampSustain', 'ampRelease',
    'filterAttack', 'filterHold', 'filterDecay', 'filterSustain', 'filterRelease',
    'macro1', 'macro2', 'macro3', 'macro4', 'macro5', 'macro6', 'macro7', 'macro8',
    'cutoff', 'filterEnvAmount', 'resonance', 'postCutoff', 'postResonance',
    'postFilterType', 'delayType', 'delayMix', 'delayTime', 'delayFeedback',
    'delayModulation', 'delayColor', 'reverbMix', 'reverbDecay', 'reverbSize',
    'reverbModulation', 'reverbColor', 'limiterPreGain', 'gain', 'delayEnabled',
    'reverbEnabled', 'pitch', 'postFilterEnabled', 'limiterEnabled', 'limiterMix',
    'limiterType', 'reverbModSpeed',
)


def _text_field(data: bytes, start: int) -> str:
    slot = data[start:start + 1025]
    end = slot.find(b'\0')
    if end <= 0:
        raise ValueError('Missing FLEX identity terminator.')
    name = slot[:end].decode('utf-8', errors='strict')
    if any(ord(c) < 32 or ord(c) == 127 for c in name):
        raise ValueError('Invalid FLEX identity text.')
    return name


def _record(data: bytes, at: int, limit: int):
    if at < 0 or at + 12 > limit:
        raise ValueError('Truncated FLEX record header.')
    kind, length = struct.unpack_from('<IQ', data, at)
    start = at + 12
    if length > limit - start:
        raise ValueError('Truncated FLEX record payload.')
    end = start + length
    return kind, data[start:end], end


def decode_flex_state(payload):
    """Return validated identities/raw controls, or None for unknown profiles.

    Supports the exact observed carrier instead of scanning arbitrary bytes for
    plausible floats or preset names. Raw controls preserve their saved order;
    a normalized value alone does not establish a knob's DSP law or bank macro.
    """
    if not isinstance(payload, bytes) or len(payload) != _STATE_BYTES:
        return None
    try:
        if struct.unpack_from('<4I', payload) != (1, 1, _IDENTITY_BYTES, 0):
            return None
        bank = _text_field(payload, 16)
        preset = _text_field(payload, 1041)
        tail = payload[_IDENTITY_BYTES:]
        version, reserved, count = struct.unpack_from('<IQI', tail)
        if version != _TAIL_VERSION or reserved != 0 or count not in (0, 2, 3):
            return None
        records, at = {}, 16
        # Legacy carriers write zero or two here but contain all three records.
        # Do not infer framing by scanning; validate all three records and EOF.
        for _ in range(3):
            kind, content, at = _record(tail, at, len(tail))
            if kind in records:
                return None
            records[kind] = content
        if at != len(tail) or set(records) != {2, 3, 4}:
            return None
        parameters_record = records[2]
        inner_kind, values, end = _record(parameters_record, 0, len(parameters_record))
        if inner_kind != 0 or end != len(parameters_record) or len(values) != 520:
            return None
        if struct.unpack_from('<2I', values) != (2, 128):
            return None
        parameters = list(struct.unpack_from('<128f', values, 8))
        if not all(math.isfinite(value) and 0 <= value <= 1 for value in parameters):
            return None
        if len(records[3]) != 56 or struct.unpack_from('<I', records[3])[0] != 1:
            return None
        if len(records[4]) != 1:
            return None
        # All controls deliberately remain normalized, including enum slots.
        # Native relative AHDSR multipliers depend on protected preset data.
        controls = dict(zip(_CONTROL_NAMES, parameters))
        fidelity = {
            'nativeDSP': False, 'bankDecoded': False,
            'parametersDecoded': 'partial', 'controlRevision': 1,
            'description': '45 saved normalized controls decoded; native synthesis, preset envelopes and bank data are not decoded.',
        }
        raw = {
            'parameters': parameters,
            'parameterVersion': 2,
            'tailVersion': version,
            'opaqueRecords': [
                {'kind': kind, 'bytes': len(records[kind]),
                 'sha256': hashlib.sha256(records[kind]).hexdigest()}
                for kind in (3, 4)
            ],
        }
        result = {
            'profile': 'flex-v1-controls128', 'version': 1,
            'bank': bank, 'preset': preset, 'controls': controls,
            'macros': parameters[10:18], 'raw': raw, 'fidelity': fidelity,
        }
        result['patch'] = {key: result[key] for key in
                           ('version', 'profile', 'bank', 'preset', 'controls', 'macros', 'raw', 'fidelity')}
        return result
    except (ValueError, UnicodeError, struct.error, OverflowError):
        return None
