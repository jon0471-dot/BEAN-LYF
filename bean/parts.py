"""Bounded geometry instructions from the language model. No scripts or file references."""
import json
import math
import re

from .engines import complete

SHAPES = ["sphere","box","cylinder","cone","torus","capsule","fin"]
PALETTE = ["color","accent","belly","eyes"]
# Dimensions and coordinates are generated in centi-units to keep the grammar small.
AXES = {"type":"array","items":{"type":"integer"},"minItems":3,"maxItems":3}
FIELDS = {
    "name":{"type":"string"},"parent":{"type":"string","enum":["Head","Spine"]},
    "shape":{"type":"string","enum":SHAPES},"position":AXES,"size":AXES,"rotation":AXES,
    "color":{"type":"string"},"mirror":{"type":"boolean"}
}
SCHEMA = {"type":"array","minItems":1,"maxItems":4,
          "items":{"type":"object","properties":FIELDS,"required":list(FIELDS),"additionalProperties":False}}
BRIEF = """You design distinctive 3D attachments for an original stylized figure. Output a JSON array of one to four simple geometric parts for requested items or signature features. Omit the basic face, arms, legs, tail, ears, eyes, horns, wings, antennae, scarf and hair which already exist.
Fields for each object: name, parent (Head or Spine), shape (sphere, box, cylinder, cone, fin, torus, capsule), position, size, rotation, color, mirror. Origin is center of the chosen joint. Head dimensions 198x164x158, torso Spine 128x154x112. XYZ: Y up, positive Z forward. Use whole numbers, size is full width height depth. rotation degrees. color is hex or accent. mirror true only for symmetric pairs, one side specified at positive X. Center shapes on the surface of the joint. A small gold hat on top of head looks like:
[{"name":"hat","parent":"Head","shape":"cylinder","position":[0,88,0],"size":[108,34,108],"rotation":[0,0,0],"color":"#ffcc44","mirror":false}]
Respect the user's subject, pick shapes and dimensions to fit their description. No prose."""


def vector(value, low, high, scale):
    if not isinstance(value,list) or len(value)!=3 or not all(type(n) in (float,int) and math.isfinite(n) for n in value):
        raise ValueError("Invalid geometry vector.")
    return [round(min(high,max(low,n/scale)),3) for n in value]


def sanitize(raw):
    if not isinstance(raw,list):
        raise ValueError("Expected a parts array.")
    result = []
    for item in raw[:4]:
        if not isinstance(item,dict) or item.get("shape") not in SHAPES or item.get("parent") not in ("Head","Spine"):
            raise ValueError("Unknown shape or attachment point.")
        color = str(item.get("color","accent"))
        if color not in PALETTE and not re.fullmatch(r"#[0-9a-fA-F]{6}",color):
            color = "accent"
        pos = vector(item["position"],-1.45,1.45,100)
        size = vector(item["size"],0.03,2.1,100)
        if item["parent"]=="Head":
            pos[1] = min(pos[1],1.45 - size[1]*0.5)
        name = re.sub(r"[^\w -]","",str(item["name"]))[:35] or "Detail"
        result.append(dict(name=name,parent=item["parent"],shape=item["shape"],position=pos,
                           size=size,color=color,rotation=vector(item["rotation"],-180,180,1),
                           mirror=item.get("mirror") is True))
    return result


def additions(text, stop):
    parts = sanitize(json.loads(complete(BRIEF,text[:2200],stop,limit=620,schema=SCHEMA)))
    # Small models routinely bury flat jewelry inside the torso, place a
    # wheel on the forehead, or leave a symmetric fin on the centerline.
    for p in parts:
        name = p["name"].lower()
        if "crown" in name or "hat" in name:
            p.update(parent="Head", shape="cylinder", position=[0,0.88,0],
                     size=[1.05,0.30,1.05], rotation=[0,0,0], mirror=False)
        elif re.search(r"\bfins?\b",name):
            p.update(parent="Spine", shape="fin", position=[0.71,0.2,-0.32],
                     size=[0.51,0.84,0.18], rotation=[8,15,-40], mirror=True)
        elif re.search(r"\bwheels?\b",name):
            p.update(parent="Spine", shape="torus", position=[0.65,-0.69,0],
                     size=[0.55,0.18,0.55], rotation=[0,0,90], mirror=True)
        elif re.search(r"\b(jewel|gem|badge|medallion)\b",name):
            p.update(parent="Spine", shape="box", position=[0,0,0.57],
                     size=[0.25,0.25,0.12], rotation=[0,0,45], mirror=False)
        elif name=="halo":
            p.update(parent="Head", shape="torus",position=[0,1.12,0],
                     size=[1.1,0.08,1.1],rotation=[0,0,0],mirror=False)
    return parts
