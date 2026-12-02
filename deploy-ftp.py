#!/usr/bin/env python3
"""Déploie Osteria Del Padre vers OVH FTP (/www/delpadre)."""
from __future__ import annotations

import ftplib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Mot de passe FTP partagé avec tech-consulting
ENV = Path("/Users/hermannalain/Projects/tech-consulting/.env")
REMOTE = "/www/delpadre"
HOST = "ftp.cluster130.hosting.ovh.net"
HOST_IP = "5.135.43.84"
USER = "techcoy"

SKIP_DIRS = {".git", "node_modules", ".venv-factures", "server", "factures"}
SKIP_FILES = {".env", ".DS_Store", "package-lock.json", "deploy-ftp.py", "Deploy.command"}
INCLUDE_EXT = {
    ".html", ".css", ".js", ".jpg", ".jpeg", ".png", ".webp", ".svg",
    ".php", ".htaccess", ".txt", ".xml", ".ico", ".json",
}


def load_password() -> str:
    if not ENV.exists():
        raise SystemExit(f"Fichier .env manquant: {ENV}")
    for line in ENV.read_text().splitlines():
        if line.startswith("OVH_FTP_PASSWORD="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("OVH_FTP_PASSWORD absent du .env tech-consulting")


def ensure_dir(ftp: ftplib.FTP, path: str) -> None:
    parts = [p for p in path.strip("/").split("/") if p]
    cur = ""
    for p in parts:
        cur += "/" + p
        try:
            ftp.mkd(cur)
        except ftplib.error_perm:
            pass


def should_upload(path: Path) -> bool:
    if path.name in SKIP_FILES:
        return False
    if path.name.startswith(".") and path.name != ".htaccess":
        return False
    if path.suffix.lower() not in INCLUDE_EXT and path.name != ".htaccess":
        return False
    # ne pas uploader les data locales de commandes
    if "api/data" in str(path).replace("\\", "/") and path.suffix == ".json":
        return False
    return True


def main() -> None:
    pwd = load_password()
    print(f"Connexion FTP {HOST} …")
    ftp = ftplib.FTP()
    try:
        ftp.connect(HOST, 21, timeout=90)
    except OSError:
        print("DNS KO — tentative via IP…")
        ftp.connect(HOST_IP, 21, timeout=90)
    ftp.login(USER, pwd)
    ftp.set_pasv(True)
    ensure_dir(ftp, REMOTE)
    ensure_dir(ftp, f"{REMOTE}/api/data")

    uploaded = 0
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT)
        if any(part in SKIP_DIRS for part in rel.parts):
            continue
        if not should_upload(path):
            continue
        remote_path = f"{REMOTE}/{rel.as_posix()}"
        ensure_dir(ftp, str(Path(remote_path).parent))
        print(f"  ↑ {rel}")
        with path.open("rb") as f:
            ftp.storbinary(f"STOR {remote_path}", f)
        uploaded += 1

    # placeholder data dir protection
    ht = ROOT / "api" / "data" / ".htaccess"
    if ht.exists():
        with ht.open("rb") as f:
            ftp.storbinary(f"STOR {REMOTE}/api/data/.htaccess", f)

    ftp.quit()
    print(f"OK — {uploaded} fichier(s) → {REMOTE}")
    print("URL: https://tech-consult-ing.fr/delpadre/")


if __name__ == "__main__":
    main()
