"""Local-only Meat Loops prototype server, Python standard library only."""
from __future__ import annotations
from functools import lru_cache
import ui_language
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PureWindowsPath
from urllib.parse import urlparse, parse_qs, unquote
import argparse
import array
import hashlib
import io
import json
import math
import mimetypes
import os
import random
import struct
import threading
import wave
import subprocess
import sys
import uuid
import zipfile
import shutil
import socket
from contextvars import ContextVar
from types import SimpleNamespace
from sample_packs import extract_zip

from fl_import import (parse_project, parse_effect_preset, parse_instrument_preset, parse_mixer_fst,
                       channel, MAX_BYTES, MAX_FST_BYTES, PALETTE)
from audio_formats import browser_audio

ROOT=Path(__file__).resolve().parent
APP_VERSION=json.loads((ROOT/'web/app-version.json').read_text(encoding='utf8'))['version']
FST_IMPORT_PATHS=frozenset(('/api/effects/import-fst','/api/instruments/import-fst','/api/mixer/import-fst'))
PROJECT_EXTS={'.flp','.flm','.als'}
PROJECT_PATH='/api/import-path'
PACK_PATH='/api/library/import-path'
LIBRARY_ROOT=ROOT/'library'
AUDIO_EXTS={'.wav','.ogg','.mp3','.flac','.aif','.aiff','.m4a','.wv'}
assets={}
catalog=[]
catalog_ready=False
asset_lock=threading.Lock()
library_lock=threading.RLock()
pack_roots={}
upload_groups={}
active_workspace=ContextVar('vital_workspace',default=None)


def state():
    """Request-local storage in web mode; original module state for local mode."""
    return active_workspace.get() or sys.modules[__name__]


def workspace(root):
    root=Path(root).resolve()
    return SimpleNamespace(ROOT=root,LIBRARY_ROOT=root/'library',assets={},catalog=[],
        catalog_ready=False,asset_lock=threading.Lock(),library_lock=threading.RLock(),
        pack_roots={},upload_groups={},public=True)


def json_object(body):
    value=json.loads(body)
    if not isinstance(value,dict):raise ValueError('Ожидается JSON-объект.')
    for key in ('id','path'):
        if key in value and not isinstance(value[key],str):raise ValueError('Некорректное поле '+key)
    return value


def local_imports(paths):
    """Only the operator can grant access, once per exact file or pack."""
    grants={PROJECT_PATH:{},PACK_PATH:{}}
    for source in paths:
        target=source.expanduser().resolve(strict=True)
        if target.is_dir():
            route=PACK_PATH
        elif target.is_file() and target.suffix.lower() in PROJECT_EXTS|{'.fsc'}:
            route=PROJECT_PATH
        elif target.is_file() and target.suffix.lower() in AUDIO_EXTS|{'.zip'}:
            route=PACK_PATH
        else:
            raise ValueError(f'Unsupported import: {source}')
        grants[route][str(target)]=(target,target.stat())
    return grants


def asset_token(path):
    shared=getattr(state(),'preinstalled',None)
    identity='preinstalled/'+path.relative_to(shared).as_posix() if shared and path.is_relative_to(shared) else str(path)
    return hashlib.sha256(identity.encode()).hexdigest()[:24]
# All library roots are user content; no installed DAW is scanned or required.


def index_pack(path,label=None,persist=True):
    path=path.resolve()
    if not path.exists():raise ValueError('Папка или файл не найдены.')
    token=asset_token(path)
    files=[path] if path.is_file() else path.rglob('*')
    rows=[]
    for p in files:
        if p.is_file() and p.suffix.lower() in AUDIO_EXTS|PROJECT_EXTS|{'.fsc'} and p.resolve().is_relative_to(path if path.is_dir() else path.parent):
            if len(rows)>=10000:raise ValueError('Пак ограничен 10 000 звуками.')
            identity=asset_token(p.resolve())
            rows.append(dict(id=identity,name=p.stem,filename=p.name,path=str(p.resolve()),relative=str(p.relative_to(path)) if path.is_dir() else p.name,
                             kind='score' if p.suffix.lower()=='.fsc' else 'project' if p.suffix.lower() in PROJECT_EXTS else 'sample',pack=token,packName=label or path.stem))
    if not rows:raise ValueError('Нет WAV, OGG, FLAC, MP3, AIFF, M4A или WavPack.')
    if persist and not path.is_relative_to(state().ROOT):
        if sum(Path(r['path']).stat().st_size for r in rows)>256*1024*1024:raise ValueError('Импортируемый пак больше 256 МБ. Разделите его на части.')
        destination=state().ROOT/'runtime'/'library'/'packs'/uuid.uuid4().hex;destination.mkdir(parents=True)
        for row in rows:
            output=destination/row['relative'];output.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(row['path'],output)
        return index_pack(destination,label or path.stem,True)
    with state().library_lock:
        existing={c['id']:c for c in state().catalog if c.get('pack')!=token}
        for row in rows:existing[row['id']]=row
        state().catalog[:]=list(existing.values());state().pack_roots[token]={'path':str(path),'name':label or path.stem,'id':token}
        if persist:
            manifest=state().ROOT/'runtime'/'sample-roots.json';manifest.parent.mkdir(parents=True,exist_ok=True)
            portable=[{**v,'path':str(Path(v['path']).relative_to(state().ROOT))} for v in state().pack_roots.values() if Path(v['path']).is_relative_to(state().ROOT)]
            temporary=manifest.with_name('roots-'+uuid.uuid4().hex+'.tmp')
            temporary.write_text(json.dumps(portable,ensure_ascii=False,indent=2),encoding='utf-8')
            temporary.replace(manifest)
    return dict(pack=dict(id=token,name=label or path.stem,count=len(rows)),items=[{k:v for k,v in r.items() if k!='path'} for r in rows])


