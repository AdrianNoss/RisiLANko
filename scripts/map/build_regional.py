#!/usr/bin/env python3
"""Zeichnet die Karten "Deutschland" und "Saarland" als Pergamentkarten.

Grundlage:
- Landkreise, Bundesländer und Gemeinden aus den Overture Maps
  (Thema divisions, Daten von OpenStreetMap, ODbL: "© OpenStreetMap-Mitwirkende,
  Overture Maps Foundation"), für das Saarland auch Flüsse und Seen
  (Thema base/water).
- Nachbarländer, Meere, Flüsse und Seen rund um Deutschland aus
  Natural Earth (gemeinfrei).

Die Einteilung (welche Kreise/Gemeinden ein Gebiet bilden, Regionen,
Missionen) steht in regional_data.py. Das Skript schreibt map.json und
map.svg: Gebiete, Regionen mit Bonus, Nachbarschaften aus den gemeinsamen
Grenzen, Kartenmissionen und die Grafik im Stil der Karte "Erde".

Benötigt: Python 3 mit shapely, numpy, pillow, pyarrow, fsspec, aiohttp
  pip install shapely numpy pillow pyarrow fsspec aiohttp
Aufruf aus dem Repo-Wurzelverzeichnis:
  python3 scripts/map/build_regional.py            # beide Karten
  python3 scripts/map/build_regional.py saarland   # nur eine
Die Rohdaten landen beim ersten Lauf in .cache/ (Overture: einige Minuten).
"""
import json
import math
import os
import re
import sys
import urllib.request
from collections import defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, shape
from shapely.ops import polylabel, unary_union

sys.path.insert(0, os.path.dirname(__file__))
from build_erde import compass, escape, line_d, load, parts, path_d, texture, without_holes  # noqa: E402
import regional_data as data  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CACHE = os.path.join(ROOT, ".cache", "overture")
OVERTURE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
W, H = 2000.0, 1000.0

TINTS_DE = {
    "kueste": "#8fb0d3",
    "niedersachsen": "#a3c48c",
    "nrw": "#d98c86",
    "suedwesten": "#d8bd6a",
    "baden-wuerttemberg": "#b897c9",
    "bayern": "#86bdb0",
    "brandenburg": "#e2a35e",
    "sachsen": "#c9a27e",
    "mitteldeutschland": "#bcc27a",
}
TINTS_SL = {
    "saarbruecken": "#d98c86",
    "saarlouis": "#8fb0d3",
    "merzig-wadern": "#a3c48c",
    "neunkirchen": "#d8bd6a",
    "saarpfalz": "#b897c9",
    "st-wendel": "#e2a35e",
}


# --- Rohdaten -----------------------------------------------------------------

def overture_release():
    xml = urllib.request.urlopen(OVERTURE + "?list-type=2&prefix=release/&delimiter=/").read().decode()
    return sorted(re.findall(r"<Prefix>release/([^<]+)/</Prefix>", xml))[-1]


def overture_fetch(kind, bbox, keep, out):
    """Liest aus den Overture-Parquet-Dateien nur die Zeilengruppen im Rahmen."""
    import fsspec
    import pyarrow as pa
    import pyarrow.parquet as pq

    rel = overture_release()
    print("lade Overture", rel, kind)
    prefix = f"release/{rel}/{kind}/".replace("=", "%3D")
    xml = urllib.request.urlopen(OVERTURE + "?list-type=2&prefix=" + prefix).read().decode()
    fs = fsspec.filesystem("https")
    tables = []
    for key in re.findall(r"<Key>([^<]*)</Key>", xml):
        with fs.open(OVERTURE + key, block_size=2**20) as fh:
            pf = pq.ParquetFile(fh)
            md = pf.metadata
            ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
            for g in range(md.num_row_groups):
                rg = md.row_group(g)
                st = lambda n: rg.column(ix[n]).statistics  # noqa: E731
                if st("bbox.xmin").min > bbox[2] or st("bbox.xmax").max < bbox[0] or st("bbox.ymin").min > bbox[3] or st("bbox.ymax").max < bbox[1]:
                    continue
                t = keep(pf.read_row_group(g))
                if t.num_rows:
                    tables.append(t)
    os.makedirs(CACHE, exist_ok=True)
    pq.write_table(pa.concat_tables(tables), out)


def divisions():
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    path = os.path.join(CACHE, "de-divisions.parquet")
    if not os.path.exists(path):
        def keep(t):
            t = t.filter(pc.equal(t["country"], "DE"))
            admin = pc.is_in(t["subtype"], value_set=pa.array(["county", "region", "country"]))
            sl = pc.and_(pc.equal(t["subtype"], "locality"), pc.equal(t["region"], "DE-SL"))
            return t.filter(pc.or_(admin, sl)).select(["subtype", "class", "names", "region", "geometry"])

        overture_fetch("theme=divisions/type=division_area", (5.8, 47.2, 15.1, 55.1), keep, path)
    rows = pq.read_table(path).to_pylist()
    for r in rows:
        r["name"] = (r["names"] or {}).get("primary") or ""
        r["geom"] = shapely.from_wkb(r["geometry"]).buffer(0)
    return [r for r in rows if r["class"] == "land"]


def saar_water():
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    path = os.path.join(CACHE, "sl-water.parquet")
    bb = (6.3, 49.05, 7.45, 49.7)
    if not os.path.exists(path):
        def keep(t):
            b = t["bbox"]
            m = pc.and_(
                pc.and_(pc.less_equal(pc.struct_field(b, "xmin"), bb[2]), pc.greater_equal(pc.struct_field(b, "xmax"), bb[0])),
                pc.and_(pc.less_equal(pc.struct_field(b, "ymin"), bb[3]), pc.greater_equal(pc.struct_field(b, "ymax"), bb[1])),
            )
            m = pc.and_(m, pc.is_in(t["class"], value_set=pa.array(["river", "lake", "reservoir"])))
            return t.filter(m).select(["subtype", "class", "names", "geometry"])

        overture_fetch("theme=base/type=water", bb, keep, path)
    rows = pq.read_table(path).to_pylist()
    for r in rows:
        r["name"] = (r["names"] or {}).get("primary") or ""
        r["geom"] = shapely.from_wkb(r["geometry"])
    return rows


