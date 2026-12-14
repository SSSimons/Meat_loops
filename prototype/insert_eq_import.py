"""Independent bounded decoding of mixer-integrated EQ controls, not plugin DSP.

Parameter identities/ranges: PyFLP mixer format documentation. Physical frequency
interpolation and resonance conversion are explicitly approximate; see
research/insert-eq-20261018.md. No FL installation is used at runtime.
"""
import math

EQ_PARAMETERS = frozenset((208, 209, 210, 216, 217, 218, 224, 225, 226))
FREQUENCY_ANCHORS = ((0, 10), (5777, 90), (33145, 1500), (55825, 8000), (65536, 16000))
DEFAULT_RAW_FREQUENCIES = (5777, 33145, 55825)


def frequency_from_raw(raw):
    """Monotonic log interpolation through documented physical anchors."""
    if type(raw) is not int or not 0 <= raw <= 65536:
        raise ValueError('Invalid Insert EQ frequency control')
    for (a, lo), (b, hi) in zip(FREQUENCY_ANCHORS, FREQUENCY_ANCHORS[1:]):
        if raw <= b:
            return lo * math.exp(math.log(hi / lo) * (raw - a) / (b - a))
    return 16000.0


def resonance_from_raw(raw):
    """Meat Loops width approximation, centered at the documented raw default."""
    if type(raw) is not int or not 0 <= raw <= 65536:
        raise ValueError('Invalid Insert EQ width control')
    return max(.1, min(12, math.sqrt(.5) * 2 ** ((17500 - raw) / 16384)))


def decode_insert_eq(values):
    """Decode at most nine known raw controls from an already-addressed insert.

    Unknown/out-of-range controls are retained as diagnostics but never used as
    physical filter parameters. Missing controls use public defaults. Does not
    mutate the supplied map. Call once after collecting all mixer event rows.
    """
    if not isinstance(values, dict):
        raise ValueError('Insert EQ controls must be a map')
    if len(values) > 64:
        raise ValueError('Too many Insert EQ controls')
    source, invalid, unknown = {}, [], []
    for parameter, value in values.items():
        if type(parameter) is not int or parameter not in EQ_PARAMETERS:
            unknown.append(str(parameter)[:64])
            continue
        bounds = (-1800, 1800) if parameter < 216 else (0, 65536)
        if type(value) is not int or not bounds[0] <= value <= bounds[1]:
            invalid.append(parameter)
        else:
            source[parameter] = value
    bands = []
    for index, kind in enumerate(('lowshelf', 'peaking', 'highshelf')):
        gain = source.get(208 + index, 0)
        freq = source.get(216 + index, DEFAULT_RAW_FREQUENCIES[index])
        width = source.get(224 + index, 17500)
        bands.append(dict(type=kind, frequency=frequency_from_raw(freq), gainDb=gain / 100,
                          q=resonance_from_raw(width), enabled=True,
                          raw=dict(gain=gain, frequency=freq, width=width)))
    return dict(enabled=True, bands=bands, sourceRaw={str(k): v for k, v in source.items()},
                invalidParameters=invalid, unknownParameters=unknown,
                approximate=True, implementation='independent-three-band-biquad',
                fidelity='gain-decoded-frequency-anchor-interpolation-q-approximate')
