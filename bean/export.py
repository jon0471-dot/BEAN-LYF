"""Verified, local-only export of an approved revision and its optional project."""

from __future__ import annotations

import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile
from threading import Event

from .engines import checkpoint
from .parts import FIELDS, PALETTE, SHAPES
from .storage import Library, new_id, valid_id

_REQUIRED = {"character.glb", "portrait.png", "motion.json", "voice.wav"}
_IDENTITY = _REQUIRED | {"side.png", "back.png", "concept.png"}
_PROJECT = {"character.glb","object.glb", "portrait.png", "side.png", "back.png", "image.png", "sound.wav",
            "narration.wav", "introduction.mp4", "function.py", "unverified.py.txt", "index.html"}
_TEXT_ONLY = {"function.py", "index.html"}
_PROJECT_OUTPUTS = {name + ".txt" if name in _TEXT_ONLY else name for name in _PROJECT}
_REFERENCE = re.compile(r"reference-(?:0[1-9]|1[0-2])\.(?:png|webp|jpe?g|mp4|webm|mov|mkv|wav|mp3|flac|ogg|m4a)")
_SPEC = {"color", "accent", "eyes", "belly", "ears", "tail", "wings", "horns", "antennae",
         "hair", "scarf", "robot", "spots", "arms", "legs", "eye_count", "head_scale", "body_scale",
         "speed", "leg_length", "arm_length", "ear_length", "seed", "nose", "face_shape", "hair_color", "parts"}
_VOICE = {"engine", "variant", "pitch", "rate", "range", "chime_hz"}


def _linked(info):
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def _folder(value) -> Path:
    """Reject network paths before touching them and inspect each directory component."""
    path = Path(value)
    if (not path.is_absolute() or str(value).startswith(("\\\\", "//")) or ".." in path.parts
            or any(":" in part or part.endswith((" ", ".")) for part in path.parts[1:])):
        raise ValueError("Choose an absolute local folder without parent traversal or device paths.")
    if os.name == "nt" and (not re.fullmatch(r"[A-Za-z]:", path.drive)
                             or ctypes.windll.kernel32.GetDriveTypeW(path.anchor) != 3):
        raise ValueError("Choose a folder on a fixed local disk.")
    for component in (*reversed(path.parents), path):
        try:
            info = component.lstat()
        except OSError as error:
            raise ValueError("The selected folder or source is unavailable.") from error
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            raise ValueError("Folders cannot contain links or reparse points.")
    return path.resolve(strict=True)