def ne(name):
    return [(f["properties"], shape(f["geometry"]).buffer(0) if f["geometry"]["type"].endswith("Polygon") else shape(f["geometry"])) for f in load(name)]


# --- Projektion -----------------------------------------------------------------

class Proj:
    """Plattkarte mit Breitenkorrektur, eingepasst in einen Rahmen."""

    def __init__(self, bounds, height, cx, cy):
        lon0, lat0, lon1, lat1 = bounds
        self.k = math.cos(math.radians((lat0 + lat1) / 2))
        self.s = height / (lat1 - lat0)
        self.ox = cx - (lon0 + lon1) / 2 * self.k * self.s
        self.oy = cy + (lat0 + lat1) / 2 * self.s

    def pt(self, lon, lat):
        return lon * self.k * self.s + self.ox, self.oy - lat * self.s

    def geom(self, g):
        return shapely.transform(g, lambda c: np.column_stack((c[:, 0] * self.k * self.s + self.ox, self.oy - c[:, 1] * self.s)))

    def lonlat(self, x, y):
        return (x - self.ox) / (self.k * self.s), (self.oy - y) / self.s


# --- Gebiete --------------------------------------------------------------------

def members(spec):
    return [m.strip() for m in spec.split(";") if m.strip()]


def assign(rows, terr, kind):
    """Ordnet Kreise/Gemeinden den Gebieten zu; jeder Eintrag genau einmal."""
    pieces = defaultdict(list)
    used = defaultdict(list)
    whole = set()
    for tid, spec in terr.items():
        for m in members(spec):
            if m.startswith("region:"):
                code = m[7:]
                hit = [r for r in rows if r["subtype"] == "region" and r["region"] == code]
                whole.add(code)
            else:
                names = {m, "Landkreis " + m, "Kreis " + m}
                hit = [r for r in rows if r["subtype"] == kind and r["name"] in names]
                if kind == "locality":
                    hit = [r for r in hit if r["region"] == "DE-SL"]
                    hit = sorted(hit, key=lambda r: -r["geom"].area)[:1]
            if not hit:
                raise SystemExit(f"{tid}: '{m}' nicht gefunden")
            for r in hit:
                used[id(r)].append(tid)
                pieces[tid].append(r["geom"])
    dup = [(r["name"], used[id(r)]) for r in rows if len(used.get(id(r), [])) > 1]
    if dup:
        raise SystemExit(f"doppelt zugeordnet: {dup}")
    if kind == "county":
        free = sorted({r["name"] for r in rows if r["subtype"] == kind and r["region"] not in whole and id(r) not in used})
        if free:
            raise SystemExit(f"ohne Gebiet: {free}")
    return pieces, used


def territory_shapes(pieces, proj, tol=0.5, crumbs=4.0):
    shapes = {}
    for tid, polys in pieces.items():
        g = proj.geom(unary_union(polys)).buffer(0.6, resolution=2).buffer(-0.6, resolution=2)
        g = without_holes(g, 30).simplify(tol, preserve_topology=True)
        ps = sorted(parts(g), key=lambda x: -x.area)
        keep = [x for x in ps if x.area >= crumbs] or ps[:1]
        shapes[tid] = unary_union(keep)
    return shapes


def shared_length(a, b):
    inter = a.buffer(1.0).intersection(b.buffer(1.0))
    return 0.0 if inter.is_empty else max(inter.length / 2 - 2, 0.0)


def adjacency(shapes, min_len):
    ids = list(shapes)
    links = []
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            if shapes[a].distance(shapes[b]) > 1.5:
                continue
            length = shared_length(shapes[a], shapes[b])
            if length >= min_len:
                links.append((a, b))
            elif length > 0:
                print(f"  Berührung zu kurz, keine Verbindung: {a} – {b} ({length:.1f} px)")
    return links


def bonuses(terr_cont, links):
    n = defaultdict(int)
    border = defaultdict(set)
    for tid, c in terr_cont.items():
        n[c] += 1
    for a, b in links:
        if terr_cont[a] != terr_cont[b]:
            border[terr_cont[a]].add(a)
            border[terr_cont[b]].add(b)
    out = {}
    for c in n:
        out[c] = max(1, int(0.4 * n[c] + 0.35 * len(border[c]) - 0.5 + 0.5))
        print(f"  Region {c}: {n[c]} Gebiete, {len(border[c])} an der Grenze -> Bonus {out[c]}")
    return out


def label_pos(g, fixed=None):
    if fixed is not None:
        return [round(fixed[0]), round(fixed[1])]
    biggest = max(parts(g), key=lambda p: p.area)
    p = polylabel(biggest, tolerance=0.5)
    return [round(p.x), round(p.y)]


def mission_text(name, ids, names, lang):
    items = [names[t] for t in ids]
    if lang == "en":
        return f"{name}: hold {', '.join(items[:-1])} and {items[-1]} at the same time."
    return f"{name}: Halte {', '.join(items[:-1])} und {items[-1]} gleichzeitig."


# --- Zeichnen -------------------------------------------------------------------

