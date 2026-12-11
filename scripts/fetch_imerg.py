"""Fetch half-hourly GPM IMERG rain over Portugal for the Kristin window.

Product: GPM_3IMERGHHL v07 (IMERG *Late* run). The Final run (gauge-calibrated) only reaches
Sep 2025 at GES DISC, so Jan-Feb 2026 exists only as Early/Late; Late is the better of the two.

Each half-hour file is cut down on the server (OPeNDAP) to 36-44 N, 16-1 W (the ERA5 box
extended east to 1 W for the Spanish part of the Tejo basin, so a file is a few KB instead of 7 MB.

Needs a NASA Earthdata login in ~/.netrc (machine urs.earthdata.nasa.gov) and the
"NASA GESDISC DATA ARCHIVE" application approved in the Earthdata profile. This script never
prints or stores the credentials; requests reads ~/.netrc itself.

Output: data/raw/imerg/<YYYYMMDD>/<HHMM>.nc4, one per half-hour; existing files are skipped.
"""
import datetime as dt, pathlib, re, sys, time
from concurrent.futures import ThreadPoolExecutor
import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data/raw/imerg"
BASE = "https://gpm1.gesdisc.eosdis.nasa.gov"
COLL = "GPM_L3/GPM_3IMERGHHL.07"
START, END = dt.date(2026, 1, 20), dt.date(2026, 2, 16)   # a week of antecedent rain before Kristin
# IMERG grid: lon -179.95..179.95, lat -89.95..89.95 at 0.1 deg; dims [time][lon][lat]
LON0, LON1 = int(round((-16.0 + 179.95) / 0.1)), int(round((-1.0 + 179.95) / 0.1))   # east to 1 W: the Tejo basin reaches into Spain
LAT0, LAT1 = int(round((36.0 + 89.95) / 0.1)), int(round((44.0 + 89.95) / 0.1))
SUBSET = (f"precipitation[0:0][{LON0}:{LON1}][{LAT0}:{LAT1}],"
          f"precipitationQualityIndex[0:0][{LON0}:{LON1}][{LAT0}:{LAT1}],"
          f"lon[{LON0}:{LON1}],lat[{LAT0}:{LAT1}],time")
UA = {"User-Agent": "geo-research-script/1.0"}


class EarthdataSession(requests.Session):
    """Keep the netrc credentials only for the Earthdata login host across redirects."""
    def rebuild_auth(self, prepared, response):
        host = requests.utils.urlparse(prepared.url).hostname
        if host != "urs.earthdata.nasa.gov" and "Authorization" in prepared.headers:
            del prepared.headers["Authorization"]
        elif host == "urs.earthdata.nasa.gov":
            auth = requests.utils.get_netrc_auth(prepared.url)
            if auth:
                prepared.prepare_auth(auth)


def day_files(s, day):
    url = f"{BASE}/data/{COLL}/{day.year}/{day.timetuple().tm_yday:03d}/"
    r = s.get(url, headers=UA, timeout=60); r.raise_for_status()
    return sorted(set(re.findall(r'href="(3B-HHR-L\.MS\.MRG\.3IMERG\.\d{8}-S(\d{6})-E\d{6}\.\d{4}\.V07\w?\.HDF5)"', r.text)))


def fetch(s, day, name, hhmmss):
    dest = OUT / day.strftime("%Y%m%d") / f"{hhmmss[:4]}.nc4"
    if dest.exists() and dest.stat().st_size > 0:
        return "skip"
    url = f"{BASE}/opendap/{COLL}/{day.year}/{day.timetuple().tm_yday:03d}/{name}.nc4?{SUBSET}"
    for attempt in range(4):
        try:
            r = s.get(url, headers=UA, timeout=120)
            if r.status_code == 401 or "urs.earthdata.nasa.gov" in r.url:
                raise SystemExit("Earthdata login refused: check ~/.netrc and that the GES DISC application is approved.")
            r.raise_for_status()
            if not r.content.startswith(b"\x89HDF"):
                raise ValueError("not a netCDF4 file")
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(".part"); tmp.write_bytes(r.content); tmp.rename(dest)
            return "ok"
        except (requests.RequestException, ValueError) as e:
            if attempt == 3:
                return f"fail {e}"
            time.sleep(5 * (attempt + 1))


def main():
    s = EarthdataSession()
    jobs, day = [], START
    while day <= END:
        files = day_files(s, day)
        if len(files) != 48:
            print(f"{day}: {len(files)} files listed (expected 48)")
        jobs += [(day, n, t) for n, t in files]
        day += dt.timedelta(days=1)
    # one request first, so a login problem stops everything at once
    print("first:", fetch(s, *jobs[0]))
    counts = {}
    with ThreadPoolExecutor(4) as ex:
        for i, res in enumerate(ex.map(lambda j: fetch(s, *j), jobs[1:]), 1):
            key = res.split()[0]; counts[key] = counts.get(key, 0) + 1
            if res.startswith("fail"):
                print(jobs[i][1], res)
            if i % 100 == 0:
                print(f"{i}/{len(jobs)}", counts, flush=True)
    print("done", counts)


if __name__ == "__main__":
    sys.exit(main())
