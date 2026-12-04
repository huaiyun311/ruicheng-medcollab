"""產生 MS3 展示用的合成 STL 模型（全部是程式產生的幾何，不是真實病患或企業設計）。

需要：pip install trimesh shapely manifold3d mapbox_earcut
執行：python backend/demo/generate_demo_models.py
輸出：backend/demo/models/*.stl 與 anchors.json（回饋標註點，已換算成檢視器置中後的座標）
"""
import json
import math
from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import Point, box
from shapely.ops import unary_union

OUT = Path(__file__).resolve().parent / 'models'
OUT.mkdir(parents=True, exist_ok=True)


def rounded_strip(length, width, radius):
    core = box(-length / 2 + radius, -width / 2, length / 2 - radius, width / 2)
    ends = [Point(-length / 2 + radius, 0).buffer(width / 2, 48), Point(length / 2 - radius, 0).buffer(width / 2, 48)]
    return unary_union([core, *ends])


def bone_plate(length, width, thickness, holes, arc_radius, hole_radius=1.25):
    """下顎骨固定板：圓角長條、沿弧線彎曲、帶螺絲孔。"""
    outline = rounded_strip(length, width, width / 2)
    # 孔與孔之間的板身稍微收窄，比較像真實的重建鈦板
    for x in holes:
        outline = outline.union(Point(x, 0).buffer(width / 2 + 1.0, 48))
    for x in holes:
        outline = outline.difference(Point(x, 0).buffer(hole_radius, 40))
    mesh = trimesh.creation.extrude_polygon(outline, thickness)
    mesh = mesh.subdivide_to_size(2.4, max_iter=12)
    v = mesh.vertices.copy()
    # 沿 XY 平面的圓弧彎曲：x → 角度，y 往外徑
    theta = v[:, 0] / arc_radius
    r = arc_radius + v[:, 2]
    mesh.vertices = np.column_stack([r * np.sin(theta), v[:, 1], r * np.cos(theta) - arc_radius])
    mesh.merge_vertices()
    return mesh


def surface_point(mesh, x_flat, arc_radius, thickness, y=0.0):
    """板材外表面上、對應展開座標 x_flat 的點。"""
    theta = x_flat / arc_radius
    r = arc_radius + thickness
    return np.array([r * math.sin(theta), y, r * math.cos(theta) - arc_radius])


def cutting_guide(slot_angle_deg, pin_holes, thickness):
    """脛骨高位截骨導板：帶弧形貼骨面的塊體、斜向鋸片槽、導針孔。"""
    m3 = trimesh.boolean
    block = trimesh.creation.box(extents=[46, 30, thickness])
    # 貼骨面：用大圓柱切出凹面
    bone = trimesh.creation.cylinder(radius=38, height=60, sections=160)
    bone.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
    bone.apply_translation([0, 0, -38 - thickness / 2 + 2.2])
    shape = m3.difference([block, bone], engine='manifold')
    slot = trimesh.creation.box(extents=[38, 1.4, thickness * 3])
    slot.apply_transform(trimesh.transformations.rotation_matrix(math.radians(slot_angle_deg), [1, 0, 0]))
    slot.apply_translation([0, 3, 0])
    shape = m3.difference([shape, slot], engine='manifold')
    for x, y in pin_holes:
        pin = trimesh.creation.cylinder(radius=1.3, height=thickness * 4, sections=40)
        pin.apply_translation([x, y, 0])
        shape = m3.difference([shape, pin], engine='manifold')
    return shape