STYLE = (
    "<style>"
    ".sea{fill:#c5cbb6}"
    ".abroad{fill:#e1d6b9;stroke:#6b5a44;stroke-width:1;stroke-dasharray:5 3}"
    ".abroad-de{fill:#d9ceaf;stroke:#6b5a44;stroke-width:1}"
    ".lake{fill:#c5cbb6;stroke:#4f6266;stroke-width:.8}"
    ".river{fill:none;stroke:#4f6a77;stroke-linecap:round;stroke-linejoin:round;opacity:.75}"
    ".wl{fill:none;stroke:#4f6266;stroke-width:1}"
    ".territory{stroke:#4a3826;stroke-width:1.1;stroke-linejoin:round}"
    ".coast{fill:none;stroke:#2e2115;stroke-width:2;stroke-linejoin:round}"
    ".cont{fill:none;stroke:#2e2115;stroke-width:2.2;stroke-dasharray:7 4;stroke-linecap:round}"
    ".paper{mix-blend-mode:multiply;pointer-events:none}"
    ".frame{fill:none;stroke:#2e2115}"
    ".legend-box{fill:#efe3c6;stroke:#2e2115;stroke-width:2.5}.legend-inner{fill:none;stroke:#2e2115;stroke-width:1}"
    ".legend-swatch{stroke:#2e2115;stroke-width:1.2}"
    ".legend-title{font-family:Georgia,'Palatino Linotype',serif;font-size:19px;font-variant:small-caps;fill:#2e2115;text-anchor:middle;font-weight:bold}"
    ".legend-text{font-family:Georgia,'Palatino Linotype',serif;font-size:16px;fill:#2e2115}"
    ".title{font-family:Georgia,'Palatino Linotype',serif;font-size:40px;font-variant:small-caps;letter-spacing:3px;fill:#2e2115;text-anchor:middle;font-weight:bold}"
    ".ink-thin{fill:none;stroke:#3b2c1c;stroke-width:1.2}"
    ".rose-dark{fill:#3b2c1c}.rose-light{fill:#efe3c6;stroke:#3b2c1c;stroke-width:1}"
    ".rose-n{font-family:Georgia,'Palatino Linotype',serif;font-size:22px;fill:#3b2c1c;text-anchor:middle;font-weight:bold}"
    ".foreign{font-family:Georgia,'Palatino Linotype',serif;font-size:22px;font-variant:small-caps;letter-spacing:4px;fill:#5a4a36;opacity:.75;text-anchor:middle;pointer-events:none}"
    ".seaname{font-family:Georgia,'Palatino Linotype',serif;font-size:24px;font-style:italic;letter-spacing:5px;fill:#3e5358;opacity:.8;text-anchor:middle;pointer-events:none}"
    ".village{fill:#2e2115;stroke:#efe3c6;stroke-width:1.5}.village-home{fill:#8a1c1c;stroke:#efe3c6;stroke-width:2}"
    ".vname{font-family:Georgia,'Palatino Linotype',serif;font-size:15px;font-weight:bold;fill:#24190e;"
    "stroke:#f4ead2;stroke-width:4px;stroke-linejoin:round;paint-order:stroke;pointer-events:none}"
    ".vname-home{font-size:19px;fill:#8a1c1c}"
    ".umland{font-family:Georgia,'Palatino Linotype',serif;font-size:12px;font-style:italic;fill:#5a4a36;opacity:.7;text-anchor:middle;pointer-events:none}"
    ".name{font-family:Georgia,'Palatino Linotype',serif;font-size:13px;font-style:italic;fill:#2e2115;text-anchor:middle;"
    "stroke:#efe3c6;stroke-width:3px;stroke-opacity:.7;paint-order:stroke;pointer-events:none}"
    "</style>\n"
)


def wrap(name):
    """Lange Namen auf zwei Zeilen."""
    if len(name) <= 15:
        return [name]
    if " und " in name:
        i = name.index(" und ")
        return [name[:i], name[i + 1 :]]
    if " " in name:
        mid = len(name) / 2
        i = min((i for i, ch in enumerate(name) if ch == " "), key=lambda i: abs(i - mid))
        return [name[:i], name[i + 1 :]]
    if "-" in name:
        i = name.index("-")
        return [name[: i + 1], name[i + 1 :]]
    return [name]


def name_text(x, y, name, en):
    """Gebietsname unter der Armee-Marke; data-en trägt die englischen Zeilen."""
    lines = wrap(name)
    data_en = f' data-en="{escape("|".join(wrap(en)))}"' if en != name else ""
    if len(lines) == 1:
        return f'<text class="name" x="{x}" y="{y}"{data_en}>{escape(name)}</text>'
    spans = "".join(f'<tspan x="{x}" dy="{0 if i == 0 else 14}">{escape(l)}</tspan>' for i, l in enumerate(lines))
    return f'<text class="name" x="{x}" y="{y}"{data_en}>{spans}</text>'


def legend(conts, tints, x, y):
    w, line = 26 + 28 + 18 + 40 + max(len(c["name"]) for c in conts) * 8.6, 25
    w = max(250, round(w))
    hgt = 58 + line * len(conts)  # unten so viel Luft wie links neben den Farbfeldern
    out = [f'<g id="legend" transform="translate({x},{y - hgt})" pointer-events="none">']
    out.append(f'<rect width="{w}" height="{hgt}" class="legend-box"/>')
    out.append(f'<rect x="5" y="5" width="{w - 10}" height="{hgt - 10}" class="legend-inner"/>')
    out.append(f'<text x="{w / 2}" y="31" class="legend-title">Regionen</text>')
    for i, c in enumerate(conts):
        ry = 48 + i * line
        out.append(f'<rect x="18" y="{ry}" width="26" height="17" fill="{tints[c["id"]]}" class="legend-swatch"/>')
        out.append(f'<text x="54" y="{ry + 14}" class="legend-text">{escape(c["name"])}</text>')
        out.append(f'<text x="{w - 18}" y="{ry + 14}" class="legend-text" style="text-anchor:end">+{c["bonus"]}</text>')
    out.append("</g>\n")
    return "".join(out)


def title(x, y, de, en):
    w = max(len(de), len(en)) * 27 + 60
    x = max(x, 36 + w / 2)  # lange Titel nicht über den linken Kartenrand schieben
    return (
        f'<g id="title" transform="translate({x},{y})" pointer-events="none">'
        f'<rect x="{-w / 2}" y="-38" width="{w}" height="62" class="legend-box"/>'
        f'<rect x="{-w / 2 + 5}" y="-33" width="{w - 10}" height="52" class="legend-inner"/>'
        f'<text class="title" y="8" data-en="{escape(en)}">{escape(de)}</text></g>\n'
    )


