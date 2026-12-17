# LAXII and JAZMII reference processing

The creation worker calls `analyze(paths, output_dir)` in `bean/references.py` with approved local copies. Originals remain separate from derived files.

* The first still image supplies a 512 × 512 RGB PNG for image conditioning. Its orientation is corrected, transparent margins are trimmed, aspect ratio is preserved and metadata is dropped.
* Each still contributes the same number of samples to the shared palette. The estimator excludes transparent pixels and likely solid backgrounds, weights the center and combines similar colors. It returns a primary color and, when the image has enough variation, a distinct accent.
* For motion, FFmpeg reads up to eight seconds of the first video stream at six frames per second. The median change in luminance between adjacent frames controls playback speed from 0.65× to 1.30×. Multiple clips contribute their median speed. With no stills, representative video frames also inform the palette.
* Audio references are passed separately to GANZII. No metadata, subtitles, embedded instructions or remote URLs are used as commands.

These estimates need visual review. Busy backgrounds can distort the palette. Camera movement and lighting changes can affect speed. This stage does not recover a facial identity, infer a multiview mesh or reconstruct joint trajectories.

## Tests and provenance

Run `.venv\Scripts\python.exe -m unittest -v tests.test_references` from the project root. Tests include unequal-size views with transparent and opaque backgrounds, a real photograph, rejected inputs and two actual MPEG-4 clips encoded and decoded by FFmpeg.

The photograph at `tests/fixtures/chelsea.png` is [Chelsea by Stefan van der Walt](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.chelsea), released by the photographer under CC0. The [unaltered scikit-image v0.25.2 file](https://github.com/scikit-image/scikit-image/blob/v0.25.2/skimage/data/chelsea.png) has SHA-256 `596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb`. The measured palette on this machine was #97765d and #5a361d.
