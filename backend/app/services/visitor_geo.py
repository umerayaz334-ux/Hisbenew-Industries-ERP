"""Offline IP location estimates for authorized visitor inbox views."""
import gzip
import ipaddress
import os
import shutil
import tempfile
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.request import Request, urlopen

import maxminddb

DIRECTORY = Path(__file__).resolve().parents[3] / ".visitor-geo"


def install_database():
    DIRECTORY.mkdir(exist_ok=True)
    today = date.today()
    for month in (today, today.replace(day=1) - timedelta(days=1)):
        name = f"dbip-city-lite-{month:%Y-%m}.mmdb"
        target = DIRECTORY / name
        if target.exists():
            with maxminddb.open_database(str(target)) as reader:
                print("Existing visitor database:", reader.metadata().database_type, name)
            return
        try:
            with tempfile.TemporaryDirectory(dir=DIRECTORY) as tmp:
                staged = Path(tmp) / name
                bundle = Path(os.environ.get("RUNNER_TEMP", tmp)) / "visitor-db" / (name + ".gz")
                request = Request("https://download.db-ip.com/free/" + name + ".gz",
                                  headers={"User-Agent": "Hisbenew-Location-Updater/1.0 (+https://hisbenew.com)"})
                with (bundle.open("rb") if bundle.exists() else urlopen(request, timeout=30)) as response:
                    with gzip.GzipFile(fileobj=response) as source, staged.open("wb") as output:
                        shutil.copyfileobj(source, output, 1024 * 1024)
                with maxminddb.open_database(str(staged)) as reader:
                    sample = reader.get("8.8.8.8") or {}
                    if not sample.get("country", {}).get("iso_code"):
                        raise ValueError("City database verification failed")
                os.replace(staged, target)
            print("Installed and tested", name)
            return
        except Exception as error:
            print("IP location update unavailable:", name, type(error).__name__, getattr(error, "code", ""))
    print("Using existing database or country headers")


@lru_cache(maxsize=1)
def database():
    for path in sorted(DIRECTORY.glob("dbip-city-lite-*.mmdb"), reverse=True):
        try:
            return maxminddb.open_database(str(path))
        except (OSError, ValueError, maxminddb.InvalidDatabaseError):
            continue
    return None


@lru_cache(maxsize=4096)
def locate(ip):
    if not ip:
        return {}
    try:
        address = ipaddress.ip_address(ip)
        if not address.is_global:
            return {}
        reader = database()
        if reader is None:
            return {}
        record = reader.get(str(address)) or {}
        country = record.get("country") or {}
        regions = record.get("subdivisions") or [{}]
        return {
            "code": country.get("iso_code"),
            "country": country.get("names", {}).get("en"),
            "region": regions[0].get("names", {}).get("en"),
            "city": record.get("city", {}).get("names", {}).get("en"),
        }
    except (ValueError, TypeError, OSError, maxminddb.InvalidDatabaseError):
        return {}


if __name__ == "__main__":
    install_database()