def lines_of(geom):
    if isinstance(geom, LineString):
        return [geom]
    if isinstance(geom, MultiLineString):
        return list(geom.geoms)
    out = []
    for g in getattr(geom, "geoms", []):
        out.extend(lines_of(g))
    return out


def render(game, shapes, links, tints, background, overlay, labels, title_svg, legend_pos, compass_pos, map_note, names_svg=None):
    cont = {t["id"]: t["continent"] for t in game["territories"]}
    frame = box(0, 0, W, H)
    land = without_holes(unary_union([g.buffer(0.8, resolution=2) for g in shapes.values()]).buffer(-0.8, resolution=2), 30)

    by_cont = defaultdict(list)
    for tid, g in shapes.items():
        by_cont[cont[tid]].append(g)
    unions = {c: unary_union(gs) for c, gs in by_cont.items()}
    cont_lines = []
    ids = sorted(unions)
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            inter = unions[a].boundary.intersection(unions[b].buffer(0.8))
            if not inter.is_empty and inter.length > 4:
                cont_lines.append(line_d(inter))

    out = ['<?xml version="1.0" encoding="UTF-8"?>\n', f"<!-- {map_note} Nicht von Hand bearbeiten. -->\n"]
    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:g} {H:g}" width="{W:g}" height="{H:g}">\n')
    out.append(STYLE)
    out.append(background)
    out.append('<g id="territories">\n')
    for t in game["territories"]:
        out.append(f'<g id="{t["svgId"]}" class="territory" data-continent="{t["continent"]}" fill="{tints[t["continent"]]}"><path d="{path_d(shapes[t["id"]])}"/></g>\n')
    out.append("</g>\n")
    out.append(overlay)
    out.append(f'<path class="coast" d="{path_d(land.intersection(frame))}" pointer-events="none"/>\n')
    out.append(f'<path class="cont" d="{"".join(cont_lines)}" pointer-events="none"/>\n')
    out.append(f'<image class="paper" href="data:image/jpeg;base64,{texture()}" x="0" y="0" width="{W:g}" height="{H:g}" preserveAspectRatio="none"/>\n')
    out.append(labels)
    out.append(compass(*compass_pos, 58) + "\n")
    out.append(title_svg)
    out.append(legend(game["continents"], tints, *legend_pos))
    if names_svg is not None:
        out.append(names_svg)
    else:
        out.append('<g id="names">')
        for t in game["territories"]:
            x, y = t["labelPos"]
            out.append(name_text(x, y + 32, t["name"], t["names"]["en"]))
        out.append("</g>\n")
    out.append(f'<rect class="frame" x="4" y="4" width="{W - 8:g}" height="{H - 8:g}" stroke-width="5"/>')
    out.append(f'<rect class="frame" x="13" y="13" width="{W - 26:g}" height="{H - 26:g}" stroke-width="1.2"/>\n')
    out.append("</svg>\n")
    return "".join(out)


def waterlines(land, frame):
    out = []
    for d, op in ((5, 0.55), (11, 0.35), (19, 0.2)):
        ring = land.buffer(d, resolution=6).simplify(0.8)
        out.append(f'<path class="wl" opacity="{op}" d="{line_d(ring.boundary.intersection(frame))}"/>')
    return '<g id="waterlines">' + "".join(out) + "</g>\n"


def river_paths(lines, proj, frame, width_of):
    out = []
    for name, g in lines:
        pg = proj.geom(g).intersection(frame)
        if pg.is_empty:
            continue
        d = line_d(pg.simplify(0.6))
        if d:
            out.append(f'<path class="river" stroke-width="{width_of(name)}" d="{d}"/>')
    return '<g id="rivers" pointer-events="none">' + "".join(out) + "</g>\n"


def text_at(cls, proj, lon, lat, de, en, rotate=0):
    x, y = proj.pt(lon, lat)
    rot = f' transform="rotate({rotate} {x:.0f} {y:.0f})"' if rotate else ""
    return f'<text class="{cls}" x="{x:.0f}" y="{y:.0f}" data-en="{escape(en)}"{rot}>{escape(de)}</text>'


# --- Karten ---------------------------------------------------------------------

def write_map(map_id, game, svg):
    d = os.path.join(ROOT, "maps", map_id)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "map.json"), "w", encoding="utf-8") as f:
        json.dump(game, f, ensure_ascii=False, indent=2)
        f.write("\n")
    with open(os.path.join(d, "map.svg"), "w", encoding="utf-8") as f:
        f.write(svg)
    print(f"maps/{map_id}: {len(game['territories'])} Gebiete, {len(game['links'])} Verbindungen, map.svg {len(svg) // 1024} KB")


def game_json(map_id, name, en, conts, terrs, shapes, links, missions, label_fix=None):
    label_fix = label_fix or {}
    bonus = bonuses({t: v[0] for t, v in terrs.items()}, links)
    names_de = {t: v[1] for t, v in terrs.items()}
    names_en = {t: v[2] for t, v in terrs.items()}
    game = {
        "id": map_id,
        "name": name,
        "names": {"en": en},
        "maxPlayers": 10,
        "continents": [{"id": c, "name": v[0], "names": {"en": v[1]}, "bonus": bonus[c]} for c, v in conts.items()],
        "territories": [
            {"id": t, "name": v[1], "names": {"en": v[2]}, "continent": v[0], "svgId": "t-" + t, "labelPos": label_pos(shapes[t], label_fix.get(t))}
            for t, v in terrs.items()
        ],
        "links": [{"a": a, "b": b, "type": "land"} for a, b in links],
        "missions": [],
    }
    for mid, (mde, men, ids) in missions.items():
        ids = ids.split()
        for t in ids:
            if t not in terrs:
                raise SystemExit(f"Mission {mid}: unbekanntes Gebiet {t}")
        game["missions"].append({
            "id": mid,
            "name": mde,
            "names": {"en": men},
            "territories": ids,
            "text": mission_text(mde, ids, names_de, "de"),
            "texts": {"en": mission_text(men, ids, names_en, "en")},
        })
    return game


