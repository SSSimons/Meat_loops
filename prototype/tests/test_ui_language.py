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
        'pt-BR':'pt', 'xx,es;q=banana,en;q=0':'en',
        'fr; Q \t= .75, de;q=0.750':'fr', 'ko;q=0.999,ja;q=1.000':'ja',
        'es;q=0.001,it;q=0.000':'es', 'fr;q=0,pt;q=0.01':'pt',
        'fr;q=' + ' ' * 4000 + 'x,vi':'vi',
    }
    for header,want in cases.items():
        assert ui_language.browser_language(header)==want
    for bad in ('', '.', '1.001', '0.9999', '00.8', '2', '-1', '1e0', 'NaN', '0.９', '1;q=0'):
        assert ui_language.browser_language(f'fr;q={bad},de;q=.1') == 'de'


def test_language_headers_and_html_use_only_supported_codes():
    page = b'<html lang="ru">'
    for code in ui_language.LANGUAGES:
        assert ui_language.browser_language(code) == code
        html, language = ui_language.localized_html(page, {
            'accept-language': 'pt-BR', 'cookie': f'theme=a; ml_language={code}; other=b'})
        assert language == code
        assert html == f'<html lang="{code}" data-browser-language="pt" data-preference="{code}">'.encode()
    for suffix in ('\r', '\n', '\r\nX-Test: invalid', '"', '\x00'):
        html, language = ui_language.localized_html(page, {
            'accept-language': 'tr' + suffix, 'cookie': 'ml_language=fr' + suffix})
        assert language == 'en'
        assert html == b'<html lang="en" data-browser-language="en">'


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
            assert response.headers['content-language']=='tr'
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
        # Bound shutdown latency without shortening the HTTP request timeout.
        thread=threading.Thread(target=http.serve_forever,kwargs={'poll_interval':0.01},daemon=True)
        thread.start()
        try:
            url='http://127.0.0.1:'+str(http.server_port)
            with urllib.request.urlopen(urllib.request.Request(url,headers={'Accept-Language':'th-TH'}),timeout=4) as response:
                assert response.headers['Content-Language']=='th'
                assert b'<html lang="th"' in response.read()
            request = urllib.request.Request(url, headers={'Cookie':'ml_language=zh-TW', 'Accept-Language':'fr'})
            with urllib.request.urlopen(request,timeout=4) as response:
                assert response.headers.get_all('Content-Language') == ['zh-TW']
                assert b'<html lang="zh-TW" data-browser-language="fr"' in response.read()
            with urllib.request.urlopen(url+'/lang-zh-tw.js',timeout=4) as response:
                assert response.status==200
        finally:
            http.shutdown()
            thread.join(3)
            assert not thread.is_alive()
