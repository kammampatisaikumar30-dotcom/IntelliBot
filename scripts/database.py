"""Start or stop a private development cluster."""

import os
import secrets
import subprocess
import sys
from pathlib import Path

from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
os.chdir(root)
bin_dir = root / "infrastructure/node_modules/@embedded-postgres/windows-x64/native/bin"
local = root / ".local"
local.mkdir(exist_ok=True)
data = local / "data"


def run(name, *args):
    subprocess.run([bin_dir / (name + ".exe"), "-D", data, *args], check=True)


if "stop" in sys.argv:
    run("pg_ctl", "stop")
    sys.exit()
if not Path(".env").exists():
    with open(".env", "x") as f:
        f.write(
            f"LOCAL_PASSWORD={secrets.token_hex(24)}\nDATABASE_URL=postgresql+psycopg://intelli:${{LOCAL_PASSWORD}}@127.0.0.1:55439/postgres\nSECRET_KEY={secrets.token_hex(32)}\n"
        )
env = dotenv_values(".env")
if not data.exists():
    pw = local / "password"
    pw.write_text(env["LOCAL_PASSWORD"])
    try:
        run(
            "initdb",
            "-U",
            "intelli",
            "-A",
            "scram-sha-256",
            "--pwfile",
            pw,
            "-E",
            "UTF8",
            "--locale=C",
        )
    finally:
        pw.unlink()
if not (data / "postmaster.pid").exists():
    run("pg_ctl", "-l", local / "pg.log", "-o", "-h 127.0.0.1 -p 55439", "start")
import psycopg

with psycopg.connect(env["DATABASE_URL"].replace("+psycopg", "")) as conn:
    print(conn.execute("select version()").fetchone()[0])
