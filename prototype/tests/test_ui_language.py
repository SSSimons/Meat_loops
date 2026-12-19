import hashlib
from pathlib import Path
import sys
import threading
import urllib.request

from starlette.testclient import TestClient

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import ui_language
import server
import web_server


def test_preferences():
    cases = {
        '': 'en', 'pl,fr-CA;q=0.8,ru;q=0.6':'fr', 'en;q=0.2,tr;q=1':'tr',
        'de;q=0,ko-KR;q=0.7':'ko', 'zh-MO':'zh-TW', 'zh-Hant-HK':'zh-TW',
        'zh-Hans-TW':'zh', 'zh-cn':'zh', 'ja-JP,th;q=0.7':'ja',
        'pt-BR':'pt', 'xx,es;q=banana,en;q=0':'en'
    }
    for header,want in cases.items():
        assert ui_language.browser_language(header)==want


def test_pages(tmp_path):
    for public in (True,False):
        config=web_server.Settings('https://ml.example',hashlib.sha256(b'example').hexdigest(),
                                   tmp_path,public_access=public)
        with TestClient(web_server.create_app(config),base_url=config.origin) as client:
            response=client.get('/',headers={'Accept-Language':'zh-HK'})
            assert response.headers['content-language']=='zh-TW'
            assert 'Accept-Language' in response.headers['vary']
            assert 'data-browser-language="zh-TW"' in response.text
            assert ('data-vital-entry' in response.text)==(not public)
            client.cookies.set('ml_language','tr')
            response=client.get('/',headers={'Accept-Language':'pt-BR'})
            assert '<html lang="tr" data-browser-language="pt"' in response.text
            client.cookies.set('ml_language','invalid')
            assert client.get('/').headers['content-language']=='en'
            for name in ui_language.SCRIPTS:
                response=client.get('/'+name)
                assert response.status_code==200
                assert ('css' if name.endswith('.css') else 'javascript') in response.headers['content-type']
            if not public:
                assert client.get('/app.js').status_code==401


def test_local():
    with server.LocalHTTPServer(('127.0.0.1',0),server.Handler) as http:
        thread=threading.Thread(target=http.serve_forever,daemon=True)
        thread.start()
        try:
            url='http://127.0.0.1:'+str(http.server_port)
            with urllib.request.urlopen(urllib.request.Request(url,headers={'Accept-Language':'th-TH'}),timeout=4) as response:
                assert response.headers['Content-Language']=='th'
                assert b'<html lang="th"' in response.read()
            with urllib.request.urlopen(url+'/lang-zh-tw.js',timeout=4) as response:
                assert response.status==200
        finally:
            http.shutdown()
            thread.join(3)
