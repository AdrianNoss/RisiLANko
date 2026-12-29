#!/usr/bin/env python3
"""Zeichnet maps/erde/map.svg als Pergamentkarte.

Grundlage sind die Küsten- und Grenzlinien von Natural Earth (gemeinfrei,
https://www.naturalearthdata.com). Daraus setzt das Skript die 60 eigenen
Gebiete der Karte "Erde" zusammen (Zuordnung unten), vereinfacht die Linien
und zeichnet Meer, Wasserlinien, Gradnetz, Rahmen, Kompassrose und eine
Papierstruktur.

Benötigt: Python 3 mit shapely, numpy, pillow (pip install shapely numpy pillow).
Aufruf aus dem Repo-Wurzelverzeichnis:  python3 scripts/map/build_erde.py
Die Natural-Earth-Dateien werden beim ersten Lauf nach .cache/naturalearth geladen.

Das Skript prüft außerdem, dass Gebiete, die sich berühren, in map.json
verbunden sind, und schreibt Gebiete ohne gemeinsame Grenze als
gestrichelte Verbindung in die Grafik. labelPos in map.json wird auf einen
Punkt im Inneren des Gebiets gesetzt, wenn die alte Position außerhalb liegt.
"""
import base64
import io
import json
import math
import os
import sys
import urllib.request
from collections import defaultdict

import numpy as np
import shapely
from PIL import Image
from shapely import affinity
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import polylabel, unary_union

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MAP_DIR = os.path.join(ROOT, "maps", "erde")
CACHE = os.path.join(ROOT, ".cache", "naturalearth")
NE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson"

W, H = 2000.0, 1000.0


def project(lon, lat):
    return (lon + 180.0) / 360.0 * W, (80.0 - lat) / 160.0 * H


# --- Zuordnung Länder/Provinzen -> Gebiete ---------------------------------

COUNTRIES = {
    "nordamerika": {
        "groenland": "GRL",
        "mexiko": "MEX",
        "mittelamerika-karibik": "GTM BLZ HND SLV NIC CRI PAN CUB JAM HTI DOM PRI BHS TCA CYM VIR VGB AIA ATG KNA MSR DMA LCA VCT GRD BRB TTO ABW CUW SXM MAF BLM BMU",
    },
    "suedamerika": {
        "karibikkueste": "COL VEN GUY SUR",
        "nordanden": "ECU PER",
        "gran-chaco-pampa": "BOL PRY URY",
        "patagonien": "FLK SGS",
    },
    "europa": {
        "island": "ISL",
        "britische-inseln": "GBR IRL IMN GGY JEY",
        "skandinavien": "NOR SWE DNK FRO ALD",
        "finnland-baltikum": "FIN EST LVA LTU",
        "iberien": "ESP PRT AND GIB",
        "frankreich-benelux": "FRA BEL NLD LUX MCO",
        "mitteleuropa": "DEU POL CZE SVK HUN AUT",
        "italien-alpen": "ITA CHE LIE SMR VAT MLT",
        "balkan": "SVN HRV BIH SRB MNE ALB MKD GRC BGR ROU KOS",
        "osteuropaeische-ebene": "BLR UKR MDA",
    },
    "afrika": {
        "maghreb": "MAR DZA TUN LBY SAH",
        "sahara": "MRT MLI NER TCD",
        "nil": "EGY SDN SDS",
        "westafrika": "SEN GMB GNB GIN SLE LBR CIV BFA GHA TGO BEN NGA CPV",
        "horn-von-afrika": "ETH ERI DJI SOM SOL",
        "kongobecken": "CMR CAF GNQ GAB COG COD AGO STP",
        "grosse-seen-afrikas": "UGA KEN TZA RWA BDI",
        "suedliches-afrika": "ZMB MWI MOZ ZWE BWA NAM ZAF LSO SWZ",
        "madagaskar": "MDG COM MUS SYC",
    },
    "asien": {
        "anatolien-kaukasus": "TUR GEO ARM AZE CYP CYN",
        "arabien": "SAU YEM OMN ARE QAT BHR KWT IRQ JOR ISR PSX LBN SYR",
        "persien": "IRN AFG PAK",
        "zentralasiatische-steppe": "KAZ UZB TKM KGZ TJK",
        "indien": "IND NPL BTN BGD LKA MDV KAS",
        "gobi": "MNG",
        "nordchina-korea": "PRK KOR",
        "suedchina": "TWN HKG MAC",
        "indochina": "MMR THA LAO KHM VNM SGP",
        "japan": "JPN",
    },
    "ozeanien": {
        "sundainseln": "PHL BRN TLS",
        "neuguinea-melanesien": "PNG SLB VUT FJI NCL",
        "neuseeland": "NZL",
        "polynesien": "PYF WSM TON COK NIU ASM WLF TUV KIR",
    },
}

