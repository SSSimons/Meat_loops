"""Bounded audio-only ZIP unpacking. Imported originals are never modified."""
from pathlib import Path, PurePosixPath
import io, stat, uuid, zipfile, shutil

AUDIO_EXTS={'.wav','.ogg','.mp3','.flac','.aif','.aiff','.m4a','.wv'}
MAX_FILE=64*1024*1024
MAX_PACK=256*1024*1024


def extract_zip(data, destination):
    if len(data)>MAX_FILE:raise ValueError('ZIP больше 64 МБ.')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries=archive.infolist()
        if len(entries)>2000:raise ValueError('В ZIP больше 2000 элементов.')
        selected=[];total=0;seen=set()
        for info in entries:
            normalized=info.filename.replace('\\','/')
            path=PurePosixPath(normalized)
            if path.is_absolute() or ':' in normalized or '..' in path.parts or '\x00' in normalized:
                raise ValueError('ZIP содержит небезопасный путь.')
            if stat.S_ISLNK(info.external_attr>>16):raise ValueError('Ссылки в ZIP не поддержаны.')
            if info.is_dir() or path.suffix.lower() not in AUDIO_EXTS:continue
            if info.flag_bits&1:raise ValueError('Запароленный ZIP не поддержан.')
            if info.file_size>MAX_FILE:raise ValueError('Аудиофайл в ZIP больше 64 МБ.')
            total+=info.file_size
            if total>MAX_PACK:raise ValueError('Распакованное аудио больше 256 МБ.')
            if normalized.casefold() in seen:raise ValueError('ZIP содержит повторяющиеся пути.')
            seen.add(normalized.casefold());selected.append((info,path))
        if not selected:raise ValueError('В ZIP нет поддерживаемых аудиофайлов.')
        target=Path(destination).resolve()/uuid.uuid4().hex
        target.mkdir(parents=True)
        try:
            for info,path in selected:
                output=target.joinpath(*path.parts).resolve()
                if not output.is_relative_to(target):raise ValueError('Небезопасный путь ZIP.')
                output.parent.mkdir(parents=True,exist_ok=True)
                output.write_bytes(archive.read(info))
        except Exception:
            # Only remove the directory created by this call, inside destination.
            if target.is_relative_to(Path(destination).resolve()):shutil.rmtree(target)
            raise
    return target
