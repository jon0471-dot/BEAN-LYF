# M8.5 — Tiny-SD candidate assessment (not model acceptance)

**Assessment date:** 2026-12-07  
**Candidate:** `segmind/tiny-sd`  
**Decision:** Conditionally compatible for a conversion-and-benchmark trial; **not approved, installed, locked or operational**.

This is a reproducible candidate review, not a model release. No checkpoint, runtime executable or converted weight file was downloaded or added to this repository.

## 1. Immutable source identity

| Field | Recorded value |
|---|---|
| Publisher / repository | `segmind/tiny-sd` |
| Immutable Hugging Face revision | `cad0bd7495fa6c4bcca01b19a723dc91627fe84f` |
| Task / pipeline | Text-to-image / Diffusers `StableDiffusionPipeline` |
| Declared model license | `creativeml-openrail-m` |
| Repository snapshot size shown by Hugging Face | 1.06 GB |
| Converted single-file SHA-256 | **Not available — no conversion performed** |
| Measured minimum RAM / free VRAM | **Unknown — no benchmark performed** |

The 1.06 GB figure describes the Hugging Face repository snapshot. It is not a measured converted-checkpoint size, installed footprint, peak RAM requirement or speed estimate. The snapshot contains separate Diffusers components (scheduler, text encoder, tokenizer, U-Net and VAE) plus metadata and image files.

Source: https://huggingface.co/segmind/tiny-sd/tree/cad0bd7495fa6c4bcca01b19a723dc91627fe84f

## 2. Runtime-format compatibility

The BEAN LYF image adapter deliberately accepts only a single-file SD1-family `.safetensors` model with image-only modality, a LAXII capability, runtime `sd-cli`, and a curator-approved immutable `ImageModelLock`.

The `stable-diffusion.cpp` conversion guide at the exact runtime source revision pinned by M8.1 lists `segmind/tiny-sd` among SD1.x tiny-U-Net candidates. It says this family needs conversion; it is not a ready-to-install single-file checkpoint. The documented preparation is:

1. Resolve the Diffusers pipeline from the immutable model revision, not a mutable `main` reference.
2. Make each U-Net parameter tensor contiguous before saving the pipeline with safe serialization.
3. Convert the prepared Diffusers directory with the Diffusers `convert_diffusers_to_original_stable_diffusion.py` script, using `--half --use_safetensors`, to create a single `.safetensors` checkpoint.
4. Pin and record the exact conversion-script revision and its dependencies. The conversion guide's example references the Diffusers script from its moving `main` branch; that is an instruction example, not an immutable conversion-tool lock.
5. Run the repository's bounded safetensors-container validation and compute the SHA-256 of the final converted file.

Pinned runtime conversion reference: https://github.com/leejet/stable-diffusion.cpp/blob/6f3aac65c75655a78a07201433b9410a669f3040/docs/distilled_sd.md

**Assessment:** after the documented conversion, the expected artifact shape appears to fit the existing SD1 single-file contract. This is format-level compatibility only. It does not prove that a particular converted artifact loads or generates correctly with the pinned Windows CLI. That must be tested using the exact converted bytes and executable.

Do not apply the SDXS-only `--cfg-scale 1 --steps 1` recipe to Tiny-SD. The same upstream guide documents SDXS as a distinct model family with different mandatory sampling settings. Tiny-SD must be benchmarked using its own validated settings; no one-step behavior is assumed.

## 3. License and distribution gate

Hugging Face identifies the model as `creativeml-openrail-m`. This is not the runtime's MIT license and must not be described as unrestricted.

The CreativeML OpenRAIL-M terms include use-based restrictions and specific conditions when a model or derivative is redistributed. Those conditions include passing on the license, retaining applicable attribution notices, prominently identifying modified files, and including enforceable use restrictions and notice for downstream recipients. The restrictions cover, among other things, unlawful use, harm to minors, targeted harassment, harmful false or personal-identifying information, discrimination, certain high-impact automated decisions, medical advice, and specified justice / law-enforcement / immigration uses.

Before approving this candidate:
- the owner must explicitly accept the model license for the intended BEAN LYF use;
- legal review must decide whether any planned redistribution or installer workflow satisfies the license's downstream conditions;
- any distribution package must carry the required license text and notices, and must not silently bundle these weights.

Official license: https://huggingface.co/spaces/CompVis/stable-diffusion-license

This summary is an engineering review, not legal advice or a substitute for reading the complete license.

## 4. Required evidence before creating an ImageModelLock

Do not create a production lock with placeholders or guessed resource values. The following evidence is required for the exact converted artifact:

- Immutable model revision above and the pinned conversion-tool revision.
- Final converted checkpoint SHA-256, byte size and successful safetensors structural validation.
- Owner's explicit license decision and recorded redistribution decision.
- A `.bean-model.json` manifest and matching `ImageModelLock` whose source is `hf://segmind/tiny-sd@cad0bd7495fa6c4bcca01b19a723dc91627fe84f`, with exact artifact identity and measured resource requirements.
- A native Windows `sd-cli.exe` built from the M8.1-pinned runtime source, its separately measured executable SHA-256, and a successful CLI load/generation using the converted checkpoint.
- Measured cold-start and generation time, peak system RAM, GPU type / free VRAM where used, and failure behavior on the intended low-spec Windows baseline.
- A successful real-model integration run through `tests/test_laxii_real_inference.py`, validation of the stored PNG and provenance, and human review of the actual artwork.

The real integration test must use the explicit local environment variables documented in M8.2. A skipped test, fake CLI, synthetic PNG, installer smoke test or successful packaging run is not model inference evidence.

## 5. BEAN LYF safety and product boundaries

- Keep model download and conversion explicit and local; do not add an automatic fetch, bundled checkpoint or server dependency.
- Keep CPU as the default until measurements justify an opt-in device path. Do not infer performance from repository size or the paper's benchmark hardware.
- Do not populate `minimum_ram_bytes`, `cpu_fallback_ram_bytes` or `minimum_vram_bytes` from guesses.
- Keep generation outputs in `generated-unapproved`; do not change a companion's approved portrait or identity.
- LAXII must remain unverified until the exact native executable and converted model produce and persist a validated image through the real integration path.

## 6. Current disposition

**Candidate review recorded; acceptance blocked.** The next evidence-producing step requires an owner-approved local model conversion and license decision. Until then, the existing application continues without Tiny-SD, and no LAXII operational claim is made.
