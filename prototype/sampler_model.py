"""Bounded, independent decoding of documented FL sampler fields.

This module reads data only. It never imports FL binaries, creates plugin
instances, or claims an exact mapping from serialized envelope units to seconds.
Field offsets are cross checked against PyFLP's channel.py; see the evidence
report for the examined FL 26.1.1 file and official envelope/playback semantics.
"""
from __future__ import annotations

import struct

MAX_EVENTS = 4096
MAX_PAYLOAD = 4096
ENVELOPE_NAMES = ('panning', 'volume', 'modX', 'modY', 'pitch')


def parse_sampler_events(events):
    """Decode a single channel's (event_id, payload[, offset]) iterable.

    Missing/malformed values remain None; oneShot is derived only when the
    volume envelope and loop setting are both known. Unknown tails stay opaque.
    Returned envelope timings are raw serialized values, not invented seconds.
    """
    collected = {}
    envelopes = []
    warnings = []
    count = 0
    relevant = {20, 70, 132, 135, 142, 143, 215, 218, 219, 221, 229}
    for item in events:
        count += 1
        if count > MAX_EVENTS:
            raise ValueError('Sampler event limit exceeded.')
        if len(item) not in (2, 3):
            raise ValueError('Expected (id, bytes[, offset]).')
        eid, payload = item[:2]
        if eid not in relevant:
            continue
        if not isinstance(payload, (bytes, bytearray)) or len(payload) > MAX_PAYLOAD:
            raise ValueError('Invalid or oversized sampler payload.')
        payload = bytes(payload)
        if eid == 218:
            if len(envelopes) >= 5:
                raise ValueError('More than five channel envelopes.')
            envelopes.append(payload)
        else:
            if eid in collected:
                warnings.append(f'Duplicate sampler event {eid}; final value used.')
            collected[eid] = payload

    def scalar(eid, fmt, default=None):
        payload = collected.get(eid)
        if payload is None:
            return default
        if len(payload) != struct.calcsize(fmt):
            warnings.append(f'Event {eid}: unexpected scalar size.')
            return None
        return struct.unpack(fmt, payload)[0]

    params = collected.get(215, b'')
    if params and len(params) not in (158, 168):
        warnings.append('Unknown event 215 length; only bounded known prefix decoded.')

    def field(at, fmt):
        size = struct.calcsize(fmt)
        if at+size > len(params):
            return None
        return struct.unpack_from(fmt, params, at)[0]

    def boolean_at(at):
        v = field(at, '<B')
        if v is None:
            return None
        if v not in (0, 1):
            warnings.append(f'Event 215 flag at {at}: unexpected value {v}.')
            return None
        return bool(v)

    fx_flags = scalar(70, '<H')
    flags = scalar(143, '<I')
    cut_raw = collected.get(132)
    cut_group = None
    if cut_raw is not None:
        if len(cut_raw) == 4:
            cut, by = struct.unpack('<HH', cut_raw)
            cut_group = dict(cut=cut, by=by, self=cut != 0 and cut == by)
        else:
            warnings.append('Invalid cut group event size.')
    loop = bool(flags & 8) if flags is not None else None
    root = scalar(135, '<I', 60)
    if root is not None and not 0 <= root <= 131:
        warnings.append('Invalid root note; left unknown.')
        root = None
    pitch = None
    levels = collected.get(219)
    if levels is not None:
        if len(levels) >= 12:
            pitch = struct.unpack_from('<i', levels, 8)[0]
        else:
            warnings.append('Event 219 too short for channel pitch.')

    envs = {}
    if envelopes and len(envelopes) != 5:
        warnings.append('Envelope order unconfirmed without all five records; envelopes left unknown.')
    elif len(envelopes) == 5:
        for name, payload in zip(ENVELOPE_NAMES, envelopes):
            if len(payload) != 68:
                warnings.append(f'{name} envelope: unsupported size {len(payload)}.')
                continue
            raw = struct.unpack('<17i', payload)
            if raw[1] not in (0, 1, -1):
                warnings.append(f'{name} envelope: invalid enabled value {raw[1]}.')
                continue
            envs[name] = dict(enabled=bool(raw[1]), flags=raw[0], tempoSync=bool(raw[0] & 1),
                             predelayRaw=raw[2], attackRaw=raw[3], holdRaw=raw[4],
                             decayRaw=raw[5], sustainRaw=raw[6], releaseRaw=raw[7],
                             amountRaw=raw[8], lfoAmountRaw=raw[11],
                             attackTensionRaw=raw[14], decayTensionRaw=raw[15], releaseTensionRaw=raw[16],
                             timingSecondsConfirmed=False)
    volume = envs.get('volume')
    enabled = volume['enabled'] if volume else None
    if volume and enabled:
        minimal = all(volume[k] == 100 for k in ('predelayRaw','attackRaw','decayRaw','releaseRaw'))
        volume['gateProfile'] = ('minimum-edges-maximum-hold' if minimal and volume['holdRaw'] == 65536 and volume['sustainRaw'] == 0
                                 else 'unconverted-envelope')
        warnings.append('Volume envelope times are serialized units; exact seconds/tension curve are not confirmed.')
    one_shot = not enabled if enabled is not None and loop is False else None
    stretch_time, stretch_pitch, mult_raw, mode = (field(96,'<I'),field(100,'<i'),field(104,'<i'),field(108,'<i'))
    mult = None
    if mult_raw is not None:
        if -20000 <= mult_raw <= 20000:
            mult = 2 ** (mult_raw/10000)
        else:
            warnings.append('Stretch multiplier outside documented 25%-400% range.')
    stretch_active = None if None in (stretch_time,stretch_pitch,mult_raw,mode) else bool(stretch_time or stretch_pitch or mult_raw or mode)
    return dict(profile='sampler-known-fields-v1', rootKey=root, rootFromEvent=135 in collected,
                oneShot=one_shot, volumeEnvelopeEnabled=enabled, envelopes=envs,
                pitchCents=pitch, fineTuneRaw=scalar(142,'<i'), cutGroup=cut_group,
                reverse=bool(fx_flags & 2) if fx_flags is not None else None,
                swapStereo=bool(fx_flags & 256) if fx_flags is not None else None,
                normalize=boolean_at(80), invertPolarity=boolean_at(81), removeDC=boolean_at(9),
                useLoopPoints=loop, samplerFlagsRaw=flags, fxFlagsRaw=fx_flags,
                declickMode=field(83,'<B'),
                stretching=dict(timeRaw=stretch_time,pitchCents=stretch_pitch,multiplierRaw=mult_raw,
                                multiplier=mult,mode=mode,active=stretch_active),
                opaqueParametersTailBytes=max(0,len(params)-112), warnings=warnings)


def note_length_info(length, ppq=96):
    """Keep step-note sentinel separate from a note-off gate.

    The 1/16 duration is only a UI/planner width. Sampler oneShot, not this width,
    determines natural playback duration of a step note with no volume envelope.
    """
    if not isinstance(length, int) or not 0 <= length <= 0xffffffff:
        raise ValueError('Invalid uint32 note length.')
    if not isinstance(ppq, int) or not 1 <= ppq <= 9600:
        raise ValueError('Invalid PPQ.')
    sentinel = length in (0, 0xffffffff)
    return dict(rawLength=length, step=sentinel, gateTicks=None if sentinel else length,
                displayTicks=max(1, ppq//4) if sentinel else length)