def asset_for(path: Path, label=None):
    path=path.resolve()
    original_name=label or path.name
    shared=getattr(state(),'preinstalled',None)
    if not path.is_relative_to(state().ROOT) and not (shared and path.is_relative_to(shared)):
        if path.stat().st_size>MAX_BYTES:raise ValueError('Сэмпл больше 64 МБ.')
        data=path.read_bytes();digest=hashlib.sha256(data).hexdigest()
        target=state().ROOT/'runtime'/'library'/'assets'/(digest+path.suffix.lower());target.parent.mkdir(parents=True,exist_ok=True)
        if not target.exists():target.write_bytes(data)
        path=target
        # Content-addressed filenames must retain the original sample name.
        # Otherwise a later browser FLP upload cannot find copied project media.
        register_owned_sample(path, original_name, persist=True)
    token=asset_token(path)
    with state().asset_lock: state().assets[token]=path
    return dict(url='/api/asset/'+token,name=original_name,path='' if getattr(state(),'public',False) else str(path),resolved=True)


def register_owned_sample(path, name=None, persist=False):
    store=(state().ROOT/'runtime'/'library'/'assets').resolve()
    path=path.resolve()
    if path.parent!=store or path.suffix.lower() not in AUDIO_EXTS:return
    metadata=path.with_name(path.name+'.names.json')
    with state().library_lock:
        names=[]
        if metadata.is_file() and metadata.stat().st_size<=65536:
            try:
                value=json.loads(metadata.read_text(encoding='utf-8'))
                if isinstance(value,list):names=[n for n in value[:100] if isinstance(n,str) and 0<len(n)<=260 and PureWindowsPath(n).name==n]
            except (OSError,ValueError):pass
        if name and PureWindowsPath(name).name==name and name not in names and len(names)<100:names.append(name)
        if not names:return
        if persist:
            temporary=metadata.with_name(uuid.uuid4().hex+'.tmp')
            temporary.write_text(json.dumps(names,ensure_ascii=False),encoding='utf-8');temporary.replace(metadata)
        token=asset_token(path)
        row=dict(id=token,name=Path(names[0]).stem,filename=names[0],aliases=names,path=str(path),relative=names[0],kind='sample',pack='owned-project-media',packName='Сэмплы проектов')
        state().catalog[:]=[r for r in state().catalog if r['id']!=token]+[row]
        state().pack_roots['owned-project-media']={'id':'owned-project-media','path':str(store),'name':'Сэмплы проектов'}


def index_library():
    state().LIBRARY_ROOT.mkdir(parents=True,exist_ok=True)
    core=state().LIBRARY_ROOT/'VITAL Core';core.mkdir(exist_ok=True)
    for kind in ('kick','snare','hat'):
        output=core/(kind+'.wav')
        if not output.exists():output.write_bytes(demo_wave(kind))
    tone=ROOT/'tests'/'fixtures'/'own-tone.wv'
    if tone.is_file() and not (core/'Tone 440.wv').exists():shutil.copy2(tone,core/'Tone 440.wv')
    index_pack(core,'VITAL Core',False)
    shared=getattr(state(),'preinstalled',None)
    if shared is None:
        local_shared=(state().LIBRARY_ROOT/'Preinstalled').resolve()
        if (local_shared/'packs.json').is_file():
            state().preinstalled=local_shared
            shared=local_shared
    if shared and (shared/'packs.json').is_file():
        for entry in json.loads((shared/'packs.json').read_text(encoding='utf-8')):
            path=(shared/entry['path']).resolve()
            if not path.is_relative_to(shared):raise ValueError('Недопустимый путь предустановленной библиотеки.')
            index_pack(path,entry['name'],False)
    manifest=state().ROOT/'runtime'/'sample-roots.json'
    if manifest.is_file():
        try:
            for entry in json.loads(manifest.read_text(encoding='utf-8')):
                path=Path(entry['path'])
                if not path.is_absolute():path=state().ROOT/path
                # Old versions indexed another DAW's installation. Do not resume
                # those implicit dependencies in the standalone application.
                if not path.resolve().is_relative_to(state().ROOT):continue
                try:index_pack(path,entry['name'],False)
                except (OSError,ValueError):pass
        except (OSError,ValueError,KeyError):pass
    store=state().ROOT/'runtime'/'library'/'assets'
    for p in store.glob('*'):
        if p.is_file() and p.suffix.lower() in AUDIO_EXTS:register_owned_sample(p)
    # Retain stable asset URLs for projects already open during a server restart.
    with state().asset_lock:
        for row in state().catalog:
            if row['kind']=='sample':state().assets[row['id']]=Path(row['path'])
        store=state().ROOT/'runtime'/'library'/'assets'
        for p in store.glob('*'):
            if p.is_file() and p.suffix.lower() in AUDIO_EXTS and p.resolve().is_relative_to(state().ROOT):
                state().assets[hashlib.sha256(str(p.resolve()).encode()).hexdigest()[:24]]=p.resolve()
    state().catalog_ready=True


