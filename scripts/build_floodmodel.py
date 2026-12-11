"""Flood extent between satellite passes, interpolated along the terrain (Act 2 · B).

Why not a terrain/gauge threshold model: tried first; the 30 m terrain of the Baixo Mondego and the Tejo
lezíria is too flat and noisy (about ±1 m over a valley floor several km wide) to separate plain from river,
so the spread it predicted did not overlap the satellite maps at all.

Method, per mapped area:
- Each Copernicus EMS pass gives a water mask and a mapped outline. Cells outside a pass's outline take the
  state of the nearest covering pass (earlier first), so they are bridged, not counted dry.
- Between consecutive passes A and B, new water advances from water already present in A (or from the river
  lines) through B's water: cells are ordered by that distance (ties: lower ground first) and get wet in that
  order, spread evenly over the time between the passes. Receding water dries farthest from B's water first.
- Casais dike break (Mondego): the new water of the 12 Feb pass that is reached from the breach point without
  crossing the river stays dry until 11 Feb 17:00 and then spreads outward from the breach.
- Before the first pass, its extent is scaled by the gauge level (wet in order of distance from the river).
  After the last pass the last map is held: river levels fall within hours while fields drain over days, so
  scaling the recession by the gauge would empty the plain far too fast. Without a gauge (Lis/Leiria) nothing
  is shown before the first map.

Check: leave-one-out. Hide a middle pass, interpolate it from its neighbours, compare (IoU) with the real pass and
with simply holding the previous pass. Results go to floodmodel.json and are printed.

Output: public/data/floodmodel/<area>_<n>.png (RGB: R = order 0-250 within the segment, G = flags: 1 = wet at the
start / in the extent, 2 = wet at the end; B unused) and public/data/floodmodel.json.
"""
import json, math, pathlib, urllib.request
from collections import deque
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUB = ROOT / "public/data"
DEM = ROOT / "data/raw/dem"
OUT = PUB / "floodmodel"

AREAS = {
    "Coimbra": {"zoom": 12, "grid_from": "EMSR864_AOI05_DEL_PRODUCT_v2", "gauge": "Ponte Santa Clara (Coimbra)",
                "rivers": ["Mondego", "Arunca"], "barrier": ["Mondego"],
                "breach": {"lonlat": [-8.4795, 40.2285], "t": 16 * 24 + 17, "pass": "EMSR864_AOI05_DEL_MONIT03_v1"}},
    "Leiria": {"zoom": 12, "grid_from": "EMSR864_AOI04_DEL_PRODUCT_v1", "gauge": None, "rivers": ["Lis"], "breach": None},
    "Salvaterra de Magos": {"zoom": 11, "grid_from": "EMSR864_AOI03_DEL_PRODUCT_v1", "gauge": "Almourol",
                            "rivers": ["Tejo", "Sorraia"], "breach": None},
}


# ---------------------------------------------------------------- web mercator + inputs
def gx(lon, z): return (lon + 180) / 360 * 256 * 2 ** z
def gy(lat, z):
    s = math.sin(math.radians(lat))
    return (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * 256 * 2 ** z
def lon_of(x, z): return x / (256 * 2 ** z) * 360 - 180
def lat_of(y, z): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / (256 * 2 ** z)))))


