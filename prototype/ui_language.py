"""Browser language negotiation shared by the local HTTP and ASGI hosts."""
import re

LANGUAGES = ('en', 'ru', 'tr', 'es', 'fr', 'de', 'it', 'zh', 'zh-TW', 'ja', 'ko', 'pt', 'vi', 'th')
SCRIPTS = ('i18n.js', 'language.css', *(f'lang-{lang.lower()}.js' for lang in LANGUAGES))
COOKIE = 'ml_language'


def browser_language(header):
    candidates = []
    for item in (header or '')[:4096].split(','):
        tag, _, params = item.lower().strip().partition(';')
        tag = tag.strip()
        if params:
            match = re.fullmatch(r'\s*q\s*=\s*(0?(?:\.\d{1,3})?|1(?:\.0{1,3})?)\s*', params)
            if not match or not match[1] or float(match[1]) == 0:
                continue
            weight = float(match[1])
        else:
            weight = 1
        parts = tag.split('-')
        language = parts[0]
        if language == 'zh' and ('hant' in parts or ('hans' not in parts and {'tw','hk','mo'}.intersection(parts))):
            language = 'zh-TW'
        if language in LANGUAGES:
            candidates.append((weight, language))
    return max(candidates, key=lambda x: x[0], default=(0, 'en'))[1]


def localized_html(body, headers):
    auto = browser_language(headers.get('accept-language'))
    selected = next((field.strip().partition('=')[2] for field in headers.get('cookie', '').split(';')
                     if field.strip().partition('=')[0] == COOKIE), '')
    language = selected if selected in LANGUAGES else auto
    attrs = f'<html lang="{language}" data-browser-language="{auto}"'
    if selected in LANGUAGES:
        attrs += f' data-preference="{language}"'
    return body.replace(b'<html lang="ru"', attrs.encode(), 1), language