def build_deutschland(rows):
    terrs = data.DE_TERRITORIES
    pieces, _ = assign(rows, {t: v[3] for t, v in terrs.items()}, "county")
    de = unary_union([r["geom"] for r in rows if r["subtype"] == "region"])
    minx, miny, maxx, maxy = de.bounds
    proj = Proj((minx, miny, maxx, maxy), 940, 1010, H / 2 + 4)
    frame = box(0, 0, W, H)
    shapes = territory_shapes(pieces, proj, tol=0.5, crumbs=3.0)

    # Nachbarländer aus Natural Earth, Lücken an der Landgrenze aufgefüllt
    ll_frame = box(*proj.lonlat(0, H), *proj.lonlat(W, 0))
    countries = [(p, g) for p, g in ne("ne_10m_admin_0_countries") if g.intersects(ll_frame)]
    de_ne = unary_union([g for p, g in countries if p["ADM0_A3"] == "DEU"])
    others = unary_union([g for p, g in countries if p["ADM0_A3"] != "DEU"])
    gap = de_ne.difference(de.buffer(0.002)).intersection(others.buffer(0.08))
    abroad = proj.geom(unary_union([others, gap]).difference(de).intersection(ll_frame))
    abroad = abroad.buffer(0.4, resolution=2).buffer(-0.4, resolution=2).simplify(0.6)
    borders = []
    for p, g in countries:
        if p["ADM0_A3"] == "DEU":
            continue
        pg = proj.geom(g.intersection(ll_frame)).simplify(0.6)
        borders.append(f'<path class="abroad" d="{path_d(pg.intersection(abroad.buffer(0.5)))}"/>')
    land_all = unary_union([abroad, *shapes.values()])

    lakes = [g for p, g in ne("ne_10m_lakes") + ne("ne_10m_lakes_europe") if g.intersects(ll_frame) and (p.get("scalerank") or 99) <= 12]
    lake_svg = f'<path class="lake" d="{path_d(proj.geom(unary_union(lakes)).simplify(0.5).intersection(frame))}" pointer-events="none"/>\n'
    want = {"Rhein": 2.4, "Rhin": 2.4, "Rhine": 2.4, "Nederrijn": 2.0, "Elbe": 2.4, "Donau": 2.4, "Oder": 2.2, "Weser": 2.0, "Main": 2.0, "Mosel": 1.8,
            "Ems": 1.6, "Neckar": 1.6, "Saale": 1.6, "Spree": 1.4, "Isar": 1.4, "Inn": 1.8, "Aller": 1.4, "Fulda": 1.3, "Ruhr": 1.3, "Lippe": 1.2,
            "Regnitz": 1.2, "Unstrut": 1.1, "Sarre": 1.3, "Luzicka Nisa": 1.4, "Weisse Elster": 1.1, "Zwickauer Mulde": 1.1, "Salzach": 1.3, "Vltava": 1.6, "Warta": 1.6}
    rivers = []
    for f in ("ne_10m_rivers_lake_centerlines", "ne_10m_rivers_europe"):
        for p, g in ne(f):
            if p.get("name") in want and g.intersects(ll_frame):
                rivers.append((p["name"], g))
    river_svg = river_paths(rivers, proj, frame, lambda n: want[n])

    print("Deutschland:")
    links = adjacency(shapes, 8)
    fix = {
        "hamburg": proj.pt(10.0, 53.57),
        "berlin": proj.pt(13.4, 52.5),
        "bremen": proj.pt(8.75, 53.2),
        "holstein": proj.pt(10.2, 54.1),
        "rhein-main": proj.pt(8.75, 50.15),
        "ruhrgebiet": proj.pt(7.25, 51.55),
        "bergisches-land": proj.pt(7.4, 51.15),
        "saarland": proj.pt(6.97, 49.43),
        "pfalz": proj.pt(7.75, 49.3),
    }
    game = game_json("deutschland", "Deutschland", "Germany", data.DE_CONTINENTS, terrs, shapes, links, data.DE_MISSIONS, fix)

    background = (
        f'<rect class="sea" width="{W:g}" height="{H:g}"/>\n'
        + waterlines(land_all, frame)
        + '<g id="abroad" pointer-events="none">' + "".join(borders) + "</g>\n"
        + lake_svg
    )
    labels = "".join([
        text_at("seaname", proj, 6.6, 54.45, "Nordsee", "North Sea"),
        text_at("seaname", proj, 13.0, 54.85, "Ostsee", "Baltic Sea"),
        text_at("foreign", proj, 10.3, 55.12, "Dänemark", "Denmark"),
        text_at("foreign", proj, 5.0, 52.9, "Niederlande", "Netherlands"),
        text_at("foreign", proj, 4.6, 50.7, "Belgien", "Belgium"),
        text_at("foreign", proj, 6.1, 49.95, "Lux.", "Lux."),
        text_at("foreign", proj, 5.2, 48.4, "Frankreich", "France"),
        text_at("foreign", proj, 8.2, 47.35, "Schweiz", "Switzerland"),
        text_at("foreign", proj, 13.6, 47.35, "Österreich", "Austria"),
        text_at("foreign", proj, 14.6, 49.8, "Tschechien", "Czechia"),
        text_at("foreign", proj, 17.0, 52.3, "Polen", "Poland"),
    ])
    overlay = lake_svg + river_svg
    note = ("Pergamentkarte \"Deutschland\", erzeugt mit scripts/map/build_regional.py. Kreisgrenzen: © OpenStreetMap-Mitwirkende "
            "(ODbL) über Overture Maps; Nachbarländer, Flüsse, Seen: Natural Earth (gemeinfrei).")
    svg = render(game, shapes, links, TINTS_DE, background, overlay, labels, title(280, 70, "Deutschland", "Germany"), (36, H - 36), (1860, 860), note)
    write_map("deutschland", game, svg)


