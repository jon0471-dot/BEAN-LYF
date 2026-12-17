"""RIISHE translates descriptions into the bounded numeric language of the rig."""
import hashlib
import json
import re

from PIL import ImageColor

from .engines import complete, available
from .parts import additions

DEFAULTS = dict(color="#74d7b7", accent="#ff9959", eyes="#18445a", belly="#fff3d9",
                ears="long", tail=True, wings=False, horns=False, antennae=False, hair=False,
                scarf=True, robot=False, spots=True, arms=2, legs=2, eye_count=2, head_scale=1.0,
                body_scale=1.0, speed=1.0, leg_length=1.0, arm_length=1.0, ear_length=1.0)
COLORS = {"mint":"#74d7b7", "peach":"#ffae88", "coral":"#fa7460", "lavender":"#bca0ec",
          "lilac":"#c2a2ed", "sage":"#9cb696", "sky blue":"#7dc4ec", "gold":"#edb145",
          "amber":"#efa53b", "cream":"#fff3d9", "teal":"#239d9a", "turquoise":"#4dcfc0",
          "pink":"#f3a2bd", "purple":"#9a78db", "orange":"#ff9959", "red":"#e85444",
          "blue":"#629edb", "yellow":"#ffce66", "green":"#68b470", "black":"#242836",
          "white":"#fffaf1", "silver":"#b6c4ce", "brown":"#925837", "indigo":"#5964b9"}
COLOR_RE = r"#[0-9a-f]{6}\b|\b(?:" + "|".join(COLORS) + r")\b"
FEATURES = {"horns":"horns?|antlers?", "wings":"wings?|winged", "antennae":"antennae?|antennas?",
            "scarf":"scarf|scarves", "tail":"tail|tailed", "robot":"robot(?:ic)?|android|mechanical|metallic",
            "spots":"spots?|freckles|spotted", "hair":"hair|bangs|fringe", "nose":"nose|snout"}
COUNTS = {"zero":0,"no":0,"one":1,"single":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8}
ENUM = {"ears":["long","round","pointed","floppy","none"],"face_shape":["round","square","oval"]}
FIELDS = {"color":{"type":"string"}, "accent":{"type":"string"},
          **{k:{"type":"string","enum":v} for k,v in ENUM.items()},
          **{k:{"type":"boolean"} for k in FEATURES},
          **{k:{"type":"integer","minimum":0,"maximum":5 if k=="eye_count" else 8} for k in ("eye_count","arms","legs")},
          "personality":{"type":"string"}}
SCHEMA = {"type":"object","properties":FIELDS,"required":list(FIELDS),"additionalProperties":False}


def color(value):
    v = str(value).strip().lower()
    if v in COLORS:
        return COLORS[v]
    if re.fullmatch(r"#[0-9a-f]{6}",v):
        return v
    if v in ImageColor.colormap:
        return ImageColor.colormap[v]
    return None


def explicit_features(description):
    """Hard constraints always win over uncertain model suggestions. Last mention wins."""
    txt = description.lower()
    props = {}
    for feat, pattern in FEATURES.items():
        for m in re.finditer(r"\b(?:" + pattern + r")\b", txt):
            props[feat] = not re.search(r"\b(no|without|remove|lose|drop|not)(?:\s+\w+){0,2}\s+$", txt[max(0,m.start()-30):m.start()])
    for m in re.finditer(r"\b(long|round|rounded|pointed|pointy|floppy|no|without) (?:\w+ )?ears?\b", txt):
        props["ears"] = {"rounded":"round","pointy":"pointed","no":"none","without":"none"}.get(m[1],m[1])
    for m in re.finditer(r"\b("+ "|".join(COUNTS) +r"|[0-9])[- ](eyes?|eyed|legs?|legged|arms?|armed)\b", txt):
        name = {"e":"eye_count","l":"legs","a":"arms"}[m[2][0]]
        props[name] = min(COUNTS.get(m[1], int(m[1]) if m[1].isdigit() else 0),5 if name=="eye_count" else 8)
    for part in ("head", "body", "leg", "arm", "ear"):
        size = re.search(r"\b(big|large|oversized|long|tiny|small|short) " + part + r"s?\b", txt)
        if size:
            props[part+("_scale" if part in ("head","body") else "_length")] = 0.78 if size[1] in ("tiny","small","short") else 1.18
    if re.search(r"\b(slow|gentle|sleepy|calm)\b",txt):
        props["speed"] = 0.77
    if re.search(r"\b(fast|energetic|hyper|lively|quick)\b",txt):
        props["speed"] = 1.25
    for match in re.finditer(COLOR_RE, txt):
        after = txt[match.end():].lstrip(" -")
        if re.match(r"(?:(?:tiny|little|large|side|bright|glowing) )?(?:crown|wheels?|fins?|jewels?|hat|halo|helmet|shell|backpack|glasses|shield|visor|lantern|crystal|beak|armor|armour)\b",after):
            continue
        key = "color"
        for field, nouns in [("eyes","eye|irises|pupil"),("accent","scarf|accent|trim|wing|horn|spots?|bandana"),
                             ("belly","belly|tummy|chest"),("hair_color","hair|bangs|fringe")]:
            if re.match(r"(?:(?:bright|soft|glowing|round|tiny|silk|wool|long|fluffy) )?(?:" + nouns + ")",after):
                key = field
                break
        props[key] = color(match[0])
    return props