# Provinzen großer Länder (admin-1 nach Kürzel/Name)
PROVINCES = {
    "USA": {
        "alaska": "AK",
        "pazifikkueste": "WA OR CA NV ID UT AZ",
        "mittlerer-westen": "MT WY CO NM ND SD NE KS OK TX IA MO",
        "grosse-seen": "MN WI MI IL IN OH",
        "atlantikkueste": "ME NH VT MA RI CT NY NJ PA DE MD DC VA WV NC SC GA FL AL MS TN KY AR LA",
        "polynesien": "HI",
    },
    "CAN": {
        "kanadischer-norden": "YT",
        "arktisch": "NT NU",
        "rocky-mountains": "BC AB",
        "kanadische-praerien": "SK MB",
        "grosse-seen": "ON",
        "hudson-bay-labrador": "QC NL NB NS PE",
    },
    "BRA": {
        "amazonas": "AC RO RR AM PA AP",
        "brasilianisches-hochland": "*",
    },
    "CHN": {
        "tibet-himalaya": "XZ QH XJ GS",
        "gobi": "NM NX",
        "nordchina-korea": "HL JL LN BJ TJ HB SD SX SA HE",
        "suedchina": "*",
    },
    "AUS": {
        "australisches-outback": "WA NT SA",
        "australische-ostkueste": "*",
    },
    "IDN": {
        "neuguinea-melanesien": "Papua;Papua Barat",
        "sundainseln": "*",
    },
}

# Russland nach Längengrad des Föderationssubjekts, mit Ausnahmen
RUSSIA_FIXED = {
    "Murmansk": "finnland-baltikum",
    "Kaliningrad": "finnland-baltikum",
    "Amur": "russischer-ferner-osten",
}


def russia_territory(name, lon):
    for key, tid in RUSSIA_FIXED.items():
        if key in name:
            return tid
    if lon < 59:
        return "osteuropaeische-ebene"
    if lon < 92:
        return "westsibirien"
    if lon < 131:
        return "ostsibirien"
    return "russischer-ferner-osten"


# Länder, die nach Koordinaten geteilt werden: Liste (Bedingung, Gebiet)
def split_rule(iso, lon, lat):
    if iso == "ARG":
        return "gran-chaco-pampa" if lat > -39 else "patagonien"
    if iso == "CHL":
        return "gran-chaco-pampa" if lat > -27 else "patagonien"
    if iso == "MYS":
        return "indochina" if lon < 108 else "sundainseln"
    if iso == "ATA":
        return "westantarktis" if -150 < lon < -20 else "ostantarktis"
    return None


def load(name):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name + ".geojson")
    if not os.path.exists(path):
        print("lade", name)
        urllib.request.urlretrieve(NE_URL.format(name), path)
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


def parts(geom):
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon)]


def wrapped_dist(a, b):
    dx = abs(a[0] - b[0]) % 360
    dx = min(dx, 360 - dx)
    return math.hypot(dx, a[1] - b[1])


