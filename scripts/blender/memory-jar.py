"""Model the Memory Jar in Blender and export it for the app.

Run with Blender's Python module (no Blender window needed):

    pip install bpy            # in a Python 3.13 virtualenv
    python scripts/blender/memory-jar.py

or from a Blender install:

    blender --background --python scripts/blender/memory-jar.py

Writes public/models/memory-jar.glb. The app takes the jar's *shape* from this
file and applies its own lightweight materials, so it stays cheap on a phone;
the Blender materials here are only for previewing in Blender.

Object names matter: the app looks for "Glass", "Cork" and "Twine".
Units: 1 Blender unit = 1 three.js unit. The jar stands on y = -1.25 and its
rim is at about y = 1.26, the same frame the scene was built around.
"""

import math
import os
import sys

import bpy
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "models", "memory-jar.glb"))

SEGMENTS = 64  # around the jar; plenty for a smooth silhouette at phone sizes


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def revolve(name, profile, segments=SEGMENTS, smooth=True):
    """Spin a (radius, height) profile around the vertical axis.

    Blender is Z-up; the glTF exporter converts to Y-up, so heights go in Z here
    and come out as Y in the app.
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        ring = [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in profile]
        rings.append(ring)
    for i in range(segments):
        a, b = rings[i], rings[(i + 1) % segments]
        for j in range(len(profile) - 1):
            quad = (a[j], b[j], b[j + 1], a[j + 1])
            # A profile point on the axis collapses to a triangle.
            unique = []
            for v in quad:
                if v not in unique:
                    unique.append(v)
            if len(unique) >= 3:
                try:
                    bm.faces.new(unique)
                except ValueError:
                    pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    return obj


def material(name, color, roughness=0.5, transmission=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["Alpha"].default_value = alpha
    return m


def build():
    reset()

    # Glass: a thick-walled jar with a real mouth. Outer wall up to the lip, then
    # back down the inside so the opening reads as an ellipse, not a sealed lid.
    outer = [
        (0.00, -1.25),
        (0.60, -1.25),
        (0.70, -1.22),
        (0.78, -1.08),
        (0.82, -0.85),
        (0.83, -0.20),
        (0.81, 0.50),
        (0.74, 0.80),
        (0.62, 0.96),
        (0.52, 1.04),
        (0.50, 1.10),
        (0.53, 1.14),
        (0.56, 1.18),
        (0.56, 1.24),
        (0.53, 1.26),
        (0.48, 1.26),
        (0.47, 1.20),
        (0.47, 1.06),
        (0.58, 0.95),
        (0.71, 0.79),
        (0.78, 0.50),
        (0.795, -0.20),
        (0.785, -0.85),
        (0.75, -1.05),
        (0.66, -1.17),
        (0.00, -1.17),
    ]
    glass = revolve("Glass", outer)
    glass.data.materials.append(material("Glass", (0.85, 0.92, 1.0), roughness=0.05, transmission=1.0, alpha=0.35))

    # Cork stopper sitting in the neck, slightly proud of the rim.
    cork_profile = [
        (0.00, 1.10),
        (0.44, 1.10),
        (0.46, 1.16),
        (0.47, 1.26),
        (0.50, 1.30),
        (0.50, 1.40),
        (0.48, 1.43),
        (0.00, 1.43),
    ]
    cork = revolve("Cork", cork_profile, segments=48)
    cork.data.materials.append(material("Cork", (0.62, 0.45, 0.30), roughness=0.85))

    # Twine: two turns around the neck, then a small bow on one side.
    bpy.ops.curve.primitive_bezier_circle_add(radius=0.535, location=(0, 0, 1.115))
    loop = bpy.context.active_object
    loop.name = "TwineLoop"
    loop.data.bevel_depth = 0.018
    loop.data.bevel_resolution = 3
    loop.data.resolution_u = 24

    bow_curve = bpy.data.curves.new("TwineBow", "CURVE")
    bow_curve.dimensions = "3D"
    bow_curve.bevel_depth = 0.016
    bow_curve.bevel_resolution = 3
    spline = bow_curve.splines.new("BEZIER")
    pts = [(0.53, 0.0, 1.115), (0.66, 0.10, 1.07), (0.62, 0.02, 0.98), (0.70, -0.06, 0.90)]
    spline.bezier_points.add(len(pts) - 1)
    for bp, p in zip(spline.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    bow = bpy.data.objects.new("TwineBow", bow_curve)
    bpy.context.collection.objects.link(bow)

    twine_mat = material("Twine", (0.80, 0.68, 0.50), roughness=0.9)
    for o in (loop, bow):
        o.data.materials.append(twine_mat)

    # Curves to meshes, joined into one "Twine" object.
    bpy.ops.object.select_all(action="DESELECT")
    for o in (loop, bow):
        o.select_set(True)
    bpy.context.view_layer.objects.active = loop
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    twine = bpy.context.active_object
    twine.name = "Twine"
    for p in twine.data.polygons:
        p.use_smooth = True


def export():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    print(f"wrote {OUT} ({os.path.getsize(OUT) // 1024} KB)")


if __name__ == "__main__":
    build()
    export()
    sys.exit(0)
