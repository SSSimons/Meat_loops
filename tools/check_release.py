"""Verify the publication manifest and reject risky files without printing secrets."""
import hashlib
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
READMES = {"README.md"} | {
    f"README.{language}.md" for language in
    ("ru", "tr", "zh", "zh-TW", "ja", "ko", "es", "fr", "de", "it", "pt", "vi", "th")
}
# Only publish reviewed captures of the built-in project. Recheck for personal
# information before replacing either screenshot and updating its digest.
SCREENSHOTS = {
    "docs/screenshots/desktop.png": "0dcded0d552be61927a7e0133c5aa7f7015e68f6f9abbb6e40e6b5e2599468a5",
    "docs/screenshots/mobile.png": "529cbdc2dd7a82d02f8e412093f9d148d00cea5b15037caad1e086f1c2145a91",
}
REVIEWED_IMAGES = {
    **SCREENSHOTS,
    "docs/social-preview.png": "ba8be8aafae9d31e3f07c6e1f69c3f48c69ee1962b3613f750e4a7e1ca121919",
}
META = {
    "prototype/tests/dawproject.test.js",
    "prototype/tests/project-preview.test.js",
    "prototype/tests/exchange-stems.test.js",
    "prototype/tests/mobile-model.test.js",
    "prototype/tests/wav-export.test.js",
    "prototype/tests/test_project_exchange.py",
    ".gitignore", ".gitattributes", ".dockerignore", "Dockerfile", "compose.yaml",
    *READMES, *REVIEWED_IMAGES, "CHANGELOG.md", "LICENSE", "SECURITY.md", "run.py", "tools/check_release.py",
    ".github/dependabot.yml", ".github/workflows/checks.yml",
    "prototype/tests/test_web_public.py",
    "prototype/tests/test_ui_language.py", "prototype/tests/i18n.test.js",
    "prototype/tests/project-security.test.js", "prototype/package.json",
}
# Community files can be added from GitHub after a source archive is built.
# Check their contents like other metadata whenever they are present.
OPTIONAL_META = {
    ".github/ISSUE_TEMPLATE/bug_report.md", "CODE_OF_CONDUCT.md",
    "LICENSE.md", "NOTICE",
}
RUNTIME = re.compile(
    r"prototype/(?:[a-z][a-z0-9_]*\.py|requirements-web\.txt|soundgoodizer-profiles\.json"
    r"|web/(?:index\.html|app-version\.json|[a-z0-9-]+\.(?:js|css)))"
)
PRIVATE = re.compile(
    r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[\w-]{20,}"
    r"|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|(?:\d{8,12}:[\w-]{33,})"
    r"|(?:password|access[_-]?token|api[_-]?key|client[_-]?secret)\s*['\"]?\s*[:=]\s*['\"][^'\"]{12,}['\"]"
    r"|[A-Za-z]:[\\/]+Users[\\/]+|/(?:home|Users)/[\w.-]+/|data:audio/[\w.+-]+;base64,[A-Za-z0-9+/]{12,}"
    r"|[a-zA-Z0-9+/]{300,}={0,2}", re.IGNORECASE
)


def manifest():
    files = META.copy()
    for name in OPTIONAL_META:
        path = ROOT / name
        if path.exists() or path.is_symlink():
            files.add(name)
    for line in (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines():
        if line.startswith("#") or line == "**":
            continue
        if not line.startswith("!") or not RUNTIME.fullmatch(line[1:]) or "-test." in line:
            raise ValueError("Unexpected Docker rule")
        files.add(line[1:])
    for name in sorted(files):
        path = ROOT / name
        if path.is_symlink() or path.resolve() != path or not path.is_file():
            raise ValueError(f"Missing file or symlink: {name}")
        if name in REVIEWED_IMAGES:
            if hashlib.sha256(path.read_bytes()).hexdigest() != REVIEWED_IMAGES[name]:
                raise ValueError(f"Unreviewed image: {name}")
            continue
        text = path.read_text(encoding="utf-8")
        if name in READMES:
            if "](CHANGELOG.md)" not in text:
                raise ValueError(f"Missing changelog link in {name}")
            for other in READMES - {name}:
                if f'href="{other}"' not in text:
                    raise ValueError(f"Missing language link in {name}: {other}")
            for image in SCREENSHOTS:
                if f'src="{image}"' not in text:
                    raise ValueError(f"Missing screenshot in {name}: {image}")
            if '[Apache License 2.0](LICENSE)' not in text and 'href="LICENSE"' not in text:
                raise ValueError(f"Missing license in {name}")
            for url in ("https://music.dabox.ru", "https://github.com/SSSimons/Meat_loops/discussions",
                        "https://github.com/SSSimons/Meat_loops/issues"):
                if f'href="{url}"' not in text:
                    raise ValueError(f"Missing link in {name}: {url}")
        if "\0" in text or PRIVATE.search(text):
            raise ValueError(f"Review possible private or encoded content in {name}")
    return files


if __name__ == "__main__":
    files = manifest()
    tracked = set(subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, encoding="utf-8"
    ).split("\0")) - {""}
    unexpected = tracked - files
    if unexpected or files - tracked:
        raise SystemExit(f"Review file list. Unexpected: {len(unexpected)}, missing: {len(files - tracked)}")
    print(f"Checked {len(files)} release files")