def main():
    with open(os.path.join(MAP_DIR, "map.json"), encoding="utf-8") as f:
        game = json.load(f)
    terr = {t["id"]: t for t in game["territories"]}
    # labelPos zurückrechnen in Grad, für die Zuordnung abgelegener Inseln
    label_deg = {tid: (t["labelPos"][0] / W * 360 - 180, 80 - t["labelPos"][1] / H * 160) for tid, t in terr.items()}

    country_map = {}
    for cont in COUNTRIES.values():
        for tid, isos in cont.items():
            for iso in isos.split():
                country_map[iso] = tid

    pieces = defaultdict(list)  # Gebiet -> Polygone in Grad

    def add(tid, geom):
        for p in parts(geom):
            c = p.representative_point()
            pos = (c.x, c.y)
            if wrapped_dist(pos, label_deg[tid]) > 38 and tid not in ("westantarktis", "ostantarktis", "russischer-ferner-osten", "polynesien"):
                # abgelegene Insel: zum nächsten Gebiet
                tid2 = min(label_deg, key=lambda k: wrapped_dist(pos, label_deg[k]))
                pieces[tid2].append(p)
            else:
                pieces[tid].append(p)

    arctic = {}
    admin1 = load("ne_50m_admin_1_states_provinces")
    by_country = defaultdict(list)
    for f in admin1:
        by_country[f["properties"]["adm0_a3"]].append(f)

    for f in admin1:
        p = f["properties"]
        iso = p["adm0_a3"]
        geom = shape(f["geometry"]).buffer(0)
        if iso == "RUS":
            c = geom.representative_point()
            lon = c.x if c.x > 0 else c.x + 360
            add(russia_territory(p["name"] or "", lon), geom)
            continue
        rules = PROVINCES.get(iso)
        if not rules:
            continue
        code = (p.get("postal") or "").strip()
        name = p.get("name") or ""
        target = None
        for tid, codes in rules.items():
            keys = [k.strip() for k in (codes.split(";") if ";" in codes else codes.split())]
            if code in keys or name in keys:
                target = tid
        if not target:
            target = next((t for t, c in rules.items() if c == "*"), None)
        if not target:
            print(f"{iso}: Provinz {name} ({code}) ohne Gebiet", file=sys.stderr)
            return 1
        if target == "arktisch":
            arctic[code] = geom
            continue
        add(target, geom)

    # Nordwest-Territorien und Nunavut: Festland zum Kanadischen Norden,
    # Inseln zu den Arktischen Inseln.
    nt_parts = parts(arctic["NT"])
    nt_main = max(nt_parts, key=lambda x: x.area)
    mb = next(shape(f["geometry"]).buffer(0) for f in by_country["CAN"] if f["properties"]["postal"] == "MB")
    for code, code_parts in (("NT", nt_parts), ("NU", parts(arctic["NU"]))):
        for part in code_parts:
            mainland = part is nt_main or (code == "NU" and (part.distance(nt_main) < 0.05 or part.distance(mb) < 0.05))
            add("kanadischer-norden" if mainland else "arktische-inseln", part)

    unknown = []
    for f in load("ne_50m_admin_0_countries"):
        p = f["properties"]
        iso = p["ADM0_A3"]
        if iso in PROVINCES or iso == "RUS":
            continue
        geom = shape(f["geometry"]).buffer(0)
        if iso in country_map:
            add(country_map[iso], geom)
            continue
        if split_rule(iso, 0, 0) is not None or iso in ("ARG", "CHL", "MYS", "ATA"):
            for part in parts(geom):
                # große Teile entlang der Grenzlinie zerschneiden
                for piece in cut(part, iso):
                    c = piece.representative_point()
                    add(split_rule(iso, c.x, c.y), piece)
            continue
        c = geom.representative_point()
        tid = min(label_deg, key=lambda k: wrapped_dist((c.x, c.y), label_deg[k]))
        unknown.append(f"{iso}->{tid}")
        add(tid, geom)
    if unknown:
        print("ohne feste Zuordnung (nächstes Gebiet):", " ".join(unknown))

    missing = [t for t in terr if not pieces[t]]
    if missing:
        print("Gebiete ohne Fläche:", missing, file=sys.stderr)
        return 1

    # Projektion, Vereinfachung, Zuschnitt
    frame = box(0, 0, W, H)
    shapes = {}
    for tid, polys in pieces.items():
        g = unary_union([projected(p) for p in polys]).buffer(1.0, resolution=2).buffer(-1.0, resolution=2)
        g = without_holes(g.intersection(frame), 400)
        g = g.simplify(0.6, preserve_topology=True)
        # Krümel entfernen, außer das Gebiet besteht nur aus Krümeln
        ps = sorted(parts(g), key=lambda x: -x.area)
        keep = [x for x in ps if x.area >= 6] or ps[:3]
        shapes[tid] = unary_union(keep)

    touching = report_adjacency(game, shapes)
    fix_labels(game, shapes)
    with open(os.path.join(MAP_DIR, "map.json"), "w", encoding="utf-8") as f:
        json.dump(game, f, ensure_ascii=False, indent=2)
        f.write("\n")

    svg = render(game, shapes, touching)
    with open(os.path.join(MAP_DIR, "map.svg"), "w", encoding="utf-8") as f:
        f.write(svg)
    print(f"map.svg geschrieben ({len(svg) // 1024} KB)")
    return 0


