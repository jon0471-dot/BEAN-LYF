"""Explicit, one-time download of a hash-pinned multilingual whisper.cpp model."""
import argparse
from hashlib import file_digest, sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

MODEL = Path(__file__).resolve().parents[2] / ".models" / "ggml-tiny.bin"
TURBO = MODEL.with_name("ggml-large-v3-turbo-q5_0.bin")
MODELS = {
    "tiny": (MODEL, 78_000_000, "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"),
    "turbo": (TURBO, 575_000_000, "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"),
}


def install(size="tiny") -> None:
    model, limit, expected = MODELS[size]
    model.parent.mkdir(exist_ok=True)
    if model.exists():
        with model.open("rb") as source:
            if file_digest(source, "sha256").hexdigest() != expected:
                raise SystemExit(f"Unexpected model at {model}. Move it before reinstalling.")
        print("Verified", model)
        return
    with NamedTemporaryFile(dir=model.parent, delete=False) as out:
        temp = Path(out.name)
    try:
        digest = sha256()
        url = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/" + model.name
        with urlopen(url, timeout=90) as response, temp.open("wb") as out:
            while chunk := response.read(1024 * 1024):
                if out.tell() + len(chunk) > limit:
                    raise SystemExit("Unexpected Whisper model size.")
                out.write(chunk)
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise SystemExit("Whisper failed integrity verification.")
        temp.replace(model)
        print("Verified", model)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=MODELS, default="tiny")
    install(parser.parse_args().model)
