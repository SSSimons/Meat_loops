"""Public entry gives each visitor a signed private workspace."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import struct
import sys
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from starlette.testclient import TestClient
import server
from web_server import ApiAdapter,Settings,create_app,app_factory,dispatch


def test_web_dispatch_never_accepts_local_imports(tmp_path):
    app=create_app(settings(tmp_path))
    for path in ('/api/import-path','/api/library/import-path'):
        response=dispatch(app.state.workspaces,'1'*32,path,'POST',{},b'{}')
        assert response.status_code==403


def local_request(route, path, grants=None):
    adapter=ApiAdapter(route,'POST',{},json.dumps({'path':str(path)}).encode())
    if grants is not None:adapter.server.local_imports=grants
    adapter.do_POST()
    return adapter.result


def test_local_imports_use_only_exact_startup_grants(tmp_path):
    song=tmp_path/'demo.flp'
    song.write_bytes(b'FLhd'+struct.pack('<IHHH',6,0,1,96)+b'FLdt'+struct.pack('<I',6)+b'\xc7\x0426.0')
    pack=tmp_path/'pack'
    pack.mkdir()
    sample=pack/'kick.wav'
    sample.write_bytes(server.demo_wave('kick'))
    grants=server.local_imports([song,pack])
    for route,target in [(server.PROJECT_PATH,song),(server.PACK_PATH,pack)]:
        assert local_request(route,target).status_code==403
        for key in (tmp_path,sample,'../demo.flp','~/demo.flp',str(pack)+'/../demo.flp'):
            assert local_request(route,key,grants).status_code==403
    assert local_request(server.PROJECT_PATH,pack,grants).status_code==403
    assert local_request(server.PACK_PATH,song,grants).status_code==403
    scope=server.workspace(tmp_path/'data')
    token=server.active_workspace.set(scope)
    try:
        # A web workspace may never inherit grants from a local server.
        assert local_request(server.PROJECT_PATH,song,grants).status_code==403
        assert local_request(server.PACK_PATH,pack,grants).status_code==403
        scope.public=False
        result=local_request(server.PACK_PATH,pack,grants)
        assert result.status_code==200
        assert json.loads(result.body)['items'][0]['filename']=='kick.wav'
        result=local_request(server.PROJECT_PATH,song,grants)
        assert result.status_code==200,result.body
        replacement=tmp_path/'new.flp'
        replacement.write_bytes(song.read_bytes())
        replacement.replace(song)
        assert local_request(server.PROJECT_PATH,song,grants).status_code==403
    finally:
        server.active_workspace.reset(token)


def test_request_validation_and_no_head_mutations(tmp_path):
    with client(create_app(settings(tmp_path))) as visitor:
        assert visitor.head('/api/library/refresh').status_code==405
        assert visitor.post('/api/library/refresh',content=b'{}',headers={'Content-Length':'3'}).status_code==400
        assert visitor.post('/api/session',content=b'{}',headers={'Content-Length':'8192'}).status_code==413
        origin='https://vital.example'
        assert visitor.post('/api/session',json={},headers=[('Origin',origin),('Origin',origin)]).status_code==403


def settings(root,token_hash=''):
    return Settings('https://vital.example',token_hash,root,shared_dir=root/'shared',public_access=True)


def client(app):
    return TestClient(app,base_url='https://vital.example',headers={'Origin':'https://vital.example'})


def test_public_root_bootstraps_editor_and_retains_workspace_without_token(tmp_path):
    config=settings(tmp_path)
    with client(create_app(config)) as visitor:
        response=visitor.get('/')
        assert response.status_code==200
        assert 'data-vital-entry' not in response.text
        assert 'bootstrap.js' in response.text
        cookie=visitor.cookies.get(config.cookie)
        assert config.workspace_id(cookie)
        assert 'HttpOnly' in response.headers['set-cookie']
        assert 'Secure' in response.headers['set-cookie']
        assert visitor.get('/api/session').json()['publicAccess']
        assert visitor.get('/api/demo').status_code==200
        assert visitor.get('/app.js').status_code==200
        assert visitor.cookies.get(config.cookie)==cookie


def test_public_api_preserves_private_uploads_and_blocks_filesystem_access(tmp_path):
    app=create_app(settings(tmp_path))
    with client(app) as a,client(app) as b:
        assert a.get('/api/library').status_code==200
        uploaded=a.post('/api/library/upload',content=server.demo_wave('kick'),headers={'X-Filename':'private.wav'})
        assert uploaded.status_code==200
        row=uploaded.json()['items'][0]
        asset=a.post('/api/library/open',json={'id':row['id']}).json()['url']
        assert a.get(asset).status_code==200
        library=b.get('/api/library')
        assert library.status_code==200
        assert not any(row['filename']=='private.wav' for row in library.json()['items'])
        assert b.get(asset).status_code==404
        assert b.post('/api/library/open',json={'id':row['id']}).status_code==404
        assert a.post('/api/import-path',json={'path':'/etc/passwd'}).status_code==403
        assert a.post('/api/library/import-path',json={'path':'/etc'}).status_code==403
        assert a.get('/server.py').status_code==404
        assert a.post('/api/library/upload',content=b'x',headers={'Origin':'https://other.example'}).status_code==403
        assert a.get('/',headers={'Host':'other.example'}).status_code==403


def test_public_restart_and_switch_from_access_link_keep_existing_cookie(tmp_path):
    token=secrets.token_hex(32);digest=hashlib.sha256(token.encode()).hexdigest()
    old=Settings('https://vital.example',digest,tmp_path,shared_dir=tmp_path/'shared')
    with client(create_app(old)) as protected:
        assert protected.post('/api/session',json={'token':token}).status_code==200
        cookies=protected.cookies
        identity=old.workspace_id(cookies.get(old.cookie))
        protected.post('/api/library/upload',content=server.demo_wave('snare'),headers={'X-Filename':'retained.wav'})
    for _ in range(2):
        current=settings(tmp_path,digest)
        with client(create_app(current)) as public:
            public.cookies.update(cookies)
            assert current.workspace_id(public.cookies.get(current.cookie))==identity
            assert any(row['filename']=='retained.wav' for row in public.get('/api/library').json()['items'])
            assert public.post('/api/session',json={'token':'old-or-stale-link'}).status_code==200
            assert public.post('/api/logout',json={}).status_code==200
            assert not public.cookies.get(current.cookie)


def test_factory_allows_public_mode_without_token_hash(tmp_path):
    with patch.dict(os.environ,{'VITAL_PUBLIC_ORIGIN':'https://vital.example','VITAL_PUBLIC_ACCESS':'1','VITAL_DATA_DIR':str(tmp_path)},clear=True):
        app=app_factory()
        with client(app) as visitor:
            assert visitor.get('/').status_code==200
            assert visitor.get('/api/session').status_code==200