def without_holes(geom, min_area):
    """Entfernt kleine Löcher (Ritzen zwischen Ländern), große Binnenmeere bleiben."""
    out = []
    for p in parts(geom):
        holes = [r for r in p.interiors if Polygon(r).area >= min_area]
        out.append(Polygon(p.exterior, holes))
    return unary_union(out)


def cut(poly, iso):
    """Schneidet ein Polygon an den Grenzlinien der Teilungsregel."""
    if iso == "ARG":
        boxes = [box(-180, -39, 180, 90), box(-180, -90, 180, -39)]
    elif iso == "CHL":
        boxes = [box(-180, -27, 180, 90), box(-180, -90, 180, -27)]
    elif iso == "MYS":
        boxes = [box(-180, -90, 108, 90), box(108, -90, 180, 90)]
    else:  # ATA
        boxes = [box(-150, -90, -20, 90), box(-180, -90, -150, 90), box(-20, -90, 180, 90)]
    out = []
    for b in boxes:
        out.extend(p for p in parts(poly.intersection(b)) if not p.is_empty and p.area > 0)
    return out


def projected(poly):
    def tf(x, y, z=None):
        return ((np.asarray(x) + 180.0) / 360.0 * W, (80.0 - np.asarray(y)) / 160.0 * H)

    return shapely.transform(poly, lambda c: np.column_stack(((c[:, 0] + 180.0) / 360.0 * W, (80.0 - c[:, 1]) / 160.0 * H)))


def shared_length(a, b):
    inter = a.buffer(1.0).intersection(b.buffer(1.0))
    if inter.is_empty:
        return 0.0
    return max(inter.length / 2 - 2, 0.0)


def report_adjacency(game, shapes):
    links = {frozenset((l["a"], l["b"])) for l in game["links"]}
    ids = list(shapes)
    touching = set()
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            if shapes[a].distance(shapes[b]) > 1.5:
                continue
            length = shared_length(shapes[a], shapes[b])
            if length >= 12:
                touching.add(frozenset((a, b)))
                if frozenset((a, b)) not in links:
                    print(f"WARNUNG: {a} und {b} grenzen aneinander ({length:.0f} px), sind aber nicht verbunden")
    return touching


def fix_labels(game, shapes):
    for t in game["territories"]:
        g = shapes[t["id"]]
        if t["id"] in LABEL_DEG:
            x, y = project(*LABEL_DEG[t["id"]])
            t["labelPos"] = [round(x), round(y)]
            if not g.buffer(2).contains(Point(x, y)):
                print(f"WARNUNG: feste Marke von {t['id']} liegt außerhalb des Gebiets")
            continue
        x, y = t["labelPos"]
        biggest = max(parts(g), key=lambda p: p.area)
        inner = biggest.buffer(-16)
        if not inner.is_empty and inner.contains(Point(x, y)):
            continue
        if t["id"] == "polynesien":
            continue
        p = polylabel(biggest, tolerance=0.5)
        t["labelPos"] = [round(p.x), round(p.y)]
        print(f"labelPos {t['id']}: ({x},{y}) -> {t['labelPos']}")


# Feste Positionen für Armee-Marken (Grad), wo die Mitte der Fläche ungünstig ist
LABEL_DEG = {
    "britische-inseln": (-2.0, 53.0),
    "skandinavien": (14.5, 62.5),
    "finnland-baltikum": (26.5, 62.5),
    "frankreich-benelux": (2.0, 46.8),
    "mitteleuropa": (16.5, 51.5),
    "italien-alpen": (13.5, 42.3),
    "balkan": (23.0, 43.5),
    "iberien": (-4.0, 40.0),
    "osteuropaeische-ebene": (38.0, 54.0),
    "anatolien-kaukasus": (34.0, 39.0),
    "russischer-ferner-osten": (150.0, 64.0),
    "arktische-inseln": (-100.0, 72.5),
    "westantarktis": (-100.0, -77.5),
    "ostantarktis": (70.0, -75.0),
}