def resolve_sample(value, source_dir: Path | None):
    if not value: return None
    normalized=value.replace('\\','/')
    candidate=Path(normalized)
    roots=([source_dir] if source_dir else [])+[state().LIBRARY_ROOT,state().ROOT/'runtime'/'library']
    shared=getattr(state(),'preinstalled',None)
    if shared:roots.append(shared)
    candidates=([candidate] if source_dir else []) if candidate.is_absolute() else [r/candidate for r in roots]
    # Uploaded projects may only resolve inside the visitor's own library.
    if (not source_dir or getattr(state(),'public',False)) and (
        candidate.is_absolute() or PureWindowsPath(value).drive or normalized.startswith('//') or '..' in candidate.parts
    ):candidates=[]
    for p in candidates:
        p=p.resolve()
        # Absolute media references belong to the explicitly opened project.
        # Copy supported audio into Meat Loops; relative paths still cannot escape
        # the selected project/library roots via '..'.
        if p.suffix.lower() in AUDIO_EXTS and (source_dir and not getattr(state(),'public',False) and candidate.is_absolute() or any(p.is_relative_to(r.resolve()) for r in roots)) and p.is_file():
            return asset_for(p)
    base=PureWindowsPath(value).name.casefold()
    matches=[c for c in state().catalog if c['kind']=='sample' and any(n.casefold()==base for n in c.get('aliases',[c['filename']]))]
    # Prefer the longest matching library-relative path, case-insensitively.
    # This disambiguates e.g. Guitar/1.wav and Piano/1.wav on Linux too, without
    # expanding external macros, scanning installations or reading client paths.
    parts=[p.casefold() for p in PureWindowsPath(value).parts if p not in ('/', '\\', '.')]
    if len(matches)>1 and '..' not in parts:
        def suffix_score(row):
            relative=[p.casefold() for p in PureWindowsPath(row.get('relative',row['filename'])).parts]
            score=0
            for left,right in zip(reversed(parts),reversed(relative)):
                if left!=right:break
                score+=1
            return score
        scores=[suffix_score(row) for row in matches];best=max(scores)
        if best>=2:matches=[row for row,score in zip(matches,scores) if score==best]
    # Re-importing a project may leave the same media in both a pack and the
    # content store. Accept identical bytes, but never guess between sounds.
    if 1<len(matches)<=32:
        try:
            paths=[Path(c['path']) for c in matches];stats=[p.stat() for p in paths]
            if all(s.st_size<=MAX_BYTES for s in stats) and sum(s.st_size for s in stats)<=128*1024*1024:
                digests={sample_digest(str(p),s.st_size,s.st_mtime_ns) for p,s in zip(paths,stats)}
                if len(digests)==1:matches=matches[:1]
        except OSError:pass
    if len(matches)==1: return asset_for(Path(matches[0]['path']))
    return dict(url=None,name=PureWindowsPath(value).name,path=value,resolved=False)


@lru_cache(maxsize=256)
def sample_digest(path, size, modified):
    with open(path,'rb') as stream:
        return hashlib.file_digest(stream,'sha256').digest()


def enrich(project, source_dir=None):
    missing=[]
    resolved=[]
    references=[]
    for owner in project['channels']:
        if owner.get('sampleMap',{}).get('zones'):
            references.extend((zone,owner.get('name','Channel')+' · '+zone.get('name','zone')) for zone in owner['sampleMap']['zones'])
        else:references.append((owner,owner.get('name','Channel')))
    for c,name in references:
        if c.get('samplePath'):
            c['sample']=resolve_sample(c['samplePath'],source_dir)
            if not c['sample']['resolved']:missing.append(name)
            else:resolved.append(name)
            if getattr(state(),'public',False):
                c['samplePath']=PureWindowsPath(c['samplePath']).name
                c['sample']['path']=''
    project['report']['samples']={'resolved':len(resolved),'missing':len(missing),'missingNames':missing}
    if missing:
        project['report']['warnings'].append('Не найдены сэмплы: '+', '.join(missing[:15])+'. Назначьте файл кнопкой сэмпла у канала; до этого канал молчит.')
    return project