def build_saarland(rows):
    # Gemeindenamen bleiben auf Englisch gleich, nur "und" wird "and"
    terrs = {t: (c, name, name.replace(" und ", " and "), members) for t, (c, name, members) in data.SL_TERRITORIES.items()}
    pieces, _ = assign(rows, {t: v[3] for t, v in terrs.items()}, "locality")
    sl = unary_union([r["geom"] for r in rows if r["subtype"] == "region" and r["region"] == "DE-SL"])
    gem = unary_union([g for ps in pieces.values() for g in ps])
    missing = sl.difference(gem.buffer(0.0005))
    if missing.area > 2e-4:
        print("WARNUNG: Fläche des Saarlands ohne Gemeinde:", missing.area)
    minx, miny, maxx, maxy = sl.bounds
    proj = Proj((minx, miny, maxx, maxy), 930, 1090, H / 2 + 6)
    frame = box(0, 0, W, H)
    shapes = territory_shapes(pieces, proj, tol=0.5, crumbs=6.0)
    ll_frame = box(*proj.lonlat(0, H), *proj.lonlat(W, 0))

    rp = unary_union([r["geom"] for r in rows if r["subtype"] == "region" and r["region"] == "DE-RP"]).intersection(ll_frame)
    countries = {p["ADM0_A3"]: g for p, g in ne("ne_10m_admin_0_countries") if p["ADM0_A3"] in ("FRA", "LUX", "DEU")}
    lux = countries["LUX"].difference(sl).difference(rp).intersection(ll_frame)
    border_fr = countries["FRA"].boundary.difference(sl.buffer(0.003)).intersection(ll_frame)
    abroad = proj.geom(ll_frame.difference(sl))
    p_rp = proj.geom(rp).simplify(0.6)
    p_lux = proj.geom(lux).simplify(0.6)

    water = saar_water()
    keep_rivers = {"Saar": 3.0, "La Sarre": 3.0, "Sarre": 3.0, "La Sarre / Saar": 3.0, "Mosel": 3.2, "La Moselle": 3.2, "Moselle": 3.2,
                   "Blies": 2.2, "Prims": 2.0, "Nied": 1.8, "La Nied": 1.8, "Theel": 1.4, "Ill": 1.4, "Nahe": 1.8, "Glan": 1.4,
                   "Schwarzbach": 1.3, "Hornbach": 1.2, "Sûre": 1.8, "Ruwer": 1.2, "La Nied Allemande": 1.4, "La Nied allemande": 1.4, "La Nied Française": 1.4}
    rivers = [(r["name"], r["geom"]) for r in water if r["name"] in keep_rivers and r["geom"].geom_type in ("LineString", "MultiLineString")]
    river_svg = river_paths(rivers, proj, frame, lambda n: keep_rivers[n])
    lakes = [r["geom"] for r in water if r["class"] in ("lake", "reservoir") and r["geom"].geom_type in ("Polygon", "MultiPolygon") and r["geom"].area > 2e-6]
    lake_svg = f'<path class="lake" d="{path_d(proj.geom(unary_union(lakes)).simplify(0.4).intersection(frame))}" pointer-events="none"/>\n'

    print("Saarland:")
    links = adjacency(shapes, 6)
    game = game_json("saarland", "Saarland", "Saarland", data.SL_CONTINENTS, terrs, shapes, links, data.SL_MISSIONS)

    # Gebiete an der Grenze zu Frankreich (zur Prüfung der Mission "grenze")
    fr = proj.geom(sl.boundary.difference(rp.buffer(0.003)).difference(countries["LUX"].buffer(0.01)))
    near = sorted(t for t, g in shapes.items() if g.buffer(2).intersection(fr).length > 10)
    print("  an der Grenze zu Frankreich:", " ".join(near))

    background = (
        f'<path class="abroad" d="{path_d(abroad)}" style="stroke:none"/>\n'
        f'<path class="abroad-de" d="{path_d(p_rp)}" pointer-events="none"/>\n'
        f'<path class="abroad" d="{path_d(p_lux)}" pointer-events="none"/>\n'
        f'<path class="abroad" style="fill:none" d="{line_d(proj.geom(border_fr).simplify(0.6))}" pointer-events="none"/>\n'
    )
    labels = "".join([
        text_at("foreign", proj, 6.45, 49.22, "Frankreich", "France"),
        text_at("foreign", proj, 6.92, 49.15, "Frankreich", "France"),
        text_at("foreign", proj, 6.18, 49.5, "Luxemburg", "Luxembourg"),
        text_at("foreign", proj, 6.62, 49.635, "Rheinland-Pfalz", "Rhineland-Palatinate"),
        text_at("foreign", proj, 7.55, 49.35, "Rheinland-Pfalz", "Rhineland-Palatinate", rotate=-70),
    ])
    note = ("Pergamentkarte \"Saarland\", erzeugt mit scripts/map/build_regional.py. Gemeindegrenzen, Flüsse, Seen: "
            "© OpenStreetMap-Mitwirkende (ODbL) über Overture Maps; Staatsgrenzen: Natural Earth (gemeinfrei).")
    svg = render(game, shapes, links, TINTS_SL, background, lake_svg + river_svg, labels, title(250, 70, "Saarland", "Saarland"), (36, H - 36), (1880, 880), note)
    write_map("saarland", game, svg)


# --- Mainzweiler und Umgebung -----------------------------------------------------

MZ_BBOX = (6.85, 49.22, 7.50, 49.62)
TINTS_MZ = {
    "ottweiler": "#d8bd6a",
    "illtal": "#8fb0d3",
    "grubenland": "#c9a27e",
    "marpingen": "#a3c48c",
    "st-wendel": "#e2a35e",
    "neunkirchen": "#d98c86",
    "eppelborn": "#b897c9",
}


def mz_bbox_filter(t, bb):
    import pyarrow.compute as pc

    b = t["bbox"]
    return pc.and_(
        pc.and_(pc.less_equal(pc.struct_field(b, "xmin"), bb[2]), pc.greater_equal(pc.struct_field(b, "xmax"), bb[0])),
        pc.and_(pc.less_equal(pc.struct_field(b, "ymin"), bb[3]), pc.greater_equal(pc.struct_field(b, "ymax"), bb[1])),
    )