def design(text, stop, *, prior=None, refs=None, tint=None, use_ai=True, freeform=False):
    refs = refs or {}
    notes = list(refs.get("observations", []))
    spec = dict(prior["spec"] if prior else DEFAULTS)
    personality = prior["personality"] if prior else "Curious and kind"
    spec.setdefault("seed",int(hashlib.sha256(text.encode()).hexdigest()[:7],16))
    backend = "rules"
    if use_ai and not prior and available()["language"]:
        schema = " ".join(FIELDS)
        system = ("You are RIISHE, character designer. Return a compact JSON object. Keys: " + schema +
                  ". Use English color names, ears long/round/pointed/floppy/none, face_shape round/square/oval. "
                  "Count arms and legs separately. No unrequested accessories. Personality in 4 words or fewer.")
        try:
            generated = json.loads(complete(system, text[:3600], stop, schema=SCHEMA, limit=320))
            for k, v in generated.items():
                if k in FEATURES and type(v) is bool or k in ENUM and v in ENUM[k]:
                    spec[k] = v
                elif k in ("arms","legs","eye_count") and type(v) is int:
                    spec[k] = max(0,min(v,5 if k=="eye_count" else 8))
                elif k in ("color","accent") and color(v):
                    spec[k] = color(v)
                elif k == "personality" and isinstance(v,str) and v.strip():
                    personality = v[:120]
            backend = "Qwen2.5 1.5B + constraints"
        except (ValueError, TypeError, RuntimeError, AttributeError) as exc:
            notes.append(f"RIISHE used explicit traits only. {str(exc)[:140]}")
    elif prior:
        notes.append("Only recognized edits and newly supplied references changed the existing rig.")
    elif use_ai:
        notes.append("No language model available. Only explicit traits were used.")
    for key in ("color","accent","speed"):
        if key in refs:
            spec[key] = refs[key]
    hard = explicit_features(text)
    if tint and color(tint):
        hard["color"] = color(tint)
    fixes = {key:value for key,value in hard.items() if spec.get(key) != value}
    spec.update(hard)
    if re.search(r"\b(?:remove|clear) (?:all )?(?:additional|extra|custom) (?:parts|shapes|accessories)\b",text,re.I):
        spec.pop("parts",None)
    elif use_ai and available()["language"] and (freeform or re.search(
            r"\b(crown|visor|glasses|hat|helmet|wheels?|fins?|shell|spikes?|jewels?|backpack|halo|crystals?|"
            r"saddle|shield|tentacles?|hooves|whiskers|lantern|beak|headphones|cape|bow tie|armor|armour)\b",text,re.I)):
        try:
            extra = additions(text,stop)
            spec["parts"] = (spec.get("parts",[]) + extra)[-12:]
            notes.append("Inspect the model-designed attachments: " + ", ".join(p["name"] for p in extra) + ".")
        except (RuntimeError,ValueError,TypeError,KeyError,OverflowError) as exc:
            notes.append(f"Could not add freeform shapes. {str(exc)[:110]}")
    if fixes:
        notes.append("Applied explicit constraints for " + ", ".join(fixes) + ".")
    if spec["robot"] and "face_shape" not in spec:
        spec["face_shape"] = "square"
    if not prior and spec["robot"] and "scarf" not in hard and backend=="rules":
        spec["scarf"] = False
    if not prior and "color" not in hard and not refs.get("color") and backend == "rules":
        spec["color"] = list(COLORS.values())[spec["seed"] % len(COLORS)]
    notes.append("Review the stylized rig separately from the concept. Anatomical and photographic resemblance are unverified.")
    return {"spec":spec,"personality":personality,"checks":notes,"planner":backend,"constraints":hard}
