"""Bounded in-memory import of zipped loop packages, isolated from library lookups."""
import base64
import io
import unicodedata
import zipfile
import zlib
from pathlib import PurePosixPath

from fl_import import parse_project

MAX_FILE = 64 * 1024**2
MAX_AUDIO = 40 * 1024**2
MIME = {'.wav': 'wav', '.mp3': 'mpeg', '.ogg': 'ogg', '.flac': 'flac',
        '.aif': 'aiff', '.aiff': 'aiff', '.m4a': 'mp4', '.opus': 'ogg'}


def key(name):
    return unicodedata.normalize('NFC', name.replace(chr(92), '/')).casefold()


def import_package(data):
    if len(data) > MAX_FILE:
        raise ValueError('ZIP > 64 MiB')
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return _read(archive)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, zlib.error, NotImplementedError) as exc:
        raise ValueError('FLP · ZIP · CRC / compression') from exc


def _read(archive):
    if len(archive.filelist) > 8192:
        raise ValueError('ZIP > 8192')
    projects, media, leaves = [], {}, {}
    for entry in archive.filelist:
        if entry.is_dir():
            continue
        name = key(entry.orig_filename)
        ext = PurePosixPath(name).suffix
        if ext not in ('.flp','.als','.flm') and ext not in MIME:
            continue
        if (len(name) > 1024 or any(ord(c) < 32 or c == ':' for c in name)
                or any(part in ('', '.', '..') for part in name.split('/'))
                or entry.flag_bits & 1 or entry.compress_type not in (0, 8)):
            raise ValueError('FLP · ZIP · path / compression')
        if ext in ('.flp','.als','.flm'):
            projects.append((name, entry))
        else:
            if name in media:
                raise ValueError('ZIP · duplicate sample')
            media[name] = entry
            leaves.setdefault(name.split('/')[-1], []).append(name)
    if len(projects) != 1:
        raise ValueError('ZIP · 1 FLP / ALS / FLM')
    path, entry = projects[0]
    if entry.file_size > MAX_FILE:
        raise ValueError('FLP > 64 MiB')
    # No extraction, host paths or implicit fallback to another user's assets.
    filename=entry.filename.replace(chr(92), '/').split('/')[-1]
    if path.endswith('.flm'):
        from flm_import import import_flm
        project=import_flm(archive.read(entry),filename)
    elif path.endswith('.als'):
        from als_import import import_als
        project=import_als(archive.read(entry),filename)
    else:
        project=parse_project(archive.read(entry),filename)
    folder = path[:-len(path.split('/')[-1])]
    missing, cache = [], {}
    remaining, resolved = MAX_AUDIO, 0
    for channel in project['channels']:
        for source in channel.get('sampleMap', {}).get('zones') or [channel]:
            ref = source.get('samplePath')
            if not ref:
                continue
            relative = key(ref).removeprefix('./')
            leaf = relative.split('/')[-1]
            matches = leaves.get(leaf, [])
            match = next((p for p in (folder + relative, relative) if p in media), None)
            if not match and len(matches) == 1:
                match = matches[0]
            filename = ref.replace(chr(92), '/').split('/')[-1]
            source['samplePath'] = filename
            source['sample'] = dict(name=filename, path='', resolved=bool(match))
            if not match:
                source['sample']['manualOnly'] = True
                missing.append(channel['name'])
                continue
            info = media[match]
            remaining -= info.file_size  # Count repeated references as in project-schema.js.
            if remaining < 0 or not info.file_size:
                raise ValueError('ZIP · 0 < audio ≤ 40 MiB')
            if match not in cache:
                payload = archive.read(info)
                mime = MIME[PurePosixPath(match).suffix]
                cache[match] = 'data:audio/' + mime + ';base64,' + base64.b64encode(payload).decode('ascii')
            source['sampleData'] = cache[match]
            resolved += 1
    report = project['report']
    report['samples'] = dict(resolved=resolved, missing=len(missing), missingNames=missing)
    if missing:
        report['warnings'].append('ZIP · missing / ambiguous · ' + ', '.join(missing[:15]))
    return project