def _regular(path: Path):
    _folder(path.parent)
    try:
        info = path.lstat()
    except OSError as error:
        raise ValueError(f"Missing bundle asset {path.name}.") from error
    if _linked(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not info.st_size:
        raise ValueError(f"Expected a nonempty, unlinked regular file for {path.name}.")
    return info


def _stream(source, stop, target=None):
    before = _regular(source)
    digest = hashlib.sha256()
    with source.open("rb") as stream:
        if not os.path.samestat(before, os.fstat(stream.fileno())):
            raise ValueError("The source was replaced while opening it.")
        while chunk := stream.read(1024 * 1024):
            checkpoint(stop)
            digest.update(chunk)
            if target is not None:
                target.write(chunk)
    after = _regular(source)
    if not os.path.samestat(before, after) or (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
        raise ValueError("The source changed during export.")
    return digest.hexdigest()


def _read_json(source):
    if _regular(source).st_size > 256 * 1024:
        raise ValueError("The source manifest is too large.")
    data = json.loads(source.read_bytes())
    if not isinstance(data, dict):
        raise ValueError("Invalid source manifest.")
    return data


def _project_files(root, identity, project):
    base = _folder(root / "projects" / identity["owner"] / valid_id(project))
    report = _read_json(base / "result.json")
    names, hashes = report.get("files"), report.get("hashes")
    if (report.get("ok") is not True or report.get("owner", identity["owner"]) != identity["owner"]
            or report.get("identity_id", identity["id"]) != identity["id"]
            or not isinstance(names, list) or not names
            or any(not isinstance(name, str) or name not in _PROJECT for name in names)
            or len(names) != len(set(names))):
        raise ValueError("Choose a completed project from this approved revision.")
    if "hashes" in report and (not isinstance(hashes, dict) or set(hashes) != set(names)
                               or any(not isinstance(h, str) or not re.fullmatch("[0-9a-f]{64}", h)
                                      for h in hashes.values())):
        raise ValueError("Incomplete project hashes.")
    for name in names:
        output = name + ".txt" if name in _TEXT_ONLY else name
        yield base / name, "project/" + output, hashes[name] if hashes is not None else None


def _check_parts(parts):
    # Saved parts are already in rig units. Re-running the planner's centi-unit
    # conversion here would shrink them on each export.
    if not isinstance(parts, list) or len(parts) > 12:
        raise ValueError("Invalid number of additional rig parts.")
    for part in parts:
        if (not isinstance(part, dict) or part.keys() != FIELDS.keys()
                or part["parent"] not in ("Head", "Spine") or part["shape"] not in SHAPES
                or type(part["mirror"]) is not bool or not isinstance(part["name"], str)
                or not re.fullmatch(r"[\w -]{1,35}", part["name"]) or not isinstance(part["color"], str)
                or (part["color"] not in PALETTE and not re.fullmatch("#[0-9a-fA-F]{6}", part["color"]))):
            raise ValueError("Invalid attachment metadata.")
        for key, low, high in (("size", .03, 2.1), ("position", -1.45, 1.45), ("rotation", -180, 180)):
            vector = part[key]
            if not isinstance(vector, list) or len(vector) != 3 or not all(
                    type(x) in (int, float) and low <= x <= high for x in vector):
                raise ValueError("Invalid attachment vector.")


def _portable(identity, private):
    doc = {key: identity[key] for key in ("id", "name", "version", "schema", "personality",
                                          "capabilities", "motion", "behavior")}
    for section, fields in (("spec", _SPEC), ("voice", _VOICE)):
        doc[section] = {k: v for k, v in identity[section].items() if k in fields}
    _check_parts(doc["spec"].get("parts", []))
    if private:
        doc.update(description=identity["description"], edits=identity["edits"],
                   references=["references/" + name for name in identity["references"]])
    return doc


def _json_bytes(doc):
    return (json.dumps(doc, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")


def _permitted(name):
    section, separator, filename = name.partition("/")
    return bool(separator and (
        (section == "identity" and filename in _IDENTITY | {"identity.json"})
        or (section == "project" and filename in _PROJECT_OUTPUTS)
        or (section == "references" and _REFERENCE.fullmatch(filename))
    ))


def verify_bundle(folder, *, stop=None) -> dict:
    """Recheck portable payload hashes. A checksum does not authenticate the author."""
    stop = stop if stop is not None else Event()
    checkpoint(stop)
    root = _folder(folder)
    manifest = _read_json(root / "manifest.json")
    hashes = manifest.get("hashes")
    if (manifest.get("schema") != "bean.bundle.v1" or not isinstance(hashes, dict)
            or not {"identity/" + name for name in _REQUIRED | {"identity.json"}} <= hashes.keys()
            or any(not _permitted(name) for name in hashes)):
        raise ValueError("Invalid bundle manifest.")
    valid_id(manifest.get("identity_id"))
    for name, expected in hashes.items():
        if _stream(root / name, stop) != expected:
            raise ValueError(f"Bundle integrity check failed for {name}.")
    expected_dirs = {name.split("/")[0] for name in hashes}
    if {p.name for p in root.iterdir()} != expected_dirs | {"manifest.json"}:
        raise ValueError("Unexpected content in the bundle.")
    for section in expected_dirs:
        if {section + "/" + p.name for p in (root / section).iterdir()} != {
                name for name in hashes if name.startswith(section + "/")}:
            raise ValueError("Unexpected files in a bundle folder.")
    return manifest


def export_bundle(lib: Library, identity_id: str, destination: str, *, project: str = "",
                  include_references=False, stop=None) -> dict:
    """Write a fresh directory under an existing folder chosen in the trusted UI."""
    stop = stop if stop is not None else Event()
    checkpoint(stop)
    if not isinstance(destination, str) or type(include_references) is not bool or not isinstance(project, str):
        raise ValueError("Invalid folder, project or reference permission.")
    target = _folder(destination)
    root = _folder(lib.root)
    if target.is_relative_to(root):
        raise ValueError("Choose a destination outside the private lifeform library.")
    identity = lib.get(valid_id(identity_id))
    if identity["id"] != identity_id or not identity["approved"]:
        raise ValueError("Approve this lifeform revision before exporting it.")
    folder = _folder(lib.folder(identity["owner"], identity_id))
    hashes, refs = identity["hashes"], identity["references"]
    if (not isinstance(hashes, dict) or not _REQUIRED <= hashes.keys() or not isinstance(refs, list)
            or any(not isinstance(name, str) or not _REFERENCE.fullmatch(name) for name in refs)
            or not set(refs) <= hashes.keys() or not hashes.keys() <= _IDENTITY | set(refs) | {"reference-init.png"}):
        raise ValueError("Invalid identity asset list.")
    sources = []
    for name, expected in hashes.items():
        if name in _IDENTITY:
            sources.append((folder / name, "identity/" + name, expected))
        elif include_references and name in refs:
            sources.append((folder / name, "references/" + name, expected))
        elif _stream(folder / name, stop) != expected:
            raise ValueError("An original reference failed its integrity check.")
    if project:
        sources.extend(_project_files(root, identity, project))
    bundle = target / f"BEAN-LYF-{identity_id[:8]}-{new_id()[:12]}"
    manifest = {"schema": "bean.bundle.v1", "identity_id": identity_id, "project_id": project or None,
                "includes_references": include_references, "hashes": {}}
    with tempfile.TemporaryDirectory(prefix=".bean-export-", dir=target) as temporary:
        stage = _folder(temporary)
        for source, name, expected in sources:
            checkpoint(stop)
            out = stage / name
            out.parent.mkdir(exist_ok=True)
            _folder(out.parent)
            with out.open("xb") as stream:
                actual = _stream(source, stop, stream)
            if actual != expected and (expected is not None or not name.startswith("project/")):
                raise ValueError(f"Source integrity check failed for {name}.")
            manifest["hashes"][name] = actual
        spec = _json_bytes(_portable(identity, include_references))
        with (stage / "identity" / "identity.json").open("xb") as output:
            output.write(spec)
        manifest["hashes"]["identity/identity.json"] = hashlib.sha256(spec).hexdigest()
        with (stage / "manifest.json").open("xb") as output:
            output.write(_json_bytes(manifest))
        if verify_bundle(stage, stop=stop) != manifest:
            raise ValueError("The exported manifest changed before publication.")
        checkpoint(stop)
        if bundle.exists():
            raise ValueError("An export folder with this ID already exists.")
        stage.rename(bundle)
    return {"folder": str(bundle), "files": sorted([*manifest["hashes"], "manifest.json"])}
