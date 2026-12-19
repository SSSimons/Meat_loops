"""ASGI transport with public or access-link entry, hosted behind HTTPS nginx.

The existing local API remains the domain implementation. Request-local context
selects a workspace; the adapter buffers only the already bounded request/response.
No sockets or local HTTP servers are created for individual visitors.
"""
from __future__ import annotations
from collections import OrderedDict
from contextlib import contextmanager
from email.message import Message
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit
import hashlib,hmac,io,json,logging,os,re,secrets,threading,time,uuid

import anyio
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import Response,JSONResponse
from starlette.routing import Route
import server as core
import ui_language


def studio_page(body, request):
    content, language = ui_language.localized_html(body, request.headers)
    return Response(content, media_type='text/html', headers={
        'Content-Language':language, 'Vary':'Accept-Language, Cookie'})

LOG=logging.getLogger('vital.web')
CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
SECURITY={'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
    'Permissions-Policy':'camera=(), microphone=(self), geolocation=()', 'Cache-Control':'no-store'}
ENTRY='''<!doctype html><html lang="ru" class="loading-language"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Meat Loops · доступ</title><link rel="stylesheet" href="/entry.css"><link rel="stylesheet" href="/language.css">
<body data-vital-entry><main><h1>Meat Loops</h1><p id="entryStatus">Откройте вашу уникальную ссылку для доступа к студии.</p>
<p>Ссылка открывает все инструменты. Загруженные звуки доступны только в этом браузере.</p></main>
<script type="module" src="/bootstrap.js"></script></body></html>'''
ENTRY_CSS='body{background:#222d32;color:#dae2e5;font:18px system-ui;margin:0;display:grid;min-height:100vh;place-items:center}main{max-width:540px;padding:36px}h1{color:#bedb8d}p{line-height:1.5}'


class Settings:
    def __init__(self,origin,token_hash,data_dir,dev_http=False,shared_dir=None,public_access=False):
        parsed=urlsplit(origin)
        if parsed.path or parsed.query or parsed.fragment or parsed.username or not parsed.hostname:
            raise ValueError('VITAL_PUBLIC_ORIGIN должен содержать только схему и домен.')
        if parsed.scheme!='https' and not (dev_http and parsed.scheme=='http' and parsed.hostname in ('127.0.0.1','localhost')):
            raise ValueError('Web mode requires HTTPS; HTTP is only allowed explicitly on loopback for testing.')
        valid_hash=isinstance(token_hash,str) and re.fullmatch('[0-9a-f]{64}',token_hash)
        if not valid_hash and not (public_access and token_hash in ('',None)):
            raise ValueError('Set VITAL_ACCESS_TOKEN_SHA256 or enable VITAL_PUBLIC_ACCESS=1.')
        self.origin=origin;self.host=parsed.netloc;self.token_hash=token_hash or '';self.public_access=bool(public_access)
        self.root=Path(data_dir).resolve();self.root.mkdir(parents=True,exist_ok=True)
        self.secure=parsed.scheme=='https';self.cookie='__Host-vital' if self.secure else 'vital_dev'
        self.shared=Path(shared_dir or core.ROOT/'library/Preinstalled').resolve()
        key_path=self.root/'session.key'
        try:
            with key_path.open('xb') as f:
                os.chmod(key_path,0o600);f.write(secrets.token_bytes(32))
        except FileExistsError:pass
        key=key_path.read_bytes()
        if len(key)!=32:raise ValueError('Invalid session.key')
        # The entry link cannot be used to forge workspace cookies. Link rotation
        # invalidates old cookies too, without deleting their media.
        signing_context=bytes.fromhex(self.token_hash) if self.token_hash else b'vital-public-workspaces-v1'
        self.signing=hmac.digest(key,signing_context,'sha256')

    def workspace_id(self,cookie):
        if not isinstance(cookie,str) or not re.fullmatch(r'[0-9a-f]{32}\.[0-9]{1,12}\.[0-9a-f]{64}',cookie):return None
        payload,signature=cookie.rsplit('.',1);identity,issued=payload.split('.')
        expected=hmac.new(self.signing,payload.encode(),'sha256').hexdigest()
        now=int(time.time())
        return identity if hmac.compare_digest(signature,expected) and now-30*86400<=int(issued)<=now+60 else None

    def session(self,identity):
        payload=identity+'.'+str(int(time.time()))
        return payload+'.'+hmac.new(self.signing,payload.encode(),'sha256').hexdigest()


