#!/usr/bin/env python3
"""Pasovací okénko (přípravek) pro PrinCube – generuje STL.

Princip: rám s drážkou přesně na šířku tiskárny. Tiskárnu přitlačíš k liště A
a táhneš podél ní → tiskne se vždy ve stejné stopě. Na koncích rámu jsou
průhledové štěrbiny a zářezy přesně v místě horního a dolního okraje tisku,
takže rám přiložíš na předmět podle značek tužkou.

Souřadnice: X = směr tažení, Y = napříč, Z = nahoru. y=0 je vnitřní stěna lišty A.
Spuštění:  ~/.venvs/cad/bin/python pasovac.py   (výstup do ./out/)
"""
import os
import trimesh
from trimesh.creation import box

# ================= PARAMETRY (mm) – ZMĚŘ A UPRAV =================
PRINTER_W = 71.7     # délka tiskárny = rozměr NAPŘÍČ směrem tažení (tiskárna jede podél strany 51 mm)
CLEARANCE = 0.5      # vůle v drážce (celkem)
OFFSET = 16.6        # od konce s průhledným krytem (přitlačen k liště A) k bližšímu okraji tisku
STRIP = 14.2875      # výška tiskové stopy (pevná u PrinCube)
TRAVEL = 150.0       # délka okna (dráha tisku)
RAIL_W = 5.0         # šířka lišty
RAIL_H = 6.0         # výška lišty
BASE_T = 1.6         # tloušťka základové desky
FLANGE = 8.0         # okraj desky vně lišt
END = 20.0           # délka koncových dílů se štěrbinou
TICK_H = 0.6         # výška vystouplých značek
# =================================================================

W = PRINTER_W + CLEARANCE


def b(x0, x1, y0, y1, z0, z1):
    m = box(extents=[x1 - x0, y1 - y0, z1 - z0])
    m.apply_translation([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])
    return m


def tri_prism(cx, y_edge, depth, width, z0, z1, pointing):
    """Trojúhelníkový zářez/šipka v rovině XY (vrchol směrem pointing=+1/-1 v ose X)."""
    from shapely.geometry import Polygon
    pts = [[cx, y_edge - width / 2], [cx, y_edge + width / 2], [cx + pointing * depth, y_edge]]
    m = trimesh.creation.extrude_polygon(Polygon(pts), z1 - z0)
    m.apply_translation([0, 0, z0])
    return m


def make(travel=TRAVEL, end=END, ticks=True, name='pasovac'):
    x0, x1 = -end, travel + end
    y_out0, y_out1 = -RAIL_W - FLANGE, W + RAIL_W + FLANGE
    parts = []
    # základová deska
    base = b(x0, x1, y_out0, y_out1, 0, BASE_T)
    # lišty A (y<0) a B (y>W)
    parts.append(b(x0, x1, -RAIL_W, 0, 0, RAIL_H))
    parts.append(b(x0, x1, W, W + RAIL_W, 0, RAIL_H))
    solid = trimesh.boolean.union([base] + parts, engine='manifold')

    # okno (tiskárna jede po povrchu předmětu)
    cut = [b(0, travel, 0, W, -1, RAIL_H + 1)]
    # průhledové štěrbiny v koncích = přesně stopa tisku (při přitlačení k liště A)
    ys0, ys1 = OFFSET, OFFSET + STRIP
    bridge = 4.0
    cut.append(b(x0 + bridge, 0.01, ys0, ys1, -1, BASE_T + 1))
    cut.append(b(travel - 0.01, x1 - bridge, ys0, ys1, -1, BASE_T + 1))
    # zářezy na čelech (pro tužku) na horním a dolním okraji tisku
    for y in (ys0, ys1):
        cut.append(tri_prism(x0, y, 3.0, 3.0, -1, BASE_T + 1, +1))
        cut.append(tri_prism(x1, y, 3.0, 3.0, -1, BASE_T + 1, -1))
    # zářezy i na vnějších hranách lišt? (ne – lišty musí být rovné)
    solid = trimesh.boolean.difference([solid] + cut, engine='manifold')

    adds = []
    # vystouplé čáry podél štěrbin na koncích (lépe vidět okraj tisku)
    for (xa, xb) in ((x0 + bridge, 0), (travel, x1 - bridge)):
        for y, side in ((ys0, -1), (ys1, +1)):
            adds.append(b(xa, xb, y + (side * 0.8 if side > 0 else -0.8) - 0.3, y + (side * 0.8 if side > 0 else -0.8) + 0.3, BASE_T, BASE_T + TICK_H))
    # šipka „tlač sem" na desce u lišty A (strana, ke které se tiskárna přitlačuje)
    for xc in (-end / 2, travel + end / 2):
        # šipka mířící k liště A (v ose Y): trojúhelník s vrcholem u lišty
        from shapely.geometry import Polygon
        yb = -RAIL_W - FLANGE + 1.2
        tri = Polygon([[xc - 3, yb], [xc + 3, yb], [xc, -RAIL_W - 1.0]])
        m = trimesh.creation.extrude_polygon(tri, TICK_H); m.apply_translation([0, 0, BASE_T]); adds.append(m)
    # milimetrové měřítko na horní ploše lišty A (od začátku okna), 5 mm krátké, 10 mm dlouhé
    if ticks:
        for i in range(0, int(travel) + 1, 5):
            long = i % 10 == 0
            yl = -RAIL_W if long else -RAIL_W / 2
            adds.append(b(i - 0.3, i + 0.3, yl, 0, RAIL_H, RAIL_H + TICK_H))
    solid = trimesh.boolean.union([solid] + adds, engine='manifold')
    return solid


def main():
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
    os.makedirs(out, exist_ok=True)
    full = make()
    test = make(travel=20, end=12, ticks=False)
    for m, n in ((full, 'pasovac_princube.stl'), (test, 'pasovac_test_kratky.stl')):
        assert m.is_watertight, n
        m.export(os.path.join(out, n))
        print(n, 'rozměry %.1f × %.1f × %.1f mm' % tuple(m.extents), 'objem %.1f cm³' % (m.volume / 1000))
    # náhled shora
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        from matplotlib.collections import PolyCollection
        fig, ax = plt.subplots(figsize=(12, 4.5), dpi=110)
        v, f = full.vertices, full.faces
        z = v[f][:, :, 2].mean(axis=1)
        order = z.argsort()
        ax.add_collection(PolyCollection(v[f][order][:, :, :2], array=z[order], cmap='Greys', edgecolors='none'))
        ax.axhspan(OFFSET, OFFSET + STRIP, color='#1f4fc6', alpha=.18, label='tisková stopa')
        ax.set_xlim(full.bounds[0][0] - 3, full.bounds[1][0] + 3); ax.set_ylim(full.bounds[0][1] - 3, full.bounds[1][1] + 3)
        ax.set_aspect('equal'); ax.legend(loc='upper right'); ax.set_title('Pasovací okénko PrinCube – pohled shora (mm)')
        fig.tight_layout(); fig.savefig(os.path.join(out, 'nahled.png'))
    except Exception as e:
        print('náhled nevytvořen:', e)


if __name__ == '__main__':
    main()
