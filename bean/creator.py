"""Creator runtime. No access to the desktop or conversation tools."""
from __future__ import annotations

import json
from pathlib import Path
import shutil

from . import design, engines, references, render, voice
from .storage import Library, new_id, digest

IMAGE = {".png",".webp",".jpg",".jpeg"}
VIDEO = {".mp4",".webm",".mov",".mkv"}
AUDIO = {".wav",".mp3",".flac",".ogg",".m4a"}
EXPRESSION = ["happiness","excitement","curiosity","surprise","confusion","concentration","sadness",
              "anger","frustration","fear","shyness","confidence","empathy","playfulness","calmness",
              "sleepiness","laughter","crying","thinking","listening","speaking"]


def _copy_refs(sources, folder, stop):
    if not isinstance(sources,list) or len(sources)>12:
        raise ValueError("Select up to 12 local references per version.")
    refs = []
    total = 0
    for index, src in enumerate(sources):
        engines.checkpoint(stop)
        p = Path(src)
        if not p.is_absolute() or str(p).startswith("\\\\") or p.is_symlink() or not p.is_file():
            raise ValueError("References must be regular local files.")
        ext = p.suffix.lower()
        if ext not in IMAGE | VIDEO | AUDIO:
            raise ValueError(f"Unsupported reference type: {ext}")
        total += p.stat().st_size
        if total > 250_000_000:
            raise ValueError("References may total up to 250 MB per version.")
        target = folder / f"reference-{index+1:02}{ext}"
        shutil.copyfile(p, target)
        refs.append(target)
    return refs


def create(lib: Library, request, stop, progress):
    prompt = request["prompt"].strip()
    if not prompt or len(prompt)>6000:
        raise ValueError("Describe the lifeform in 1–6,000 characters.")
    prior = lib.verify(lib.get(request["parent"])) if request.get("parent") else None
    name = (prior["name"] if prior else request["name"]).strip()
    if not name or len(name)>60 or any(ord(c)<32 for c in name):
        raise ValueError("Use a name of 1–60 printable characters.")
    owner = prior["owner"] if prior else new_id()
    revision = new_id()
    folder = lib.folder(owner, revision)
    folder.mkdir(parents=True, exist_ok=False)
    try:
        progress("RIISHE", "Reading your description")
        old_refs = [str(Path(prior["folder"]) / f) for f in prior["references"]] if prior else []
        new_refs = request.get("references", [])
        paths = _copy_refs(old_refs + new_refs, folder, stop)
        visuals = [p for p in paths if p.suffix in IMAGE | VIDEO]
        audio = [p for p in paths if p.suffix in AUDIO]
        refs = {}
        if visuals:
            progress("JAZMII" if any(p.suffix in VIDEO for p in visuals) else "LAXII", "Measuring visual references")
            # When replacing the concept guide, the newest user-selected still
            # should condition the new image, without discarding older views.
            fresh = [p for p in paths[len(old_refs):] if p in visuals]
            refs = references.analyze(fresh + [p for p in visuals if p not in fresh], folder)
        scope = request.get("scope","traits")
        if scope not in ("traits","voice","concept"):
            raise ValueError("Choose traits, voice or concept.")
        if prior and scope in ("voice","concept"):
            plan = {k:prior[k] for k in ("spec","personality","planner","constraints")}
            plan["checks"] = [f"Regenerated only the {scope}. Rig parameters are unchanged."]
        else:
            plan = design.design(prompt, stop, prior=prior, refs=refs if not prior or new_refs else {},
                                 tint=request.get("color"), use_ai=request.get("ai",True),
                                 freeform=request.get("freeform",False))
        spec = plan["spec"]
        history = (prior["edits"] + [{"scope":scope, "instruction":prompt}]) if prior else []
        description = prior["description"] if prior else prompt
        concept_path = folder / "concept.png"
        previous = Path(prior["folder"]) if prior else None
        preserve = prior and scope != "concept"
        if preserve and (previous / "concept.png").is_file():
            shutil.copyfile(previous / "concept.png", concept_path)
            if scope=="traits":
                plan["checks"].append("The earlier concept image was retained. Review the updated rig in 3D.")
        elif not preserve and request.get("concept",True):
            progress("LAXII","Rendering a 512 px concept locally")
            visual_prompt = description if not prior else prompt + ", " + description
            init = refs.get("init_image")
            if prior and (previous / "concept.png").is_file() and not new_refs:
                init = previous / "concept.png"
            engines.concept("Character design, single subject, " + visual_prompt +
                            ", full body, centered, beautifully lit, detailed, plain background",
                            concept_path, spec["seed"], stop, init)
        progress("NIIKI", "Assembling geometry, materials and joints")
        if prior and scope != "traits":
            for asset in ("character.glb","portrait.png","side.png","back.png"):
                if (previous / asset).is_file():
                    shutil.copyfile(previous / asset, folder / asset)
            geometry = prior["geometry"]
        else:
            geometry = render.assemble(spec, folder, stop)
        progress("JAZMII","Binding movement and expressions")
        motion = {"speed":spec["speed"], "expressions":EXPRESSION,"rig":"bean.rig.v1"}
        (folder / "motion.json").write_text(json.dumps(motion,indent=2),encoding="utf-8")
        progress("GANZII", "Preparing a consistent voice")
        if prior and scope != "voice":
            profile = prior["voice"]
            shutil.copyfile(previous / "voice.wav", folder / "voice.wav")
        else:
            supplied_voice = [p for p in paths[len(old_refs):] if p in audio]
            profile = voice.make_profile(owner,prompt,reference=supplied_voice[-1] if supplied_voice else None)
            voice.synthesize(f"Hello, I'm {name}. It's good to meet you!", folder / "voice.wav",
                             profile, emotion="happy", cancel=stop)
        progress("GIFTZ","Checking the assembled assets")
        for f in ("portrait.png","character.glb","motion.json","voice.wav"):
            if (folder / f).stat().st_size < 32:
                raise ValueError(f"Invalid output: {f}")
        if any(spec[k]!=v for k,v in plan["constraints"].items()):
            raise ValueError("The rig did not preserve the explicit trait constraints.")
        hashes = {f.name:digest(f) for f in folder.iterdir() if f.is_file()}
        engines.checkpoint(stop)
        manifest = dict(id=revision, owner=owner, name=name, description=description, edits=history,
                        parent=prior["id"] if prior else None, voice=profile, motion=motion, geometry=geometry,
                        references=[p.name for p in paths], hashes=hashes, concept=concept_path.is_file(),
                        behavior={"idle":"calmness","listening":"listening","working":"concentration"},
                        capabilities=["RIISHE","LAXII","JAZMII","NIIKI","GIFTZ","GANZII"],**plan)
        progress("RIISHE","Saving a draft for review")
        return lib.save_draft(manifest)
    except BaseException:
        # This directory is a fresh random UUID, never an existing revision or a user path.
        if folder.parent == lib.root / "identities" / owner and folder.name == revision:
            shutil.rmtree(folder, ignore_errors=True)
        raise
