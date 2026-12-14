"""Isolated WavPack -> float32 WAV using the bundled open-source codec.

No FL files, engine or plugins are loaded. Public WavPack C API, read-only input.
"""
from pathlib import Path
import argparse,array,ctypes,ctypes.util,hashlib,json,math,struct,sys

CODEC=Path(__file__).resolve().parent/'vendor'/'wavpack'/'wavpackdll.dll'


def decode(source: Path, output: Path):
    codec=str(CODEC) if sys.platform=='win32' else ctypes.util.find_library('wavpack')
    if not codec:raise ValueError('Установите системную библиотеку libwavpack1.')
    lib=ctypes.CDLL(codec)
    pointer=ctypes.c_void_p
    lib.WavpackOpenFileInput.argtypes=[ctypes.c_char_p,ctypes.c_char_p,ctypes.c_int,ctypes.c_int]
    lib.WavpackOpenFileInput.restype=pointer
    for name in ('WavpackGetNumChannels','WavpackGetBitsPerSample','WavpackGetMode','WavpackGetNumErrors'):
        fn=getattr(lib,name);fn.argtypes=[pointer];fn.restype=ctypes.c_int
    for name in ('WavpackGetNumSamples','WavpackGetSampleRate'):
        fn=getattr(lib,name);fn.argtypes=[pointer];fn.restype=ctypes.c_uint32
    lib.WavpackUnpackSamples.argtypes=[pointer,ctypes.POINTER(ctypes.c_int32),ctypes.c_uint32]
    lib.WavpackUnpackSamples.restype=ctypes.c_uint32
    lib.WavpackCloseFile.argtypes=[pointer];lib.WavpackCloseFile.restype=pointer
    error=ctypes.create_string_buffer(128)
    ctx=lib.WavpackOpenFileInput(str(source.resolve()).encode('utf-8'),error,0x80|0x10,0)
    if not ctx:raise ValueError(error.value.decode('utf-8','replace'))
    try:
        channels=lib.WavpackGetNumChannels(ctx);rate=lib.WavpackGetSampleRate(ctx)
        frames=lib.WavpackGetNumSamples(ctx);bits=lib.WavpackGetBitsPerSample(ctx);mode=lib.WavpackGetMode(ctx)
        if not 1<=channels<=2 or not 8000<=rate<=192000 or not 0<frames<=rate*180 or frames*channels*4>128*1024*1024 or not 1<=bits<=32:
            raise ValueError('WavPack: поддержаны mono/stereo до 180 с и 128 МБ PCM.')
        out=array.array('f');chunk=(ctypes.c_int32*(4096*channels))();read=0
        while read<frames:
            count=lib.WavpackUnpackSamples(ctx,chunk,min(4096,frames-read))
            if not count:break
            if mode&8:
                floats=ctypes.cast(chunk,ctypes.POINTER(ctypes.c_float))
                out.extend(float(floats[i]) if math.isfinite(floats[i]) else 0 for i in range(count*channels))
            else:
                scale=float(1<<(bits-1));out.extend(chunk[i]/scale for i in range(count*channels))
            read+=count
        if read!=frames or lib.WavpackGetNumErrors(ctx):raise ValueError('WavPack: неполные или повреждённые данные.')
        pcm=out.tobytes();fmt=struct.pack('<HHIIHH',3,channels,rate,rate*channels*4,channels*4,32)
        payload=b'fmt '+struct.pack('<I',len(fmt))+fmt+b'data'+struct.pack('<I',len(pcm))+pcm
        output.parent.mkdir(parents=True,exist_ok=True)
        output.write_bytes(b'RIFF'+struct.pack('<I',len(payload)+4)+b'WAVE'+payload)
        return dict(frames=frames,channels=channels,sampleRate=rate,sourceBits=bits,float32=True,
                    duration=frames/rate,codec_sha256=hashlib.sha256(CODEC.read_bytes()).hexdigest() if sys.platform=='win32' else None)
    finally:lib.WavpackCloseFile(ctx)


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--input',required=True,type=Path);p.add_argument('--output',required=True,type=Path);args=p.parse_args()
    print(json.dumps(decode(args.input,args.output)))