def library_impulse_resolver():
    # Bound expansion even for repeated short references. Never expand a project
    # path on the host. A shared IR directory must be selected by the operator.
    remaining=16*1024*1024
    local=state()
    root=local.ROOT.resolve()
    shared=getattr(local,'preinstalled',None)
    if shared:shared=Path(shared).resolve()
    folders=[root/'runtime'/'impulses']
    if shared:folders.append(shared/'impulses')
    by_name=None
    cache={}

    def lookup(key):
        nonlocal by_name
        digest=hashlib.sha256(key.encode('utf-8')).hexdigest()
        for folder in folders:
            path=folder/(digest+'.wav')
            if path.is_file() and path.resolve()==path:return path

        # Catalog paths belong to the current workspace or its shared pack.
        if by_name is None:
            by_name={}
            for row in local.catalog:
                if row['kind']=='sample':
                    by_name.setdefault(row['filename'].casefold(),set()).add(row['path'])
        matches=by_name.get(key.rsplit('/',1)[-1],())
        if len(matches)!=1:return None
        path=Path(next(iter(matches))).resolve()
        if path.suffix.lower() not in ('.wav','.wv'):return None
        if path.is_relative_to(root) or shared and path.is_relative_to(shared):return path
        return None

    def resolve(key):
        nonlocal remaining
        if remaining<44:return None
        key=key.casefold()
        limit=min(remaining,4*1024*1024)
        if key not in cache:
            if len(cache)>=128:return None
            cache[key]=None
            try:
                path=lookup(key)
                if not path or path.stat().st_size>limit:return None
                if path.suffix.lower()=='.wv':
                    with path.open('rb') as stream:header=stream.read(32)
                    if len(header)!=32 or header[:4]!=b'wvpk':return None
                    frames=int.from_bytes(header[12:16],'little')
                    channels=1 if header[24]&4 else 2
                    if not frames or 44+frames*channels*4>limit:return None
                    wave=asset_audio(path)[0]
                else:
                    with path.open('rb') as stream:wave=stream.read(limit+1)
                if len(wave)<=limit:cache[key]=wave
            except (OSError,ValueError,RuntimeError,subprocess.TimeoutExpired):
                return None
        wave=cache[key]
        if not wave or len(wave)>limit:return None
        remaining-=len(wave)
        return wave
    return resolve


def import_source(data, name, path=None):
    if name.lower().endswith('.flm'):
        from flm_import import import_flm
        return import_flm(data,name)
    if name.lower().endswith('.als'):
        from als_import import import_als
        return import_als(data,name)
    if name.lower().endswith('.zip'):
        from flp_package import import_package
        return import_package(data)
    project=enrich(parse_project(data,name,impulse_resolver=library_impulse_resolver()),path.parent if path else None)
    return project


def recover_samples(request):
    """Find names only in this workspace/shared library, never external paths."""
    rows=request.get('samples')
    if not isinstance(rows,list) or len(rows)>1024:raise ValueError('Некорректный список сэмплов.')
    result=[]
    for row in rows:
        if not isinstance(row,dict) or type(row.get('id')) is not int or not 0<=row['id']<=65535:
            raise ValueError('Некорректный канал сэмпла.')
        reference=row.get('reference')
        if not isinstance(reference,str) or not 0<len(reference)<=2048 or '\0' in reference:
            raise ValueError('Некорректное имя сэмпла.')
        name=PureWindowsPath(reference.replace('/','\\')).name
        sample=resolve_sample(name,None)
        if sample and sample.get('resolved'):
            sample['path']=''
            result.append(dict(id=row['id'],sample=sample))
    return dict(samples=result)


decode_lock=threading.Lock()
def asset_audio(path):
    if path.suffix.lower()!='.wv':return browser_audio(path.read_bytes())
    stat=path.stat();key=hashlib.sha256((str(path)+str(stat.st_mtime_ns)+str(stat.st_size)).encode()).hexdigest()
    cache_root=state().ROOT/'runtime'/'decoded'
    shared=getattr(state(),'preinstalled',None)
    if shared and path.resolve().is_relative_to(shared):cache_root=getattr(state(),'shared_decode_root',cache_root)
    dest=cache_root/(key+'.wav')
    with decode_lock:
        if not dest.exists():
            dest.parent.mkdir(parents=True,exist_ok=True)
            result=subprocess.run([sys.executable,str(ROOT/'wavpack_decode.py'),'--input',str(path),'--output',str(dest)],
                                  capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW if sys.platform=='win32' else 0)
            if result.returncode:raise ValueError('WavPack: '+result.stderr.decode('utf-8','replace')[-500:])
    return dest.read_bytes(),'audio/wav'


@lru_cache(maxsize=3)
def demo_wave(kind):
    rng=random.Random(984)
    rate=44100
    seconds=0.6 if kind=='kick' else 0.23 if kind=='snare' else 0.09
    samples=array.array('h')
    for i in range(int(rate*seconds)):
        t=i/rate
        if kind=='kick': value=math.sin(2*math.pi*(48*t+1.8*(1-math.exp(-35*t))))*math.exp(-9*t)*0.9
        elif kind=='snare': value=(rng.uniform(-1,1)*0.7+math.sin(2*math.pi*170*t)*0.25)*math.exp(-19*t)
        else: value=rng.uniform(-1,1)*math.exp(-65*t)*0.4
        samples.append(round(max(-1,min(1,value))*32767))
    buffer=io.BytesIO()
    with wave.open(buffer,'wb') as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(rate);w.writeframes(samples.tobytes())
    return buffer.getvalue()


