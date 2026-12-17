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


OBJECT_BRIEF = """You build low-poly 3D objects by combining simple solids. Return a JSON array of 1 to 7 parts.
Every part has name, shape (box, cylinder, sphere, cone, capsule, torus or fin), position [x,y,z], size
[width,height,depth], rotation [x,y,z] in degrees, color as a #rrggbb hex string, and mirror as a boolean.
Dimensions are full lengths in centimeters (3 to 200). Coordinates are centers in centimeters (-140 to 140).
Y points up. Z points toward the viewer. A cylinder and cone point up by default. A torus lies flat.
Arrange parts into one connected object at the origin, with a clear silhouette. Use distinct colors.
For a pair, place one part to the right and set mirror=true. No people, faces, ground or scenery.
Example for a stool: [{"name":"seat","shape":"cylinder","position":[0,35,0],"size":[95,12,95],"rotation":[0,0,0],"color":"#bd7234","mirror":false},
{"name":"column","shape":"cylinder","position":[0,-10,0],"size":[14,80,14],"rotation":[0,0,0],"color":"#374554","mirror":false},
{"name":"foot","shape":"cylinder","position":[0,-50,0],"size":[78,8,78],"rotation":[0,0,0],"color":"#374554","mirror":false}]
Make the object requested below. Output only the array."""
OBJECT_FIELDS = {k:v for k,v in FIELDS.items() if k!="parent"}
OBJECT_SCHEMA = {"type":"array","minItems":1,"maxItems":7,
                 "items":{"type":"object","properties":OBJECT_FIELDS,"required":list(OBJECT_FIELDS),
                          "additionalProperties":False}}


def object_spec(text, stop):
    """Plan a standalone solid assembly, with a completely separate scene from the companion."""
    raw = json.loads(complete(OBJECT_BRIEF,text[:2000],stop,limit=1150,schema=OBJECT_SCHEMA))
    if not isinstance(raw,list) or not 1<=len(raw)<=7:
        raise ValueError("NIIKI returned no usable object geometry.")
    solids = []
    for item in raw:
        if not isinstance(item,dict):
            raise ValueError("NIIKI returned an invalid solid.")
        clean = sanitize([{**item,"parent":"Spine"}])[0]
        if clean["color"] in PALETTE:
            clean["color"] = ("#227865","#e7ad42","#f1ede4","#183b48")[len(solids)%4]
        solids.append(clean)
    return fit_object(solids)


def fit_object(solids):
    """Repair collapsed centers and implausible proportions before meshing.

    Keep plausible placements from the model. If it returned a stack of
    overlapping volumes, distribute named supports, bodies and caps in Y.
    """
    if not solids:
        raise ValueError("An object must contain geometry.")
    fixes = []
    roles = []
    for part in solids:
        label = part["name"].lower().replace("_"," ")
        rank = 2
        if re.search(r"\b(base|foot|pedestal|ground|foundation|bottom)\b",label):
            rank = 0
        elif re.search(r"\b(column|tower|pillar|stem|pole|post|trunk|support)\b",label):
            rank = 1
            w,h,d = part["size"]
            if h < max(w,d) * 1.2:
                part["size"] = [min(0.88,max(0.20,w)),1.65,min(0.88,max(0.20,d))]
                fixes.append("Corrected the height of " + label)
        elif re.search(r"\b(lamp|light|bulb|lantern|beacon)\b",label):
            rank = 3
            if max(part["size"])<=0.2:
                part["size"] = [0.52,0.42,0.52]
        elif re.search(r"\b(top|roof|cap|lid|tip|spire)\b",label):
            rank = 4
            if "roof" in label:
                part.update(shape="cone",size=[1.05,0.42,1.05])
        roles.append((rank,part))
    def collapsed(piece):
        return sum(abs(i) for i in piece["position"]) < 0.03
    if len(solids)>1 and sum(collapsed(s) for s in solids)>=max(2,len(solids)-1):
        if any(rank==1 for rank,_ in roles) and not any(rank==0 for rank,_ in roles):
            for i,(rank,part) in enumerate(roles):
                if rank==2 and part["size"][1] < 0.2:
                    roles[i]=(0,part)
                    break
        height = sum(s["size"][1] for s in solids)
        scale = min(1,2.75/height)
        floor = -height*scale/2
        for rank,part in sorted(roles,key=lambda row:row[0]):
            part["size"] = [round(max(0.03,n*scale),4) for n in part["size"]]
            step = part["size"][1]
            part.update(position=[0,round(floor+step/2,4),0],mirror=False)
            floor += step
        fixes.append("Separated coincident centers and aligned the vertical supports.")
    return {"object_only":True,"parts":solids,"repairs":fixes}
