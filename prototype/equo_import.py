"""Independent volume-bank reader for EQUO v3 and v4."""
import math
import struct


def decode_equo(data):
    if len(data) not in (4139, 4143):
        return None
    version, = struct.unpack_from('<I', data)
    if (version, len(data)) not in ((3, 4139), (4, 4143)):
        return None

    shift, mix, morph, speed, output = struct.unpack_from('<5i', data, 4096)
    quality, width, send, display_mode, selected, bypass, dry_sum, _ = struct.unpack_from('<5i3B', data, 4116)
    # These profiles use the main output, native rate and Volume banks only.
    if (shift or not 0 <= mix <= 128 or not 0 <= morph <= 7000
            or not 0 <= output <= 256 or quality or not 10 <= width <= 400
            or send != -1 or dry_sum not in (0, 1) or bypass not in (0, 1)):
        return None
    if any(status for _, status in struct.iter_unpack('<fi', data[4:748])):
        return None

    banks = [[] for _ in range(9)]
    for index, (volume, pan, send_level) in enumerate(struct.iter_unpack('<3f', data[748:4096])):
        if not math.isfinite(volume) or not -1 <= volume <= 2 or pan != 1 or send_level != 1:
            return None
        banks[index // 31].append(volume)

    position = morph / 1000
    first = int(position)
    second = min(first + 1, 7)
    fraction = position - first
    mix /= 128
    volume_gain = lambda x: (3 ** x - 1) / 2
    def mixed_gain(value):
        return volume_gain(1 + mix * (value - 1))

    bands = []
    for a, b, master in zip(banks[first], banks[second], banks[8]):
        left, right = mixed_gain(a), mixed_gain(b)
        bands.append(volume_gain(master) * (left + fraction * (right - left)))
    gain = (11 ** (output / 128) - 1) / 10
    return dict(type='equo', version=version, bands=bands, bandwidth=width / 100,
                upperBandResponse='double-rate',
                morph=position, sourceBanks=banks, outputGain=gain, drySum=bool(dry_sum),
                internalBypass=bool(bypass), sourceControls=dict(mix=mix, speed=speed,
                    selectedBank=selected, displayMode=display_mode),
                implementationStatus='partial',
                limitations=['Static 31-band Volume bank morph and Master curve. '
                             'The upper bands use independent 2× interpolation. Whole-bank HQ, automation and per-band pan/send are outside this profile.'])
