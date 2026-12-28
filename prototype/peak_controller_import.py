"""Bounded Peak, sine LFO and explicit mixer links. No expression evaluation."""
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
    # Only the verified sine LFO with neutral LFO tension, no ramp.
    lfo = bool(raw[4] or raw[5])
    if raw[6] or ramp or (lfo and raw[8] != 0):
        return None
    def amount(value, scale):
        return math.copysign(math.expm1(math.log(6)*abs(value)/256)*scale, value)
    return dict(type='peakController', profile='peak-controller-42-sine' if lfo else 'peak-controller-42-peak-only',
                peakBase=raw[0]/65536, peakAmount=amount(raw[1], .4), peakTension=raw[2]/128,
                peakDecayRaw=raw[3], muteOutput=bool(mute), rampControllers=False,
                lfoEnabled=lfo, lfoBase=raw[4]/65536, lfoAmount=amount(raw[5], .2),
                lfoSpeed=raw[7]/65536, lfoPhase=raw[9]/65536, rawControls=raw, controllerLinks=[],
                implementationStatus='partial', approximate=True,
                limitations=['Peak tension and sine LFO use independent audio-rate interpolation.',
                             'Native tick rounding, ramping and arbitrary link expressions are not reproduced.'])


def parse_peak_controller_links(events, mixer, ppq=96):
    """Resolve the actual mixer bank after automation address detection."""
    base = mixer.get('automationAddressBase', 0x2000)
    if base not in (0x2000,0x7000):
        return []
    inserts = {row['id']: row for row in mixer.get('inserts', [])}
    diagnostics = []
    pending = None

    def finish():
        nonlocal pending
        if pending is None:
            return
        effect, row = pending
        pending = None
        target_id, slot = divmod((row['targetTag'] >> 16) - base, 64)
        param = row['targetTag'] & 65535
        dest = next((e for e in inserts.get(target_id, {}).get('effects', []) if e.get('slot')==slot), {})
        target = None
        output = row['sourceOutput']
        expression = ''.join(row.get('formula', 'Input').split()).casefold()
        formula = {'input':'Input','input*1':'Input','1-input':'1-Input','1-input*1.6':'1-Input*1.6'}.get(expression)
        if output==1 and param==0x1fc0 and slot==0 and target_id in inserts and formula=='1-Input':
            target = dict(scope='insert', id=target_id, parameter='volume')
        elif output==1 and dest is effect and param==0x1f01 and formula=='1-Input*1.6':
            target = dict(scope='effect', id=target_id, slot=slot, parameter='wet')
        elif formula in ('Input','1-Input') and (output==1 or (output==2 and effect['lfoEnabled'])):
            common = dict(scope='effect', id=target_id, slot=slot)
            if dest.get('type')=='patcherGain' and dest.get('name')=='Fruity Balance' and param==0x8001:
                target = dict(**common, parameter='volume')
            elif dest.get('type')=='frequencySplitter' and param==0x800b:
                target = dict(**common, parameter='splitLowDb')
            elif dest.get('type')=='parametricEQ' and 0x8000<=param<=0x800d:
                n=param-0x8000
                target = dict(**common, parameter='gainDb' if n<7 else 'frequency', band=n%7)
        links=effect.get('controllerLinks',[])
        if output==1 and target_id==row['sourceInsert'] and slot<row['sourceSlot'] and target and target['scope']=='effect':
            target=None  # would close an undelayed control feedback loop
        row['supported'] = bool(target and row['rawReserved']==0 and row['rawFlags']==8
                                and len(links)<32 and not any(l['target']==target for l in links))
        if row['supported']:
            effect['controllerPpq']=ppq
            link = dict(output=output, formula=formula, target=target, sourceOffset=row['sourceOffset'])
            effect.setdefault('controllerLinks', []).append(link)
            row['target'] = target
        else:
            row['reason'] = 'Unverified Peak Controller output, target, flags or formula.'
        diagnostics.append(row)

    for eid, payload, offset in events:
        if eid == 227:
            finish()
            if len(payload) != 20:
                continue
            source, reserved, target, flags, unknown = struct.unpack('<5I', payload)
            parameter, address = source & 65535, source >> 16
            if not (base <= address < base + 501 * 64 and 0x8000 <= parameter <= 0x8002):
                continue
            insert_id, slot = divmod(address - base, 64)
            effect = next((e for e in inserts.get(insert_id, {}).get('effects', [])
                           if e.get('slot') == slot and e.get('type') == 'peakController'), None)
            if effect is None:
                continue
            pending = effect, dict(sourceInsert=insert_id, sourceSlot=slot, sourceOutput=parameter - 0x8000,
                                  sourceTag=source, targetTag=target, sourceOffset=offset,
                                  rawReserved=reserved, rawFlags=flags, rawUnknown=unknown)
        elif eid == 230 and pending is not None:
            # No eval: only this exact safe formula is admitted after decoding.
            pending[1]['formula'] = ''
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