def cranial_mesh(radius_mm, hole_spacing, sphere_radius=82.0, thickness=0.8, tabs=0):
    """顱骨修補網板：球面曲面上的打孔網板，可加固定耳片。"""
    outline = Point(0, 0).buffer(radius_mm, 96)
    for index in range(tabs):
        angle = 2 * math.pi * index / tabs
        cx, cy = (radius_mm + 3) * math.cos(angle), (radius_mm + 3) * math.sin(angle)
        outline = outline.union(Point(cx, cy).buffer(4.5, 40))
    holes = []
    steps = int(radius_mm // hole_spacing) + 1
    for i in range(-steps, steps + 1):
        for j in range(-steps, steps + 1):
            x = i * hole_spacing + (hole_spacing / 2 if j % 2 else 0)
            y = j * hole_spacing * 0.866
            if math.hypot(x, y) < radius_mm - 3:
                holes.append(Point(x, y).buffer(1.2, 12))
    for index in range(tabs):
        angle = 2 * math.pi * index / tabs
        holes.append(Point((radius_mm + 3) * math.cos(angle), (radius_mm + 3) * math.sin(angle)).buffer(1.4, 24))
    outline = outline.difference(unary_union(holes))
    mesh = trimesh.creation.extrude_polygon(outline, thickness)
    mesh = mesh.subdivide_to_size(4.0, max_iter=10)
    v = mesh.vertices.copy()
    rho = np.hypot(v[:, 0], v[:, 1])
    phi = rho / sphere_radius
    scale = np.where(rho > 1e-9, (sphere_radius + v[:, 2]) * np.sin(phi) / np.maximum(rho, 1e-9), 1.0)
    z = (sphere_radius + v[:, 2]) * np.cos(phi) - sphere_radius
    mesh.vertices = np.column_stack([v[:, 0] * scale, v[:, 1] * scale, z])
    return mesh


def cap_point(x, y, sphere_radius=82.0, thickness=0.8):
    rho = math.hypot(x, y)
    phi = rho / sphere_radius
    s = (sphere_radius + thickness) * math.sin(phi) / rho if rho else 1
    return np.array([x * s, y * s, (sphere_radius + thickness) * math.cos(phi) - sphere_radius])


def save(name, mesh, anchors):
    assert mesh.is_watertight, f'{name} is not watertight'
    path = OUT / f'{name}.stl'
    mesh.export(path)
    # 檢視器會用 bounding box 中心把模型置中，標註座標也要用同樣的基準
    lo, hi = mesh.bounds
    center = (lo + hi) / 2
    result = {}
    for key, point in anchors.items():
        p = np.asarray(point) - center
        result[key] = {'x': round(float(p[0]), 2), 'y': round(float(p[1]), 2), 'z': round(float(p[2]), 2)}
    print(f'{name}: {len(mesh.faces)} faces, volume {mesh.volume:.1f} mm3, {path.stat().st_size // 1024} KB')
    return result


anchors = {}
ARC = 55.0
plate_v1 = bone_plate(72, 7.0, 2.0, holes=[-27, -9, 9, 27], arc_radius=ARC)
anchors['mandible_v1'] = save('mandible_plate_v1', plate_v1, {
    'hole_near_canal': surface_point(plate_v1, 9, ARC, 2.0, y=2.7),
    'edge_gap': surface_point(plate_v1, -33, ARC, 2.0, y=2.8),
})
plate_v2 = bone_plate(80, 7.0, 2.0, holes=[-33, -20, -7, 7, 20, 33], arc_radius=48.0)
anchors['mandible_v2'] = save('mandible_plate_v2', plate_v2, {
    'third_hole': surface_point(plate_v2, 7, 48.0, 2.0, y=2.7),
})
plate_v3 = bone_plate(80, 7.0, 2.4, holes=[-33, -20, -6, 6, 20, 33], arc_radius=48.0)
anchors['mandible_v3'] = save('mandible_plate_v3', plate_v3, {
    'third_hole': surface_point(plate_v3, 6, 48.0, 2.4, y=2.7),
})

guide_v1 = cutting_guide(12, [(-16, -9), (16, -9)], 12)
lo, hi = guide_v1.bounds
anchors['guide_v1'] = save('tibial_guide_v1', guide_v1, {
    'slot': [0, 5.5, hi[2]],
    'pin_left': [-16, -6, hi[2]],
})
guide_v2 = cutting_guide(8, [(-16, -9), (0, -10), (16, -9)], 11)
lo, hi = guide_v2.bounds
anchors['guide_v2'] = save('tibial_guide_v2', guide_v2, {
    'slot': [0, 5.5, hi[2]],
    'middle_pin': [0, -7, hi[2]],
})

mesh_v1 = cranial_mesh(30, 6.0, tabs=0)
anchors['cranial_v1'] = save('cranial_mesh_v1', mesh_v1, {
    'rim': cap_point(26, 10),
})
mesh_v2 = cranial_mesh(32, 6.0, tabs=4)
anchors['cranial_v2'] = save('cranial_mesh_v2', mesh_v2, {
    'tab': cap_point(35, 0),
})

(OUT / 'anchors.json').write_text(json.dumps(anchors, ensure_ascii=False, indent=2), encoding='utf-8')
print('anchors.json written')
