"""Bounded Peak Controller state and observed FL26 internal-link decoder.

Native code is never loaded. The admitted profile has no LFO or tension;
unknown controller carriers/formulas remain explicitly unsupported.
"""
import math
import struct


def decode_peak_controller(payload):
    if not isinstance(payload, (bytes, bytearray, memoryview)) or len(payload) != 42:
        return None
    raw = list(struct.unpack_from('<10i', payload))
    mute, ramp = payload[40:42]
    bounds = [(0, 65536), (-256, 256), (-128, 128), (5, 128),
              (0, 65536), (-256, 256), (-128, 128), (200, 65536), (0, 4), (0, 65535)]
    if any(not lo <= value <= hi for value, (lo, hi) in zip(raw, bounds)) or mute not in (0, 1) or ramp not in (0, 1):
        return None
    # Only the verified stationary Peak-only profile. Do not label arbitrary
    # LFO/ramp/tension state as executing a surrogate guessed from its name.
    if any(raw[i] for i in (2, 4, 5, 6)) or ramp:
        return None
    amount = math.copysign(math.expm1(math.log(6) * abs(raw[1]) / 256) * .4, raw[1]) if raw[1] else 0
    return dict(type='peakController', profile='peak-controller-42-peak-only',
                peakBase=raw[0] / 65536, peakAmount=amount, peakTension=0,
                peakDecayRaw=raw[3], muteOutput=bool(mute), rampControllers=False,
                lfoEnabled=False, rawControls=raw, controllerLinks=[],
                implementationStatus='partial', approximate=True,
                limitations=['Saved audio mute and Peak-only inverted mixer-volume links execute independently.',
                             'Continuous linear peak release replaces native host-tick updates; exact native timing is unmeasured.',
                             'LFO, nonzero tension, ramp and arbitrary controller formulas remain unsupported.'])


def parse_peak_controller_links(events, mixer):
    """Attach strictly verified Event227/230 Peak -> mixer-volume links.

    Returns diagnostics for recognized Peak sources, including rejected target
    or formula profiles. Automation-channel links are outside this function.
    The saved modern address is 0x2000 + insert*64 + slot (not old 0x7000).
    """
    inserts = {row['id']: row for row in mixer.get('inserts', [])}
    diagnostics = []
    pending = None

    def finish():
        nonlocal pending
        if pending is None:
            return
        effect, row = pending
        pending = None
        target_address = row['targetTag'] >> 16
        target_id, slot = divmod(target_address - 0x2000, 64)
        valid_target = (0x2000 <= target_address < 0x2000 + 501 * 64 and slot == 0 and
                        row['targetTag'] & 65535 == 0x1fc0 and target_id in inserts)
        formula = ''.join(row.get('formula', '').split()).casefold()
        row['supported'] = bool(row['sourceOutput'] == 1 and valid_target and formula == '1-input' and
                                row['rawReserved'] == 0 and row['rawFlags'] == 8)
        if row['supported']:
            target = dict(scope='insert', id=target_id, parameter='volume')
            link = dict(output=1, formula='1-Input', target=target, sourceOffset=row['sourceOffset'])
            effect.setdefault('controllerLinks', []).append(link)
            row['target'] = target
        else:
            row['reason'] = 'Only Peak output1 -> mixer volume with 1-Input is verified.'
        diagnostics.append(row)

    for eid, payload, offset in events:
        if eid == 227:
            finish()
            if len(payload) != 20:
                continue
            source, reserved, target, flags, unknown = struct.unpack('<5I', payload)
            parameter, address = source & 65535, source >> 16
            if not (0x2000 <= address < 0x2000 + 501 * 64 and 0x8000 <= parameter <= 0x8002):
                continue
            insert_id, slot = divmod(address - 0x2000, 64)
            effect = next((e for e in inserts.get(insert_id, {}).get('effects', [])
                           if e.get('slot') == slot and e.get('type') == 'peakController'), None)
            if effect is None:
                continue
            pending = effect, dict(sourceInsert=insert_id, sourceSlot=slot, sourceOutput=parameter - 0x8000,
                                  sourceTag=source, targetTag=target, sourceOffset=offset,
                                  rawReserved=reserved, rawFlags=flags, rawUnknown=unknown)
        elif eid == 230 and pending is not None:
            # No eval: only this exact safe formula is admitted after decoding.
            if len(payload) <= 256 and len(payload) % 2 == 0:
                try:
                    pending[1]['formula'] = payload.decode('utf-16le').rstrip('\0')
                except UnicodeDecodeError:
                    pass
            finish()
        elif pending is not None:
            finish()
    finish()
    return diagnostics
