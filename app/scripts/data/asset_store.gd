extends RefCounted
## Local asset registration: copies user files into user://assets with a
## metadata manifest. No network, no execution. Assets are data only.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const MAX_BYTES := 8388608
const ALLOWED_EXTENSIONS := [".png", ".jpg", ".jpeg", ".webp", ".json", ".txt", ".ogg", ".wav"]
var directory: String

func _init(path: String = "user://assets") -> void:
	directory = path

func _ensure() -> Error:
	return DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory))

func import_file(source_path: String) -> Dictionary:
	if _ensure() != OK: return {"error": "Asset folder unavailable."}
	var source := FileAccess.open(source_path, FileAccess.READ)
	if source == null: return {"error": "Could not open source file."}
	var size := source.get_length()
	source.close()
	if size <= 0 or size > MAX_BYTES: return {"error": "Asset must be 1 byte to 8 MiB."}
	var file_name := source_path.get_file()
	var extension := file_name.get_extension().to_lower()
	if extension.is_empty() or not ALLOWED_EXTENSIONS.has("." + extension):
		return {"error": "Unsupported asset type."}
	var asset_id := Blueprint.uuid()
	var target := directory.path_join(asset_id + "." + extension)
	if FileAccess.file_exists(target): return {"error": "Asset already exists."}
	var data := FileAccess.get_file_as_bytes(source_path)
	if data.is_empty(): return {"error": "Could not read source file."}
	var output := FileAccess.open(target, FileAccess.WRITE)
	if output == null: return {"error": "Could not write asset."}
	output.store_buffer(data)
	output.flush()
	var error := output.get_error()
	output.close()
	if error != OK:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(target))
		return {"error": "Asset write failed; partial file removed."}
	var metadata := {"id": asset_id, "file": asset_id + "." + extension, "bytes": size, "extension": extension}
	var meta_path := directory.path_join(asset_id + ".meta.json")
	var meta_out := FileAccess.open(meta_path, FileAccess.WRITE)
	if meta_out == null: return {"error": "Asset copied but metadata could not be written."}
	meta_out.store_string(JSON.stringify(metadata, "  "))
	meta_out.close()
	return {"error": "", "asset": metadata}

func list_assets() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	if _ensure() != OK: return result
	var dir := DirAccess.open(directory)
	if dir == null: return result
	for file in dir.get_files():
		if file.ends_with(".meta.json"):
			var loaded := read_json(directory.path_join(file))
			if loaded.error.is_empty():
				result.append(loaded.asset)
	result.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.id < b.id)
	return result

func read_json(path: String) -> Dictionary:
	var input := FileAccess.open(path, FileAccess.READ)
	if input == null: return {"error": "Could not open file."}
	var text := input.get_as_text()
	input.close()
	var parser := JSON.new()
	if parser.parse(text) != OK: return {"error": "Invalid JSON."}
	var value = parser.data
	if typeof(value) != TYPE_DICTIONARY or not value.has_all(["id", "file", "bytes", "extension"]):
		return {"error": "Invalid asset metadata."}
	return {"asset": value, "error": ""}