def mz_data():
    """Ortsteile (Flächen), Ortsmittelpunkte und Gewässer rund um Mainzweiler."""
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    bb = MZ_BBOX
    files = {
        "area": ("theme=divisions/type=division_area", lambda t: t.filter(pc.and_(mz_bbox_filter(t, bb), pc.equal(t["class"], "land"))).select(["subtype", "names", "region", "geometry"])),
        "point": ("theme=divisions/type=division", lambda t: t.filter(pc.and_(mz_bbox_filter(t, bb), pc.equal(t["subtype"], "locality"))).select(["subtype", "names", "geometry"])),
        "water": ("theme=base/type=water", lambda t: t.filter(pc.and_(mz_bbox_filter(t, bb), pc.is_in(t["class"], value_set=pa.array(["river", "stream", "lake", "reservoir"])))).select(["class", "names", "geometry"])),
    }
    out = {}
    for k, (kind, keep) in files.items():
        path = os.path.join(CACHE, f"mz-{k}.parquet")
        if not os.path.exists(path):
            overture_fetch(kind, bb, keep, path)
        rows = pq.read_table(path).to_pylist()
        for r in rows:
            r["name"] = (r["names"] or {}).get("primary") or ""
            r["geom"] = shapely.from_wkb(r["geometry"])
            if k == "area":
                r["geom"] = r["geom"].buffer(0)
        out[k] = rows
    return out


def mz_pieces(areas, terrs):
    """Ortsteile je Gebiet, "rest:" zuletzt als Gemeinde ohne alles andere."""
    locs = [r for r in areas if r["subtype"] == "locality"]

    def find(tok, biggest=False):
        name, at = tok, None
        if "@" in tok:
            name, xy = tok.split("@")
            at = Point(*map(float, xy.split(",")))
        hit = [r for r in locs if r["name"] == name]
        if not hit:
            raise SystemExit(f"Ortsteil '{name}' nicht gefunden")
        if at is not None:
            return min(hit, key=lambda r: r["geom"].distance(at) + r["geom"].centroid.distance(at) * 0.01)["geom"]
        return max(hit, key=lambda r: r["geom"].area)["geom"] if biggest else min(hit, key=lambda r: r["geom"].area)["geom"]

    geo, rest = {}, {}
    for tid, spec in terrs.items():
        ms = members(spec)
        if ms[0].startswith("rest:"):
            rest[tid] = ms
        else:
            geo[tid] = unary_union([find(m) for m in ms])
    for tid, ms in rest.items():
        cut = [find(m[1:]) for m in ms[1:]]
        g = find(ms[0][5:], biggest=True).difference(unary_union(list(geo.values()) + cut).buffer(1e-6))
        geo[tid] = g
    for tid, g in geo.items():
        ps = sorted(parts(g.buffer(0)), key=lambda x: -x.area)
        geo[tid] = unary_union([p for p in ps if p.area > ps[0].area * 0.05])
    return geo


def text_width(s, size, bold=True):
    try:
        from PIL import ImageFont

        f = ImageFont.truetype("DejaVuSerif-Bold.ttf" if bold else "DejaVuSerif.ttf", 100)
        return f.getlength(s) * size / 100 * 0.93
    except OSError:
        return len(s) * size * 0.62


def mz_layout(shapes, dots, home):
    """Je Gebiet Name (neben dem Ortspunkt) und Armee-Marke gemeinsam legen,
    so dass sich Namen, Marken und Ortspunkte nicht überdecken."""
    token_r = 19
    dot_boxes = [Point(x, y).buffer(6) for x, y in dots.values()]
    dot_list = list(dots.values())
    placed = []
    names, pos = {}, {}
    for tid in sorted(shapes, key=lambda t: (t != home, shapes[t].area)):
        x, y = dots[tid]
        size = 19 if tid == home else 15
        w, h = text_width(TERR_NAMES[tid], size), size * 1.1
        g = 8
        ncands = [(x + g, y - h / 2), (x - g - w, y - h / 2), (x - w / 2, y + g * 0.6), (x - w / 2, y - g * 0.6 - h),
                  (x + g, y), (x + g, y - h), (x - g - w, y), (x - g - w, y - h)]
        obst = unary_union(placed + dot_boxes) if placed else unary_union(dot_boxes)
        big = max(parts(shapes[tid]), key=lambda p: p.area)
        # mögliche Markenplätze: ganz im Gebiet, nicht auf einem Ortspunkt
        spots = []
        x0, y0, x1, y1 = big.bounds
        need = token_r - 2
        while not spots and need >= 0:
            for px in np.arange(x0, x1, 3):
                for py in np.arange(y0, y1, 3):
                    p = Point(px, py)
                    if not big.contains(p) or any(math.hypot(px - dx, py - dy) < 26 for dx, dy in dot_list):
                        continue
                    edge = big.exterior.distance(p)
                    if edge < need:
                        continue
                    tok = box(px - token_r, py - token_r - 14, px + token_r + 22, py + token_r)
                    base = min(edge, token_r + 10) - abs(math.hypot(px - x, py - y) - 34) * 0.6 - tok.intersection(obst).area
                    spots.append((base, px, py, tok))
            need -= 6
        spots.sort(key=lambda s_: -s_[0])
        spots = spots[:150]
        best = None
        for i, (lx, ly) in enumerate(ncands):
            nb = box(lx - 2, ly - 2, lx + w + 2, ly + h + 2)
            npen = nb.intersection(obst).area * 6 + nb.difference(shapes[tid]).area * 0.8 + i * 15
            for base, px, py, tok in spots or [(0, *polylabel(big, 0.5).coords[0], box(0, 0, 0, 0))]:
                total = npen - base * 4 + tok.intersection(nb).area * 6
                if best is None or total < best[0]:
                    best = (total, (lx, ly + h * 0.8, size), nb, (px, py), tok)
        names[tid] = best[1]
        pos[tid] = [round(best[3][0]), round(best[3][1])]
        placed += [best[2], best[4]]
    return pos, names


