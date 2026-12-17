# Saving a portable bundle

Choose an approved revision and an existing folder on a fixed local disk outside the private BEAN LYF library. Each export gets a new folder. Files in earlier exports stay untouched.

## What travels with the lifeform

| Location | Contents |
| --- | --- |
| `identity/identity.json` | Revision ID, name, version, rig specification including attachments, personality, voice settings, motion, behavior and capabilities |
| `identity/` | Self-contained GLB, rendered views, movement settings, voice sample and the generated concept when present |
| `project/` | Optional completed project outputs for the selected lifeform, limited to supported images, models, audio, video and plain text |
| `references/` | Original reference files only when the caller explicitly enables private material |
| `manifest.json` | Bundle version, revision ID, optional project ID and SHA-256 hashes keyed by relative file name |

The default export omits the original prompt, edit instructions, reference files, normalized reference image, conversation history, logs, original project reports and local source paths. The lifeform's name, personality, appearance, generated media and any chosen project content can still reveal information about the user. Review them before sharing.

Generated Python and HTML are copied as `function.py.txt` and `index.html.txt`. Nothing in the bundle is executed. The export is a collection of portable assets. It does not include the engine, models, a running agent or an automatic import operation.

## API and integrity

`export_bundle(lib, identity_id, destination, project="", include_references=False, stop=None)` takes an approved revision ID and a user-selected destination. The optional project value is the 32-character ID of a completed project within the same owner's library. A project path is rejected. The current worker always omits private material. An explicit API call with `include_references=True` adds original references, the creation prompt and edit instructions. Conversation history is always omitted.

The exporter rejects network or device paths, mapped network drives, parent traversal, symlinks, directory junctions, other Windows reparse points and multiply linked source files. It verifies identity hashes and checks each project report for success and a permitted file list. New project reports bind the outputs to the owner, revision and original hashes. Legacy reports without those fields allow verification of the copied bytes only.

The exporter writes into a temporary sibling folder and rereads every file before renaming the folder into place. A cancellation or validation error stops publication. The result contains the absolute output `folder` and a list of relative `files`. Run `bean.export.verify_bundle(folder)` to check the payload again. Hashes detect changes when the manifest is trusted. They cannot establish authorship or protect against simultaneous replacement of a manifest and its contents.

## Tests

Run `.\.venv\Scripts\python.exe -m unittest -v tests.test_export` to test local exports with real rendered assets and an agent-generated chime. Set `$env:BEAN_FULL_TESTS = '1'` to include local model generation of attachment geometry, Python and HTML. The hard-link and junction tests need a host that permits creating those disposable filesystem objects.