# Versatz der Namen gegenüber der Marke (Standard: darunter)
NAME_OFFSET = {
    "frankreich-benelux": (-20, 5),
    "italien-alpen": (4, 32),
    "britische-inseln": (-20, 5),
    "skandinavien": (-30, -22),
    "finnland-baltikum": (14, -22),
    "mitteleuropa": (0, -21),
    "balkan": (20, -14),
    "iberien": (-34, 30),
    "anatolien-kaukasus": (6, 30),
    "osteuropaeische-ebene": (0, 30),
    "island": (0, 30),
    "westantarktis": (0, -22),
    "ostantarktis": (0, -22),
    "russischer-ferner-osten": (0, 30),
}


# --- Zeichnen ----------------------------------------------------------------

TINTS = {
    "nordamerika": "#d8bd6a",
    "suedamerika": "#d98c86",
    "europa": "#8fb0d3",
    "afrika": "#e2a35e",
    "asien": "#a3c48c",
    "ozeanien": "#b897c9",
    "antarktis": "#dcdcd4",
}


def path_d(geom):
    out = []
    for p in parts(geom):
        for ring in [p.exterior, *p.interiors]:
            pts = list(ring.coords)
            if len(pts) < 3:
                continue
            out.append("M" + " ".join(f"{x:.1f},{y:.1f}" for x, y in pts[:-1]) + "Z")
    return "".join(out)


def line_d(geom):
    out = []
    lines = []
    if isinstance(geom, LineString):
        lines = [geom]
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            if isinstance(g, LineString):
                lines.append(g)
            elif isinstance(g, MultiLineString):
                lines.extend(g.geoms)
    for ln in lines:
        pts = list(ln.coords)
        if len(pts) >= 2:
            out.append("M" + " ".join(f"{x:.1f},{y:.1f}" for x, y in pts))
    return "".join(out)


