"""Start the loopback web studio with a project-local Python environment."""
from pathlib import Path
import hashlib
import os
import subprocess
import sys
import venv

ROOT = Path(__file__).resolve().parent
APP = ROOT / "prototype"
LOCK = APP / "requirements-web.txt"


def main():
    if sys.version_info < (3, 11):
        raise SystemExit("Meat Loops requires Python 3.11 or newer.")
    env = ROOT / ".venv"
    python = env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    stamp = env / ".meat-loops-installed"
    fingerprint = hashlib.sha256(LOCK.read_bytes() + sys.version.encode()).hexdigest()
    if not python.is_file() or not stamp.is_file() or stamp.read_text() != fingerprint:
        venv.create(env, with_pip=True)
        subprocess.run([str(python), "-I", "-m", "pip", "--disable-pip-version-check",
                        "install", "--only-binary=:all:", "--require-hashes", "-r", str(LOCK)], check=True)
        stamp.write_text(fingerprint)
    data = ROOT / ".meat-loops"
    data.mkdir(mode=0o700, exist_ok=True)
    envvars = {k: v for k, v in os.environ.items() if not k.upper().startswith(("VITAL_", "UVICORN_"))}
    envvars.update(VITAL_PUBLIC_ORIGIN="http://127.0.0.1:8765", VITAL_PUBLIC_ACCESS="1",
                   VITAL_DEV_HTTP="1", VITAL_DATA_DIR=str(data), VITAL_SHARED_DIR=str(data / "shared"))
    command = [str(python), "-I", "-m", "uvicorn", "web_server:app_factory", "--factory",
               "--host", "127.0.0.1", "--port", "8765", "--no-proxy-headers",
               "--no-access-log", "--no-server-header", "--limit-concurrency", "32"]
    os.chdir(APP)
    if os.name == "nt":
        return subprocess.call(command, env=envvars)
    os.execve(python, command, envvars)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        pass