TERR_NAMES = {}


def build_mainzweiler():
    raw = mz_data()
    terrs = {t: (c, name, name, members_) for t, (c, name, members_) in data.MZ_TERRITORIES.items()}
    TERR_NAMES.update({t: v[1] for t, v in terrs.items()})
    geo = mz_pieces(raw["area"], {t: v[3] for t, v in terrs.items()})
    allg = unary_union(list(geo.values()))
    minx, miny, maxx, maxy = allg.bounds
    proj = Proj((minx, miny, maxx, maxy), 950, 1000, H / 2 + 6)
    frame = box(0, 0, W, H)
    ll_frame = box(*proj.lonlat(0, H), *proj.lonlat(W, 0))
    shapes = territory_shapes({t: [g] for t, g in geo.items()}, proj, tol=0.4, crumbs=6.0)

    # Ortspunkte: Mittelpunkt des Dorfs laut OSM, sonst Mitte der Fläche
    alias = {"st-wendel": "Sankt Wendel"}
    dots = {}
    for tid, v in terrs.items():
        name = alias.get(tid, v[1])
        hits = [proj.geom(r["geom"]) for r in raw["point"] if r["name"] == name]
        hits = [p for p in hits if shapes[tid].buffer(3).contains(p)]
        if hits:
            dots[tid] = hits[0].coords[0]
        else:
            print("  kein Ortspunkt:", tid)
            dots[tid] = polylabel(max(parts(shapes[tid]), key=lambda p: p.area), 0.5).coords[0]

    print("Mainzweiler und Umgebung:")
    links = adjacency(shapes, 5)
    pos, names = mz_layout(shapes, dots, "mainzweiler")
    game = game_json("mainzweiler", "Mainzweiler und Umgebung", "Mainzweiler and Surroundings", data.MZ_CONTINENTS, terrs, shapes, links, data.MZ_MISSIONS, pos)

    # Umland: alle übrigen Ortsteile im Bild, mit blassem Namen
    land = proj.geom(allg).buffer(0.6, resolution=2).buffer(-0.6, resolution=2)
    other = []
    for r in raw["area"]:
        if r["subtype"] != "locality" or not r["geom"].intersects(ll_frame):
            continue
        pg = proj.geom(r["geom"].intersection(ll_frame)).simplify(0.6).difference(land)
        if pg.area > 50:
            other.append(f'<path class="abroad" d="{path_d(pg)}" style="fill:none"/>')
    umland = []
    taken = [land.buffer(-4)]
    for r in sorted(raw["point"], key=lambda r: r["name"]):
        p = proj.geom(r["geom"])
        if not frame.buffer(-40).contains(p) or any(t.contains(p) for t in taken) or land.buffer(10).contains(p):
            continue
        w = text_width(r["name"], 12, bold=False)
        bb = box(p.x - w / 2 - 4, p.y - 14, p.x + w / 2 + 4, p.y + 4)
        if any(bb.intersects(t) for t in taken[1:]):
            continue
        taken.append(bb)
        umland.append(f'<text class="umland" x="{p.x:.0f}" y="{p.y:.0f}">{escape(r["name"])}</text>')

    keep_rivers = {"Blies": 2.6, "Ill": 1.8, "Oster": 1.6, "Theel": 1.4, "Prims": 2.0, "Glan": 1.6}
    rivers = [(r["name"], r["geom"]) for r in raw["water"] if r["name"] in keep_rivers and r["geom"].geom_type in ("LineString", "MultiLineString")]
    river_svg = river_paths(rivers, proj, frame, lambda n: keep_rivers[n])
    lakes = [r["geom"] for r in raw["water"] if r["class"] in ("lake", "reservoir") and r["geom"].geom_type in ("Polygon", "MultiPolygon") and r["geom"].area > 1e-6]
    lake_svg = f'<path class="lake" d="{path_d(proj.geom(unary_union(lakes)).simplify(0.4).intersection(frame))}" pointer-events="none"/>\n' if lakes else ""

    # Ortspunkte und Namen über allem
    nm = ['<g id="names">']
    for tid, (x, y) in dots.items():
        cls = "village-home" if tid == "mainzweiler" else "village"
        nm.append(f'<circle class="{cls}" cx="{x:.1f}" cy="{y:.1f}" r="{5.5 if tid == "mainzweiler" else 3.8}"/>')
    for tid, (x, y, size) in names.items():
        cls = "vname vname-home" if tid == "mainzweiler" else "vname"
        nm.append(f'<text class="{cls}" x="{x:.0f}" y="{y:.0f}">{escape(terrs[tid][1])}</text>')
    nm.append("</g>\n")

    background = (
        f'<path class="abroad" d="{path_d(frame.difference(land))}" style="stroke:none"/>\n'
        + '<g id="umland" pointer-events="none">' + "".join(other) + "</g>\n"
    )
    labels = '<g id="umland-names">' + "".join(umland) + "</g>\n"
    note = ("Pergamentkarte \"Mainzweiler und Umgebung\", erzeugt mit scripts/map/build_regional.py. Ortsteilgrenzen, Ortspunkte, "
            "Bäche und Flüsse: © OpenStreetMap-Mitwirkende (ODbL) über Overture Maps.")
    svg = render(game, shapes, links, TINTS_MZ, background, lake_svg + river_svg, labels,
                 title(330, 70, "Mainzweiler und Umgebung", "Mainzweiler and Surroundings"), (36, H - 36), (1880, 880), note, names_svg="".join(nm))
    write_map("mainzweiler", game, svg)
    return shapes, links


def main():
    which = sys.argv[1:] or ["deutschland", "saarland", "mainzweiler"]
    if "mainzweiler" in which:
        build_mainzweiler()
    if not {"deutschland", "saarland"} & set(which):
        return
    rows = divisions()
    if "deutschland" in which:
        build_deutschland(rows)
    if "saarland" in which:
        build_saarland(rows)


if __name__ == "__main__":
    main()