def texture():
    rng = np.random.default_rng(7)
    w, h = 1000, 500
    acc = np.zeros((h, w))
    for scale, weight in ((4, 0.35), (16, 0.25), (64, 0.2), (250, 0.12), (1000, 0.08)):
        small = rng.random((max(2, h * scale // 1000), max(2, w * scale // 1000)))
        img = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        acc += weight * (np.asarray(img) / 255.0)
    acc = (acc - acc.min()) / (acc.max() - acc.min())
    yy, xx = np.mgrid[0:h, 0:w]
    vign = ((xx / w - 0.5) ** 2 * 1.4 + (yy / h - 0.5) ** 2 * 2.2) ** 1.2
    shade = 1.0 - 0.12 * acc - 0.3 * vign
    shade = np.clip(shade, 0.55, 1.0)
    rgb = np.stack([shade * 1.0, shade * 0.965, shade * 0.9], axis=-1)
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=72, optimize=True)
    return base64.b64encode(buf.getvalue()).decode()


def compass(cx, cy, r):
    parts_ = [f'<g class="compass" transform="translate({cx},{cy})">']
    parts_.append(f'<circle r="{r * 0.72:.0f}" class="ink-thin"/><circle r="{r * 0.66:.0f}" class="ink-thin"/>')
    for i in range(16):
        a = i * math.pi / 8
        x1, y1 = math.sin(a) * r * 0.66, -math.cos(a) * r * 0.66
        x2, y2 = math.sin(a) * r * 0.72, -math.cos(a) * r * 0.72
        parts_.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" class="ink-thin"/>')
    for i, length in enumerate((1.0, 0.55, 1.0, 0.55, 1.0, 0.55, 1.0, 0.55)):
        a = i * math.pi / 4
        tip = (math.sin(a) * r * length, -math.cos(a) * r * length)
        w = r * (0.12 if length == 1.0 else 0.09)
        left = (math.sin(a - math.pi / 2) * w, -math.cos(a - math.pi / 2) * w)
        right = (-left[0], -left[1])
        parts_.append(f'<path d="M0,0L{left[0]:.1f},{left[1]:.1f}L{tip[0]:.1f},{tip[1]:.1f}Z" class="rose-dark"/>')
        parts_.append(f'<path d="M0,0L{right[0]:.1f},{right[1]:.1f}L{tip[0]:.1f},{tip[1]:.1f}Z" class="rose-light"/>')
    parts_.append(f'<text y="{-r - 8:.0f}" class="rose-n">N</text>')
    parts_.append("</g>")
    return "".join(parts_)


def render(game, shapes, touching):
    cont = {t["id"]: t["continent"] for t in game["territories"]}
    names = {t["id"]: t["name"] for t in game["territories"]}
    label = {t["id"]: t["labelPos"] for t in game["territories"]}
    land = without_holes(unary_union([g.buffer(0.8, resolution=2) for g in shapes.values()]).buffer(-0.8, resolution=2), 400)

    # Wasserlinien entlang der Küste
    frame = box(0, 0, W, H)
    waterlines = []
    for d, op in ((5, 0.55), (11, 0.35), (19, 0.2)):
        ring = land.buffer(d, resolution=6).simplify(0.8).intersection(frame)
        waterlines.append((line_d(ring.boundary if hasattr(ring, "boundary") else ring), op))

    # Kontinentgrenzen über Land
    cont_lines = []
    by_cont = defaultdict(list)
    for tid, g in shapes.items():
        by_cont[cont[tid]].append(g)
    unions = {c: unary_union(gs) for c, gs in by_cont.items()}
    seen = set()
    for a, ga in unions.items():
        for b, gb in unions.items():
            if a >= b or (a, b) in seen:
                continue
            seen.add((a, b))
            inter = ga.boundary.intersection(gb.buffer(0.8))
            if not inter.is_empty and inter.length > 4:
                cont_lines.append(line_d(inter))

    # Verbindungen ohne gemeinsame Grenze
    links = []
    for l in game["links"]:
        if frozenset((l["a"], l["b"])) in touching:
            continue
        a, b = label[l["a"]], label[l["b"]]
        if abs(b[0] - a[0]) > W / 2:
            left, right = (a, b) if a[0] < b[0] else (b, a)
            span = left[0] + (W - right[0])
            y_edge = left[1] + (right[1] - left[1]) * left[0] / span
            links.append(f'<path class="route" d="M{left[0]},{left[1]}L0,{y_edge:.1f}M{right[0]},{right[1]}L{W:g},{y_edge:.1f}"/>')
        else:
            links.append(f'<path class="route" d="M{a[0]},{a[1]}L{b[0]},{b[1]}"/>')

    grat = []
    for lon in range(-150, 180, 30):
        x, _ = project(lon, 0)
        grat.append(f"M{x:.1f},0V{H:g}")
    for lat in (60, 30, 0, -30, -60):
        _, y = project(0, lat)
        grat.append(f"M0,{y:.1f}H{W:g}")

    out = []
    out.append('<?xml version="1.0" encoding="UTF-8"?>\n')
    out.append("<!-- Pergamentkarte \"Erde\", erzeugt mit scripts/map/build_erde.py aus Natural-Earth-Daten (gemeinfrei). Nicht von Hand bearbeiten. -->\n")
    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:g} {H:g}" width="{W:g}" height="{H:g}">\n')
    out.append(
        "<style>"
        ".sea{fill:#c5cbb6}"
        ".grat{fill:none;stroke:#5b6a66;stroke-width:0.8;stroke-dasharray:2 6;opacity:.45}"
        ".wl{fill:none;stroke:#4f6266;stroke-width:1}"
        ".territory{stroke:#4a3826;stroke-width:1.1;stroke-linejoin:round}"
        ".coast{fill:none;stroke:#2e2115;stroke-width:2;stroke-linejoin:round}"
        ".cont{fill:none;stroke:#2e2115;stroke-width:2.2;stroke-dasharray:7 4;stroke-linecap:round}"
        ".route{fill:none;stroke:#3a4c55;stroke-width:2;stroke-dasharray:3 7;stroke-linecap:round}"
        ".marker{fill-opacity:.35;stroke-dasharray:4 4}"
        ".paper{mix-blend-mode:multiply;pointer-events:none}"
        ".frame{fill:none;stroke:#2e2115}"
        ".legend-box{fill:#efe3c6;stroke:#2e2115;stroke-width:2.5}.legend-inner{fill:none;stroke:#2e2115;stroke-width:1}"
        ".legend-swatch{stroke:#2e2115;stroke-width:1.2}"
        ".legend-title{font-family:Georgia,'Palatino Linotype',serif;font-size:19px;font-variant:small-caps;fill:#2e2115;text-anchor:middle;font-weight:bold}"
        ".legend-text{font-family:Georgia,'Palatino Linotype',serif;font-size:16px;fill:#2e2115}"
        ".ink-thin{fill:none;stroke:#3b2c1c;stroke-width:1.2}"
        ".rose-dark{fill:#3b2c1c}.rose-light{fill:#efe3c6;stroke:#3b2c1c;stroke-width:1}"
        ".rose-n{font-family:Georgia,'Palatino Linotype',serif;font-size:22px;fill:#3b2c1c;text-anchor:middle;font-weight:bold}"
        ".name{font-family:Georgia,'Palatino Linotype',serif;font-size:14px;font-style:italic;fill:#2e2115;text-anchor:middle;"
        "stroke:#efe3c6;stroke-width:3px;stroke-opacity:.6;paint-order:stroke;pointer-events:none}"
        "</style>\n"
    )
    out.append(f'<rect class="sea" width="{W:g}" height="{H:g}"/>\n')
    out.append(f'<path class="grat" d="{"".join(grat)}"/>\n')
    out.append('<g id="waterlines">')
    for d, op in waterlines:
        out.append(f'<path class="wl" opacity="{op}" d="{d}"/>')
    out.append("</g>\n")
    out.append(f'<g id="routes">{"".join(links)}</g>\n')
    out.append('<g id="territories">\n')
    for t in game["territories"]:
        tid = t["id"]
        g = shapes[tid]
        extra = ""
        if tid == "polynesien":
            x, y = label[tid]
            extra = f'<ellipse class="marker" cx="{x}" cy="{y}" rx="70" ry="52"/>'
        out.append(f'<g id="{t["svgId"]}" class="territory" data-continent="{t["continent"]}" fill="{TINTS[t["continent"]]}">{extra}<path d="{path_d(g)}"/></g>\n')
    out.append("</g>\n")
    out.append(f'<path class="coast" d="{path_d(land)}" pointer-events="none"/>\n')
    out.append(f'<path class="cont" d="{"".join(cont_lines)}" pointer-events="none"/>\n')
    out.append(f'<image class="paper" href="data:image/jpeg;base64,{texture()}" x="0" y="0" width="{W:g}" height="{H:g}" preserveAspectRatio="none"/>\n')
    out.append(compass(850, 800, 62) + "\n")
    out.append(legend(game, 36, 733))
    out.append('<g id="names">')
    for tid in names:
        x, y = label[tid]
        dx, dy = NAME_OFFSET.get(tid, (0, 32))
        anchor = ' style="text-anchor:end"' if dx <= -18 else ' style="text-anchor:start"' if dx >= 18 else ""
        out.append(f'<text class="name" x="{x + dx}" y="{y + dy}"{anchor}>{escape(names[tid])}</text>')
    out.append("</g>\n")
    out.append(f'<rect class="frame" x="4" y="4" width="{W - 8:g}" height="{H - 8:g}" stroke-width="5"/>')
    out.append(f'<rect class="frame" x="13" y="13" width="{W - 26:g}" height="{H - 26:g}" stroke-width="1.2"/>\n')
    out.append("</svg>\n")
    return "".join(out)


def legend(game, x, y):
    """Kartusche mit Kontinentfarben und Bonus."""
    rows = game["continents"]
    w, line = 250, 25
    hgt = 58 + line * len(rows)  # unten so viel Luft wie links neben den Farbfeldern
    out = [f'<g id="legend" transform="translate({x},{y})" pointer-events="none">']
    out.append(f'<rect width="{w}" height="{hgt}" class="legend-box"/>')
    out.append(f'<rect x="5" y="5" width="{w - 10}" height="{hgt - 10}" class="legend-inner"/>')
    out.append(f'<text x="{w / 2}" y="31" class="legend-title">Kontinente</text>')
    for i, c in enumerate(rows):
        ry = 48 + i * line
        out.append(f'<rect x="18" y="{ry}" width="26" height="17" fill="{TINTS.get(c["id"], "#ccc")}" class="legend-swatch"/>')
        out.append(f'<text x="54" y="{ry + 14}" class="legend-text">{escape(c["name"])}</text>')
        out.append(f'<text x="{w - 18}" y="{ry + 14}" class="legend-text" style="text-anchor:end">+{c["bonus"]}</text>')
    out.append("</g>\n")
    return "".join(out)


def escape(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


if __name__ == "__main__":
    sys.exit(main())