def demo_project():
    channels=[]
    for i,name in enumerate(['Deep kick','Dust snare','Closed hat','Soft keys']):
        c=channel(i);c['name']=name;c['volume']=[0.85,0.62,0.45,0.36][i]
        if i<3:
            c['kind']='sample';kind=['kick','snare','hat'][i]
            c['sample']=dict(url=f'/api/demo/{kind}.wav',name=f'{kind}.wav',resolved=True,path='')
        else:
            c['name']='Glass FM';c['instrument']={'preset':'glass-fm'};c['effects']={'reverb':.12,'delay':.08,'time':.27,'feedback':.25}
        channels.append(c)
    notes=[]
    def note(cid,start,key=60,length=24,velocity=100):
        notes.append(dict(id=f'd{len(notes)}',channel=cid,start=start,key=key,length=length,velocity=velocity,pan=0,finePitch=120,flags=0))
    for bar in range(2):
        for step in [0,6,8,14]:note(0,bar*384+step*24)
        for step in [4,12]:note(1,bar*384+step*24)
        for step in range(0,16,2):note(2,bar*384+step*24,velocity=72 if step%4 else 95)
    for index,key in enumerate([60,64,67,71,57,60,64,69]):note(3,index*96,key,72,84)
    pattern=dict(id=1,name='Night sketch',color=PALETTE[0],length=768,notes=notes)
    return dict(schema='vital-project-v1',name='Night sketch',bpm=112,ppq=96,channels=channels,patterns=[pattern],
                clips=[dict(id=f'dc{i}',kind='pattern',ref=1,start=i*768,length=768,track=0,offset=0) for i in range(2)],
                report=dict(format='DEMO',version='3',notes=len(notes),events=0,warnings=['Собственные WAV Meat Loops и четырёхоператорный FM. Файлы FL Studio не используются.'],unknownEventCounts={}))