class Workspaces:
    """Bound metadata cache, not storage: eviction never removes visitor files."""
    def __init__(self,root,shared):self.root=root;self.shared=shared;self.lock=threading.Lock();self.entries=OrderedDict()

    @contextmanager
    def use(self,identity):
        with self.lock:
            entry=self.entries.get(identity)
            if entry is None:
                entry=SimpleNamespace(state=core.workspace(self.root/'workspaces'/identity),users=0)
                entry.state.preinstalled=self.shared
                entry.state.shared_decode_root=self.root/'shared-decoded'
                self.entries[identity]=entry
            entry.users+=1;self.entries.move_to_end(identity)
            for key in list(self.entries):
                if len(self.entries)<=64:break
                if not self.entries[key].users:del self.entries[key]
        token=core.active_workspace.set(entry.state)
        try:
            # Serializes mutations/index persistence within this workspace only.
            with entry.state.library_lock:
                if not entry.state.catalog_ready:core.index_library()
                yield entry.state
        finally:
            core.active_workspace.reset(token)
            with self.lock:entry.users-=1


class ApiAdapter(core.Handler):
    """Reuse the tested local API without constructing or parsing raw HTTP."""
    def __init__(self,path,method,headers,body):
        self.path=path;self.headers=Message();self.rfile=io.BytesIO(body)
        for key,value in headers.items():self.headers[key]=value
        self.headers['Content-Length']=str(len(body))
        self.method=method;self.result=None;self.server=SimpleNamespace(server_port=8765)

    def allowed(self):return True  # Verified by the ASGI gate before dispatch.

    def reply(self,value,status=200,mime='application/json; charset=utf-8'):
        body=json.dumps(value,ensure_ascii=False).encode() if not isinstance(value,bytes) else value
        self.result=Response(body,status_code=status,headers={'Content-Type':mime})


def dispatch(store,identity,path,method,headers,body):
    with store.use(identity):
        # The legacy Origin check is local-only. Public Origin was verified before
        # this point; never forward an unverified Host/Origin to this adapter.
        forwarded={k:v for k,v in headers.items() if k.lower() not in ('origin','host','content-length')}
        adapter=ApiAdapter(path,method,forwarded,body)
        if method=='GET':adapter.do_GET()
        else:adapter.do_POST()
        response=adapter.result or JSONResponse({'error':'Not found'},404)
        if response.status_code>=400:
            # Avoid returning absolute paths, decoder stderr, OS details or keys.
            return JSONResponse({'error':'Не удалось обработать запрос. Проверьте файл и повторите.'},response.status_code)
        return response


