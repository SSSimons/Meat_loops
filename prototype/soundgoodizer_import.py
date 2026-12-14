"""Soundgoodizer v3 -> independent Maximus with decoded numerical profiles.

No original preset files, plugin code or FL installation are needed at runtime.
Amount is LMH blend before the master, not an outer wet/dry mix.
"""
import copy
import json
from pathlib import Path
import struct

_PROFILES=json.loads(Path(__file__).with_name('soundgoodizer-profiles.json').read_text(encoding='utf8'))

def decode_soundgoodizer(payload):
    if not isinstance(payload,(bytes,bytearray,memoryview)) or len(payload)!=12:return None
    try:version,mode,amount=struct.unpack('<3i',bytes(payload))
    except (ValueError,TypeError,BufferError,struct.error):return None
    if version!=3 or mode not in range(4) or not 0<=amount<=1000:return None
    effect=copy.deepcopy(_PROFILES[mode])
    effect.update(sourcePlugin='Soundgoodizer',bandMix=amount/1000,
                  soundgoodizerMode=mode,soundgoodizerAmount=amount/1000,
                  rawSoundgoodizer=[version,mode,amount])
    return effect