class Handler(BaseHTTPRequestHandler):
    server_version='MeatLoops/'+APP_VERSION
    def import_grants(self):
        if getattr(state(),'public',False):return {}
        return getattr(self.server,'local_imports',{})

    def import_local(self,route):
        grants=self.import_grants().get(route)
        if not grants:
            return self.reply({'error':'Выберите файл, ZIP или папку в браузере.'},403)
        length=int(self.headers.get('Content-Length','0'))
        if not 0<length<=16384:return self.reply({'error':'Недопустимый размер запроса.'},413)
        body=self.rfile.read(length)
        if len(body)!=length:return self.reply({'error':'Неполный запрос.'},400)
        # A request only selects a startup grant. Never construct a filesystem
        # path from request data, even for the loopback server.
        grant=grants.get(json_object(body).get('path'))
        if not grant:return self.reply({'error':'Путь не разрешён при запуске.'},403)
        p,original=grant
        try:
            current=p.stat()
            unchanged=os.path.samestat(current,original) and p.resolve(strict=True)==p
        except (OSError,RuntimeError):
            unchanged=False
        if not unchanged:return self.reply({'error':'Источник изменился. Выберите файл заново.'},403)
        if route==PROJECT_PATH:
            if current.st_size>MAX_BYTES:raise ValueError('Файл больше 64 МБ.')
            return self.reply(import_source(p.read_bytes(),p.name,p))
        label=p.stem
        if p.is_file() and p.suffix.lower()=='.zip':
            if current.st_size>MAX_BYTES:raise ValueError('ZIP больше 64 МБ.')
            p=extract_zip(p.read_bytes(),state().ROOT/'runtime'/'packs')
        return self.reply(index_pack(p,label))

    def log_message(self, fmt,*args):
        print(fmt % args,flush=True)

    def reply(self,value,status=200,mime='application/json; charset=utf-8'):
        body=json.dumps(value,ensure_ascii=False).encode() if not isinstance(value,bytes) else value
        if mime.startswith('text/html'):
            body,language=ui_language.localized_html(body,self.headers)
        self.send_response(status)
        if mime.startswith('text/html'):
            self.send_header('Content-Language',language)
            self.send_header('Vary','Accept-Language, Cookie')
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        try:self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass

    def allowed(self):
        host=self.headers.get('Host','')
        return host in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}')

    def audio_file(self,p):
        size=p.stat().st_size;start=0;end=size-1;partial=False
        value=self.headers.get('Range','')
        if value:
            import re
            match=re.fullmatch(r'bytes=(\d+)-(\d*)',value)
            if not match:return self.reply({'error':'Invalid range'},416)
            start=int(match[1]);end=min(size-1,int(match[2])) if match[2] else size-1;partial=True
            if start>end or start>=size:return self.reply({'error':'Invalid range'},416)
        self.send_response(206 if partial else 200);self.send_header('Content-Type','audio/wav')
        self.send_header('Content-Length',str(end-start+1));self.send_header('Accept-Ranges','bytes')
        self.send_header('Cache-Control','private, no-store')
        if partial:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
        self.end_headers()
        try:
            with p.open('rb') as stream:
                stream.seek(start);remaining=end-start+1
                while remaining:
                    block=stream.read(min(262144,remaining))
                    if not block:break
                    self.wfile.write(block);remaining-=len(block)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass

    def do_GET(self):
        if not self.allowed():return self.reply({'error':'Invalid host'},403)
        parsed=urlparse(self.path);path=parsed.path;q=parse_qs(parsed.query)
        try:
            if path=='/api/health':
                grants=self.import_grants()
                return self.reply(dict(ok=True,name='Meat Loops',version=APP_VERSION,standalone=True,
                    libraryReady=state().catalog_ready,projectPath=bool(grants.get(PROJECT_PATH)),packPath=bool(grants.get(PACK_PATH))))
            if path.startswith('/api/fl-render/'):
                return self.reply({'error':'Meat Loops standalone не использует движок или рендер FL Studio.'},410)
            if path=='/api/demo':return self.reply(demo_project())
            if path.startswith('/api/demo/'):
                kind=path.rsplit('/',1)[1].removesuffix('.wav')
                if kind not in ('kick','snare','hat'):return self.reply({'error':'Not found'},404)
                return self.reply(demo_wave(kind),mime='audio/wav')
            if path=='/api/library':
                term=q.get('q',[''])[0].casefold();kind=q.get('kind',['sample'])[0]
                pack=q.get('pack',[''])[0]
                with state().library_lock:
                    rows=[{k:v for k,v in c.items() if k!='path'} for c in state().catalog if c['kind']==kind and term in c['relative'].casefold() and (not pack or c.get('pack')==pack)]
                    packs=[dict(id=k,name=v['name']) for k,v in state().pack_roots.items()]
                offset=max(0,int(q.get('offset',['0'])[0]));limit=max(1,min(1000,int(q.get('limit',['80'])[0])))
                return self.reply(dict(ready=state().catalog_ready,total=len(rows),offset=offset,items=rows[offset:offset+limit],packs=packs))
            if path.startswith('/api/asset/'):
                token=path.rsplit('/',1)[1]
                with state().asset_lock:p=state().assets.get(token)
                if p is None:return self.reply({'error':'Сэмпл не зарегистрирован в этой сессии.'},404)
                if p.stat().st_size>MAX_BYTES:return self.reply({'error':'Сэмпл больше 64 МБ.'},413)
                audio, mime=(p.read_bytes(),None) if q.get('container')==['original'] else asset_audio(p)
                return self.reply(audio,mime=mime or mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
            names={'/mixer-test.html':'mixer-test.html','/mixer-test.js':'mixer-test.js','/mixer-worklet.js':'mixer-worklet.js','/feedback-dsp.js':'feedback-dsp.js','/insert-eq.js':'insert-eq.js','/insert-eq-dsp.js':'insert-eq-dsp.js','/insert-eq-worklet.js':'insert-eq-worklet.js','/motion-worklet.js':'motion-worklet.js','/dynamics-dsp.js':'dynamics-dsp.js','/sidechain-test.html':'sidechain-test.html','/sidechain-test.js':'sidechain-test.js','/automation-test.html':'automation-test.html','/automation-test.js':'automation-test.js','/automation.js':'automation.js','/automation-editor.js':'automation-editor.js','/articulation.js':'articulation.js','/mixer-editor.js':'mixer-editor.js','/mixer-routing.js':'mixer-routing.js','/dsp-test.html':'dsp-test.html','/dsp-test.js':'dsp-test.js','/sampler.js':'sampler.js','/sampler-editor.js':'sampler-editor.js','/clipper-dsp.js':'clipper-dsp.js','/clipper-worklet.js':'clipper-worklet.js','/dsp-context.js':'dsp-context.js','/eq-plot.js':'eq-plot.js','/':'index.html','/app.js':'app.js','/windows.js':'windows.js','/audio.js':'audio.js','/synth.js':'synth.js','/mobile-model.js':'mobile-model.js','/instrument-model.js':'instrument-model.js','/project-test.html':'project-test.html','/project-test.js':'project-test.js','/master-effects.js':'master-effects.js','/mixer.js':'mixer.js','/effect-editor.js':'effect-editor.js','/soft-clipper-editor.js':'soft-clipper-editor.js','/standalone-test.html':'standalone-test.html','/standalone-test.js':'standalone-test.js','/audio-formats.js':'audio-formats.js','/project-schema.js':'project-schema.js','/history.js':'history.js','/bootstrap.js':'bootstrap.js','/music.js':'music.js','/style.css':'style.css','/audio-test.html':'audio-test.html','/audio-test.js':'audio-test.js','/favicon.ico':None}
            names.update({'/'+name:name for name in ('classic-fx-controls.js','clip-pitch.js','delay-bank-dsp.js','delay-bank-worklet.js','delay-bank-voice.js','delay2-dsp.js','delay2-voice.js','delay2-worklet.js','effector-dsp.js','motion-dsp.js','sytrus-mango.js')})
            names.update({'/'+name:name for name in ('delay3-color.js','wav-stream.js','offline-capture.js','export-tap-worklet.js','wav-export.js','wav-export-ui.js','effect-catalog.js','effect-picker.js','piano-keyboard.js','performance-take.js','performance-ui.js','live-input.js','touch-pan.js','editor-state.js','mobile-ui.js','mobile-layout.js','mobile.css','voice-recorder.js','voice-recorder-ui.js','recording-pcm.js','recorder-worklet.js','extra-effects.js','velocity-lane.js','flex-limiter-presets.js','flex-programs.js','flex-control-laws.js','flex-source-pitch.js','patcher-graph.js','patcher-control-graph.js','patcher-controllers.js','patcher-parameter-laws.js','patcher-primitives.js','patcher-modulation.js','flangus-dsp.js','flangus-voice.js','flangus-worklet.js','waveshaper-dsp.js','waveshaper-voice.js','waveshaper-worklet.js','stroll-effects-dsp.js','stroll-effects-voice.js','stroll-effects-worklet.js','convolver-voice.js','fl-automation-model.js','multiband-compressor-dsp.js','multiband-compressor-worklet.js','multiband-compressor-voice.js','transient-dsp.js','transient-worklet.js','transient-voice.js','fruity-filter-dsp.js','fruity-filter-worklet.js','fruity-filter-voice.js','fast-dist-dsp.js','fast-dist-voice.js','fast-dist-worklet.js','fast-lp-dsp.js','fast-lp-voice.js','fast-lp-worklet.js','peak-controller-dsp.js','peak-controller-voice.js','peak-controller-worklet.js','pitch-shifter-dsp.js','pitch-shifter-voice.js','pitch-shifter-worklet.js','pitcher-dsp.js','pitcher-voice.js','pitcher-worklet.js','love-philter-dsp.js','love-philter-voice.js','love-philter-worklet.js','distructor-dsp.js','distructor-voice.js','distructor-worklet.js','vintage-chorus-dsp.js','vintage-chorus-voice.js','vintage-chorus-worklet.js','stereo-shaper-dsp.js','stereo-shaper-voice.js','stereo-shaper-worklet.js','app-version.json','app-version.js','vintage-phaser-dsp.js','vintage-phaser-voice.js','vintage-phaser-worklet.js','hyperchorus-dsp.js','hyperchorus-voice.js','hyperchorus-worklet.js','spreader-dsp.js','spreader-voice.js','spreader-worklet.js','panomatic-dsp.js','panomatic-voice.js','panomatic-worklet.js','patcher-modulation-worklet.js','flex-limiter.js','flex-limiter-worklet.js','instrument-latency.js','flex-model.js','flex-flattened-profile.js','flex-voice.js','flex-master.js','flex-editor.js','legacy-instrument-adapters.js','transport-display.js','sample-recovery.js','sample-fetch.js','piano-colors.js','night-fx-model.js','night-fx-worklet.js','blood-dsp.js','reverb-dsp.js','maximus-dsp.js','maximus-quality.js','night-fx-test.html','night-fx-test.js','sytrus-dsp.js','sytrus-worklet.js','sytrus-voice.js','sytrus-editor.js','sytrus-test.html','sytrus-test.js')})
            names.update({'/'+name:name for name in ('wave-traveller-dsp.js','wave-traveller-voice.js','wave-traveller-worklet.js','harmor-model.js','equo-dsp.js','squeeze-dsp.js','flex-night-programs.js',
                                                     'emphasis-dsp.js','night-classic-voice.js','night-classic-worklet.js','kepler-model.js')})
            names.update({'/'+name:name for name in ('als-export.js','project-preview.js','project-transfer.js','project-exchange.js','dawproject.js','dawproject-zip.js','midi-file.js','dawproject-audio.js','flp-export.js')})
            names.update({'/'+name:name for name in ui_language.SCRIPTS})
            if path not in names:return self.reply({'error':'Not found'},404)
            if names[path] is None:return self.reply(b'',mime='image/x-icon')
            p=ROOT/'web'/names[path]
            return self.reply(p.read_bytes(),mime={'js':'text/javascript; charset=utf-8','css':'text/css; charset=utf-8','html':'text/html; charset=utf-8','json':'application/json; charset=utf-8'}[p.suffix[1:]])
        except (OSError,ValueError,subprocess.TimeoutExpired) as ex:return self.reply({'error':str(ex)},400)

    def do_POST(self):
        if not self.allowed():return self.reply({'error':'Invalid host'},403)
        origin=self.headers.get('Origin')
        if origin and origin not in (f'http://127.0.0.1:{self.server.server_port}',f'http://localhost:{self.server.server_port}'):
            return self.reply({'error':'Запрос разрешён только из локального приложения.'},403)
        try:
            path=urlparse(self.path).path
            if path in (PROJECT_PATH,PACK_PATH):return self.import_local(path)
            length=int(self.headers.get('Content-Length','0'))
            limit=MAX_FST_BYTES if path in FST_IMPORT_PATHS else MAX_BYTES
            if not 0<length<=limit:return self.reply({'error':f'Пустой файл или превышен лимит {limit // (1024*1024)} МБ.'},413)
            body=self.rfile.read(length)
            if path in FST_IMPORT_PATHS:
                if len(body)!=length:raise ValueError('Пресет получен не полностью.')
                if path=='/api/instruments/import-fst':return self.reply(parse_instrument_preset(body))
                bpm=float(self.headers.get('X-Vital-Bpm','120'))
                if not 10<=bpm<=999:raise ValueError('Некорректный темп проекта.')
                parser=parse_mixer_fst if path=='/api/mixer/import-fst' else parse_effect_preset
                return self.reply(parser(body,bpm))
            if path=='/api/samples/resolve':return self.reply(recover_samples(json_object(body)))
            if path=='/api/library/refresh':
                with state().library_lock:roots=list(state().pack_roots.values())
                for entry in roots:
                    try:
                        p=Path(entry['path']);shared=getattr(state(),'preinstalled',None)
                        index_pack(p,entry['name'],not (shared and p.is_relative_to(shared)))
                    except (OSError,ValueError):pass
                return self.reply(dict(ok=True,standalone=True))
            if path=='/api/library/pack':
                token=json_object(body).get('id')
                with state().library_lock:rows=[{k:v for k,v in c.items() if k!='path'} for c in state().catalog if c.get('pack')==token]
                if not rows:raise ValueError('Пак не найден.')
                return self.reply(dict(items=rows))
            if path=='/api/library/upload':
                original_name=unquote(self.headers.get('X-Filename','sound.wav'))
                relative=PureWindowsPath(original_name)
                if relative.is_absolute() or relative.drive or '..' in relative.parts or ':' in original_name:raise ValueError('Недопустимое имя файла.')
                name=relative.name
                suffix=Path(name).suffix.lower()
                group=None
                if suffix=='.zip':p=extract_zip(body,state().ROOT/'runtime'/'packs')
                elif suffix in AUDIO_EXTS:
                    group=self.headers.get('X-Upload-Group')
                    if group and group not in state().upload_groups:raise ValueError('Группа импорта не найдена.')
                    if not group:
                        group=uuid.uuid4().hex;folder=state().ROOT/'runtime'/'uploads'/group;folder.mkdir(parents=True)
                        state().upload_groups[group]=folder
                    folder=state().upload_groups[group];p=folder.joinpath(*relative.parts).resolve()
                    if not p.is_relative_to(folder.resolve()) or p.exists():raise ValueError('Повторный или недопустимый путь аудиофайла.')
                    if sum(f.stat().st_size for f in folder.rglob('*') if f.is_file())+len(body)>256*1024*1024:raise ValueError('Пак больше 256 МБ.')
                    p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(body);p=folder
                else:raise ValueError('Выберите аудиофайл или ZIP с аудио.')
                label=unquote(self.headers.get('X-Pack-Name',Path(name).stem))[:150]
                result=index_pack(p,label);result['uploadGroup']=group
                return self.reply(result)
            if path=='/api/fl-render':return self.reply({'error':'FL Studio bridge отключён. Звук рассчитывает Meat Loops.'},410)
            if path=='/api/import':
                name=unquote(self.headers.get('X-Filename','Imported.flp'))
                return self.reply(import_source(body,name))
            if path=='/api/library/open':
                request=json_object(body);item=next((c for c in state().catalog if c['id']==request.get('id')),None)
                if not item:return self.reply({'error':'Элемент библиотеки не найден.'},404)
                p=Path(item['path'])
                if item['kind']=='sample':return self.reply(asset_for(p))
                if p.stat().st_size>MAX_BYTES:raise ValueError('Файл больше 64 МБ.')
                return self.reply(import_source(p.read_bytes(),p.name,p))
            return self.reply({'error':'Not found'},404)
        except (OSError,ValueError,struct.error,zipfile.BadZipFile,RuntimeError,subprocess.TimeoutExpired) as ex:return self.reply({'error':str(ex)},400)


class LocalHTTPServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can leave two independent servers answering one port.
    allow_reuse_address=False

    def server_bind(self):
        if hasattr(socket,'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()


def main():
    parser=argparse.ArgumentParser(description='Meat Loops local DAW prototype')
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--allow-import',action='append',type=Path,default=[],metavar='PATH',
                        help='Allow one exact local project, audio file, ZIP or pack directory (repeatable).')
    args=parser.parse_args()
    try:grants=local_imports(args.allow_import)
    except (OSError,ValueError,RuntimeError) as ex:parser.error(str(ex))
    http=LocalHTTPServer(('127.0.0.1',args.port),Handler)
    http.local_imports=grants
    threading.Thread(target=index_library,daemon=True).start()
    print(f'Meat Loops running at http://127.0.0.1:{http.server_port}',flush=True)
    try:http.serve_forever()
    except KeyboardInterrupt:pass
    finally:http.server_close()


if __name__=='__main__':main()