def create_app(settings):
    store=Workspaces(settings.root,settings.shared);admission=threading.BoundedSemaphore(8)

    async def endpoint(request:Request):
        response=await handle(request)
        new_identity=getattr(request.state,'new_identity',None)
        if new_identity and response.status_code<400:
            response.set_cookie(settings.cookie,settings.session(new_identity),
                secure=settings.secure,httponly=True,samesite='strict',max_age=30*86400,path='/')
        response.headers.update(SECURITY)
        # Nginx otherwise spills larger samples to its proxy_temp directory.
        # A full/unwritable proxy temp can cut an already-started 200 response.
        if request.url.path.startswith('/api/asset/'):
            response.headers['X-Accel-Buffering']='no'
        if settings.secure:response.headers['Strict-Transport-Security']='max-age=31536000'
        return response

    async def handle(request):
        if request.headers.getlist('host')!=[settings.host]:return JSONResponse({'error':'Invalid host'},403)
        if request.method not in ('GET','POST'):return JSONResponse({'error':'Method not allowed'},405)
        if request.method=='POST' and request.headers.getlist('origin')!=[settings.origin]:return JSONResponse({'error':'Invalid origin'},403)
        path=request.url.path
        identity=settings.workspace_id(request.cookies.get(settings.cookie))
        if settings.public_access and not identity:
            identity=uuid.uuid4().hex
            request.state.new_identity=identity
        if path=='/bootstrap.js' and request.method=='GET':
            return Response((core.ROOT/'web/bootstrap.js').read_bytes(),media_type='text/javascript')
        if path=='/language.css' and request.method=='GET':return Response((core.ROOT/'web/language.css').read_bytes(),media_type='text/css')
        if path=='/entry.css' and request.method=='GET':return Response(ENTRY_CSS,media_type='text/css')
        if request.method=='GET' and path in {'/'+name for name in ui_language.SCRIPTS}:
            return Response((core.ROOT/'web'/path[1:]).read_bytes(),media_type='text/javascript')
        if path=='/' and not identity and request.method=='GET':return studio_page(ENTRY.encode(),request)
        if path=='/api/session' and request.method=='GET':
            return JSONResponse({'authenticated':True,'mode':'web','allFeatures':True,'publicAccess':settings.public_access} if identity else {'error':'Откройте уникальную ссылку.'},200 if identity else 401)
        login=path=='/api/session' and request.method=='POST'
        if not identity and not login:return JSONResponse({'error':'Откройте уникальную ссылку.'},401)
        if path in ('/api/import-path','/api/library/import-path'):return JSONResponse({'error':'Выберите файлы, папку или ZIP в браузере.'},403)
        if not admission.acquire(blocking=False):return JSONResponse({'error':'Сервер занят. Повторите запрос.'},503,headers={'Retry-After':'2'})
        try:
            body=bytearray()
            limit=4096 if login else core.MAX_FST_BYTES if path in core.FST_IMPORT_PATHS else core.MAX_BYTES
            lengths=request.headers.getlist('content-length')
            if len(lengths)>1 or (lengths and not re.fullmatch(r'[0-9]{1,12}',lengths[0])):
                return JSONResponse({'error':'Некорректный размер запроса.'},400)
            if lengths and int(lengths[0])>limit:return JSONResponse({'error':'Слишком большой запрос.'},413)
            with anyio.fail_after(45):
                async for chunk in request.stream():
                    if len(body)+len(chunk)>limit:return JSONResponse({'error':'Превышен лимит размера запроса.'},413)
                    body.extend(chunk)
            if lengths and len(body)!=int(lengths[0]):return JSONResponse({'error':'Неполный запрос.'},400)
            if login:
                if settings.public_access:
                    return JSONResponse({'authenticated':True,'allFeatures':True,'publicAccess':True})
                value=core.json_object(body);token=value.get('token')
                if not isinstance(token,str) or not re.fullmatch('[0-9a-f]{64}',token) or not hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(),settings.token_hash):
                    return JSONResponse({'error':'Недействительная ссылка.'},401)
                response=JSONResponse({'authenticated':True,'allFeatures':True})
                response.set_cookie(settings.cookie,settings.session(identity or uuid.uuid4().hex),
                    secure=settings.secure,httponly=True,samesite='strict',max_age=30*86400,path='/')
                return response
            if path=='/api/logout' and request.method=='POST':
                request.state.new_identity=None
                response=JSONResponse({'ok':True});response.delete_cookie(settings.cookie,path='/',secure=settings.secure,httponly=True,samesite='strict');return response
            if not path.startswith('/api/'):
                if request.method!='GET':return JSONResponse({'error':'Not found'},404)
                allowed={'/':'index.html'}
                allowed['/app-version.json']='app-version.json'
                allowed.update({'/'+p.name:p.name for p in (core.ROOT/'web').iterdir() if p.suffix in ('.js','.css') and '-test' not in p.name})
                name=allowed.get(path)
                if not name:return JSONResponse({'error':'Not found'},404)
                mime='text/html' if name.endswith('.html') else 'text/css' if name.endswith('.css') else 'application/json' if name.endswith('.json') else 'text/javascript'
                data=(core.ROOT/'web'/name).read_bytes()
                if mime=='text/html':return studio_page(data,request)
                return Response(data,media_type=mime)
            full_path=path+('?' + request.url.query if request.url.query else '')
            return await anyio.to_thread.run_sync(dispatch,store,identity,full_path,request.method,dict(request.headers),bytes(body))
        except (ValueError,UnicodeError,RecursionError):return JSONResponse({'error':'Некорректный запрос.'},400)
        except TimeoutError:return JSONResponse({'error':'Истекло время загрузки.'},408)
        except Exception:
            request_id=secrets.token_hex(6)
            # Only the random diagnostic id is logged, never request headers/body.
            LOG.error('Request failed id=%s',request_id)
            return JSONResponse({'error':'Ошибка обработки. Код: '+request_id},500)
        finally:admission.release()

    app=Starlette(routes=[Route('/{path:path}',endpoint,methods=['GET','POST'])])
    app.state.settings=settings;app.state.workspaces=store
    return app


def app_factory():
    return create_app(Settings(os.environ['VITAL_PUBLIC_ORIGIN'],os.environ.get('VITAL_ACCESS_TOKEN_SHA256',''),
        os.environ.get('VITAL_DATA_DIR','/var/lib/vital'),os.environ.get('VITAL_DEV_HTTP')=='1',os.environ.get('VITAL_SHARED_DIR'),
        public_access=os.environ.get('VITAL_PUBLIC_ACCESS')=='1'))