def tile(z, x, y):
    f = DEM / f"z{z}" / f"{x}_{y}.png"
    if not f.exists():
        f.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
                                     headers={"User-Agent": "geo-research-script/1.0"})
        f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    a = np.asarray(Image.open(f).convert("RGB"), dtype="float64")
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def dem(bbox, z):
    w, s, e, n = bbox
    x0, x1 = int(gx(w, z)), int(math.ceil(gx(e, z)))
    y0, y1 = int(gy(n, z)), int(math.ceil(gy(s, z)))
    tx0, tx1, ty0, ty1 = x0 // 256, (x1 - 1) // 256, y0 // 256, (y1 - 1) // 256
    big = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            big[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = tile(z, tx, ty)
    return big[y0 - ty0 * 256:y1 - ty0 * 256, x0 - tx0 * 256:x1 - tx0 * 256], x0, y0


def sample_mask(png, coords, x0, y0, shape, z):
    """Resample a pass raster (Web Mercator over lon/lat corners) onto the grid: True where it is filled."""
    src = Image.open(png)
    im = np.asarray(src.convert("L")) > 0 if src.mode in ("1", "L", "P") else np.asarray(src.convert("RGBA"))[..., 3] > 0
    (w, n), (e, _), _, (_, s) = coords
    H, W = shape
    xs = np.array([lon_of(x0 + j + 0.5, z) for j in range(W)])
    ys = np.array([gy(lat_of(y0 + i + 0.5, z), 0) for i in range(H)])
    cj = np.floor((xs - w) / (e - w) * im.shape[1]).astype(int)
    ci = np.floor((ys - gy(n, 0)) / (gy(s, 0) - gy(n, 0)) * im.shape[0]).astype(int)
    ok_j, ok_i = (cj >= 0) & (cj < im.shape[1]), (ci >= 0) & (ci < im.shape[0])
    out = np.zeros(shape, bool)
    sub = im[np.clip(ci, 0, im.shape[0] - 1)][:, np.clip(cj, 0, im.shape[1] - 1)]
    out[np.ix_(ok_i, ok_j)] = sub[np.ix_(ok_i, ok_j)]
    return out


def river_cells(net, names, x0, y0, shape, z):
    H, W = shape
    m = np.zeros(shape, bool)
    for st in net["stretches"]:
        if st["river"] not in names: continue
        pts = st["coords"]
        for (la, pa), (lb, pb) in zip(pts, pts[1:]):
            ax, ay, bx, by = gx(la, z) - x0, gy(pa, z) - y0, gx(lb, z) - x0, gy(pb, z) - y0
            n = max(1, int(max(abs(bx - ax), abs(by - ay)) * 2))
            for k in range(n + 1):
                j, i = int(ax + (bx - ax) * k / n), int(ay + (by - ay) * k / n)
                if 0 <= i < H and 0 <= j < W: m[i, j] = True
    return m


def bfs(passable, sources):
    """Multi-source 8-neighbour distance (cells) through passable cells; -1 where unreached."""
    H, W = passable.shape
    dist = np.full(passable.shape, -1, np.int32)
    q = deque()
    for i, j in zip(*np.nonzero(sources & passable)):
        dist[i, j] = 0; q.append((i, j))
    while q:
        i, j = q.popleft(); d = dist[i, j] + 1
        for a in (i - 1, i, i + 1):
            if a < 0 or a >= H: continue
            for b in (j - 1, j, j + 1):
                if 0 <= b < W and dist[a, b] < 0 and passable[a, b]:
                    dist[a, b] = d; q.append((a, b))
    return dist


def order(cells, key, elev):
    """0..1 order of the cells by key (unreached, key < 0, last), ties by lower ground first; evenly spread."""
    out = np.zeros(cells.shape)
    idx = np.nonzero(cells)
    if not len(idx[0]): return out
    k = key[idx].astype("float64")
    k[k < 0] = (k.max() + 1) if (k >= 0).any() else 0
    rank = np.lexsort((elev[idx], k))
    pos = np.empty(len(rank)); pos[rank] = np.arange(len(rank))
    out[idx] = pos / max(1, len(rank) - 1)
    return out


def transition(Sa, Sb, river, elev, breach=None):
    """Order of change between two states: (frac 0..1, gain mask, loss mask)."""
    both = Sa & Sb
    gain, loss = Sb & ~Sa, Sa & ~Sb
    frac = order(gain, bfs(Sb, both | (river & Sb)), elev)
    d_loss = bfs(Sa, both | (river & Sa))
    # receding: unreached patches first, then farthest from the remaining water, higher ground first
    key = np.where(d_loss >= 0, d_loss.max() + 1 - d_loss, 0)
    frac[loss] = order(loss, key, -elev)[loss]
    if breach is not None:
        cells, start_frac, dist = breach
        sel = cells & gain
        if sel.any():
            d = dist[sel].astype("float64")
            frac[sel] = start_frac + (d - d.min()) / max(1, d.max() - d.min()) * (1 - start_frac)
    return frac, gain, loss


def state_at(frac, Sa, Sb, f):
    return (Sa & Sb) | (Sb & ~Sa & (frac <= f)) | (Sa & ~Sb & (frac > f))


def iou(a, b, within):
    a, b = a & within, b & within
    return float((a & b).sum() / max(1, (a | b).sum()))


def level_at(series, t):
    ts = [p[0] for p in series]
    if t < ts[0] or t > ts[-1]: return None
    k = max(0, int(np.searchsorted(ts, t)) - 1)
    (ta, va), (tb, vb) = series[k], series[min(k + 1, len(series) - 1)]
    if tb - ta > 3: return None
    return va if tb == ta else va + (vb - va) * (t - ta) / (tb - ta)


def save(name, frac, flags):
    R = np.clip(np.round(frac * 250), 0, 250).astype(np.uint8)
    f = OUT / name
    Image.fromarray(np.dstack([R, flags.astype(np.uint8), np.zeros_like(R)]), "RGB").save(f, optimize=True)
    return f"data/floodmodel/{name}", f.stat().st_size


# ---------------------------------------------------------------- main
OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob("*.png"): old.unlink()
passes_all = json.loads((PUB / "flood_passes.json").read_text())
passes_all = passes_all if isinstance(passes_all, list) else passes_all["passes"]
net = json.loads((PUB / "river_net.json").read_text())
gauges = {g["name"]: g for g in json.loads((PUB / "rivers.json").read_text())}
result = {"note": "Flood extent between Copernicus EMS satellite passes, interpolated along the terrain: new water "
                  "advances from existing water, receding water dries farthest first. Outside the pass window the "
                  "extent is scaled by the gauge level. An estimate, not a flood simulation.", "areas": []}
total = 0
for name, cfg in AREAS.items():
    z = cfg["zoom"]
    ps = sorted([p for p in passes_all if p["aoi"] == name], key=lambda p: p["t"])
    g0 = next(p for p in ps if p["product"] == cfg["grid_from"])
    ox = [c[0] for c in g0["outline"]]; oy = [c[1] for c in g0["outline"]]
    elev, x0, y0 = dem((min(ox), min(oy), max(ox), max(oy)), z)
    H, W = elev.shape
    shape = (H, W)

    def pub(p, aoi=False):
        return PUB / p["image"].replace("data/", "", 1).replace(".png", "_aoi.png" if aoi else ".png")

    cov = [sample_mask(pub(p, True), p["coords"], x0, y0, shape, z) for p in ps]
    obs = [sample_mask(pub(p), p["coords"], x0, y0, shape, z) & c for p, c in zip(ps, cov)]
    domain = np.logical_or.reduce(cov)
    river = river_cells(net, cfg["rivers"], x0, y0, shape, z)

    def filled(k, hide=None):
        """State at pass k, bridging cells outside its outline from the nearest covering pass (earlier first)."""
        S = obs[k].copy(); known = cov[k].copy()
        for j in list(range(k - 1, -1, -1)) + list(range(k + 1, len(ps))):
            if j == hide: continue
            add = cov[j] & ~known
            S |= obs[j] & add; known |= add
        return S & domain

    S = [filled(k) for k in range(len(ps))]
    px_m = 40075016.7 / (256 * 2 ** z) * math.cos(math.radians(sum(oy) / len(oy)))
    print(f"{name}: grid {W}x{H} at z{z} (~{px_m:.0f} m cells), {len(ps)} passes")

    breach = None
    if cfg["breach"]:
        b = cfg["breach"]
        kb = next(k for k, p in enumerate(ps) if p["product"] == b["pass"])
        barrier = river_cells(net, cfg["barrier"], x0, y0, shape, z)
        barrier = barrier | np.roll(barrier, 1, 0) | np.roll(barrier, -1, 0) | np.roll(barrier, 1, 1) | np.roll(barrier, -1, 1)
        new = S[kb] & ~S[kb - 1]
        bi, bj = int(gy(b["lonlat"][1], z) - y0), int(gx(b["lonlat"][0], z) - x0)
        start = np.zeros(shape, bool)
        ii, jj = np.nonzero(S[kb] & ~barrier)
        k = int(np.argmin((ii - bi) ** 2 + (jj - bj) ** 2)); start[ii[k], jj[k]] = True
        dist = bfs(S[kb] & ~barrier, start)                 # through all of the 12 Feb water, not across the river
        cells = new & (dist >= 0) & (dist * px_m < 8000)
        start_frac = (b["t"] - ps[kb - 1]["t"]) / (ps[kb]["t"] - ps[kb - 1]["t"])
        breach = (kb, (cells, start_frac, dist))
        print(f"  breach: {cells.sum() * px_m ** 2 / 1e6:.1f} km² of new water reached from the breach "
              f"(start {math.hypot(ii[k] - bi, jj[k] - bj) * px_m:.0f} m from the point); of all new water "
              f"{new.sum() * px_m ** 2 / 1e6:.1f} km²")
        rgb = np.dstack([cells | (S[kb] & ~barrier & (dist >= 0) & ~cells) * 0, S[kb - 1], barrier]).astype(np.uint8) * 255
        Image.fromarray(rgb).save("/private/tmp/claude-501/s/999290110641/scratchpad/breach_check.png")

    area = {"aoi": name, "coords": [[lon_of(x0, z), lat_of(y0, z)], [lon_of(x0 + W, z), lat_of(y0, z)],
                                    [lon_of(x0 + W, z), lat_of(y0 + H, z)], [lon_of(x0, z), lat_of(y0 + H, z)]],
            "width": W, "height": H, "gauge": cfg["gauge"], "breach": cfg["breach"],
            "passes": [{"t": p["t"], "product": p["product"], "sensor": p["sensor"], "km2": round(float(o.sum()) * px_m ** 2 / 1e6, 1)} for p, o in zip(ps, obs)],
            "segments": [], "leaveOneOut": []}
    slug = name.split()[0].lower()

    g = gauges.get(cfg["gauge"]) if cfg["gauge"] else None
    if g:
        t1 = ps[0]["t"]
        base = min(v for t, v in g["series"] if t1 - 240 <= t <= t1)
        for kind, k in (("before", 0),):
            src = river & S[k]
            if not src.any(): src = S[k] & (elev <= np.percentile(elev[S[k]], 5))
            frac = order(S[k], bfs(S[k], src), elev)
            img, size = save(f"{slug}_{kind}.png", frac, S[k] * 1)
            total += size
            area["segments"].append({"kind": kind, "t": ps[k]["t"], "image": img, "base": base, "ref": level_at(g["series"], ps[k]["t"])})
    for k in range(len(ps) - 1):
        frac, gain, loss = transition(S[k], S[k + 1], river, elev, breach[1] if breach and breach[0] == k + 1 else None)
        img, size = save(f"{slug}_{k}.png", frac, S[k] * 1 + S[k + 1] * 2)
        total += size
        area["segments"].append({"kind": "between", "ta": ps[k]["t"], "tb": ps[k + 1]["t"], "image": img,
                                 "gain_km2": round(float(gain.sum()) * px_m ** 2 / 1e6, 1), "loss_km2": round(float(loss.sum()) * px_m ** 2 / 1e6, 1)})

    for h in range(1, len(ps) - 1):
        Sa, Sb = filled(h - 1, hide=h), filled(h + 1, hide=h)
        within = cov[h] & cov[h - 1] & cov[h + 1]
        bk = breach[1] if breach and breach[0] == h + 1 else None
        if breach and breach[0] == h:     # hiding the breach pass: the breach starts inside the merged segment
            cells, _, dist = breach[1]
            bk = (cells, (cfg["breach"]["t"] - ps[h - 1]["t"]) / (ps[h + 1]["t"] - ps[h - 1]["t"]), dist)
        frac, *_ = transition(Sa, Sb, river, elev, bk)
        f = (ps[h]["t"] - ps[h - 1]["t"]) / (ps[h + 1]["t"] - ps[h - 1]["t"])
        interp = state_at(frac, Sa, Sb, f)
        r = {"hidden": ps[h]["product"], "sensor": ps[h]["sensor"], "t": ps[h]["t"],
             "interpolated": round(iou(interp, obs[h], within), 3), "holdPrevious": round(iou(Sa, obs[h], within), 3),
             "nearestPass": round(iou(Sa if f < 0.5 else Sb, obs[h], within), 3)}
        area["leaveOneOut"].append(r)
        print(f"  leave out {ps[h]['product'][-12:]} ({ps[h]['sensor']}, f={f:.2f}): interpolated IoU {r['interpolated']:.2f} · "
              f"hold previous {r['holdPrevious']:.2f} · nearest pass {r['nearestPass']:.2f}")
    result["areas"].append(area)

(PUB / "floodmodel.json").write_text(json.dumps(result, indent=1))
print(f"images {total / 1024:.0f} KB")
