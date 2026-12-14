"""Normalize FL factory RIFF-wrapped Vorbis into its original Ogg stream.

No lossy re-encoding: data-chunk bytes are copied unchanged. Original file intact.
"""
import struct


def vorbis_audio_stream(data):
    """Keep original Vorbis pages, omitting multiplexed non-audio side data.

    Factory Choir WAVs interleave a separate loop-data logical stream. Browser
    codecs reject that stream. No page is rewritten, so audio/CRC stay intact.
    Unknown/truncated containers and multiple Vorbis streams remain unchanged.
    """
    at=0;pages=[];vorbis=set();serials=set()
    while at<len(data):
        if len(pages)>=100000 or at+27>len(data) or data[at:at+5]!=b'OggS\0':return data
        count=data[at+26];body=at+27+count
        if body>len(data):return data
        end=body+sum(data[at+27:body])
        if end>len(data):return data
        serial=struct.unpack_from('<I',data,at+14)[0];serials.add(serial)
        if data[at+5]&2 and data[body:body+7]==b'\x01vorbis':vorbis.add(serial)
        pages.append((serial,at,end));at=end
    if len(vorbis)!=1 or len(serials)<2:return data
    chosen=next(iter(vorbis))
    return b''.join(data[a:b] for serial,a,b in pages if serial==chosen)


def browser_audio(data: bytes):
    if len(data)<12 or data[:4]!=b'RIFF' or data[8:12]!=b'WAVE':
        return (vorbis_audio_stream(data),'audio/ogg') if data.startswith(b'OggS') else (data,None)
    end=struct.unpack_from('<I',data,4)[0]+8
    if end>len(data):raise ValueError('Обрезанный WAV: RIFF выходит за конец файла.')
    at=12;tag=None;payload=None
    while at+8<=end:
        kind=data[at:at+4];size=struct.unpack_from('<I',data,at+4)[0]
        start=at+8;stop=start+size
        if stop>end:raise ValueError('Обрезанный WAV chunk.')
        if kind==b'fmt ' and size>=2:tag=struct.unpack_from('<H',data,start)[0]
        if kind==b'data':payload=data[start:stop]
        at=stop+(size&1)
    if tag in (0x674f,0x6750,0x6751,0x676f,0x6770,0x6771) and payload and payload.startswith(b'OggS'):
        return vorbis_audio_stream(payload),'audio/ogg'
    return data,'audio/wav'
