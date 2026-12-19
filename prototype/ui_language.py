"""Browser language negotiation shared by the local HTTP and ASGI hosts."""

LANGUAGES = ('en', 'ru', 'tr', 'es', 'fr', 'de', 'it', 'zh', 'zh-TW', 'ja', 'ko', 'pt', 'vi', 'th')
SCRIPTS = ('i18n.js', 'language.css', *(f'lang-{lang.lower()}.js' for lang in LANGUAGES))
COOKIE = 'ml_language'


def _known_language(value):
    # Only application constants may enter Content-Language and HTML attributes.
    return next((code for code in LANGUAGES if code == value), '')


def _quality(params):
    """Return thousandths, treating invalid or excluded preferences as zero."""
    key, _, value = params.partition('=')
    value = value.strip(' \t')
    if key.strip(' \t') != 'q' or not 1 <= len(value) <= 5:
        return 0
    if value == '1':
        return 1000
    whole, _, digits = value.partition('.')
    if not 1 <= len(digits) <= 3 or not digits.isascii() or not digits.isdigit():
        return 0
    if whole == '1':
        return 1000 if int(digits) == 0 else 0
    # Keep accepting the abbreviated q=.5 used by some clients.
    return int(digits.ljust(3, '0')) if whole in ('', '0') else 0


def browser_language(header):
    header = (header or '')[:4096]
    if '\r' in header or '\n' in header:
        return 'en'
    best, best_weight = 'en', 0
    for item in header.lower().split(','):
        tag, separator, params = item.partition(';')
        weight = _quality(params) if separator else 1000
        if weight <= best_weight:
            continue
        parts = tag.strip(' \t').split('-')
        language = parts[0]
        if language == 'zh' and ('hant' in parts or ('hans' not in parts and {'tw','hk','mo'}.intersection(parts))):
            language = 'zh-TW'
        code = _known_language(language)
        if code:
            best, best_weight = code, weight
    return best


def localized_html(body, headers):
    auto = browser_language(headers.get('accept-language'))
    cookie = headers.get('cookie', '')
    selected = ''
    if '\r' not in cookie and '\n' not in cookie:
        for field in cookie.split(';'):
            name, _, value = field.strip(' \t').partition('=')
            if name == COOKIE:
                selected = _known_language(value)
                break
    language = selected or auto
    attrs = f'<html lang="{language}" data-browser-language="{auto}"'
    if selected:
        attrs += f' data-preference="{language}"'
    return body.replace(b'<html lang="ru"', attrs.encode(), 1), language
