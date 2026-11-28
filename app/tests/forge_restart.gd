extends SceneTree
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Store = preload("res://scripts/forge/blueprint_store.gd")
func _initialize() -> void:
	var test_root := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data_root := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if test_root.is_empty() or not data_root.begins_with(test_root + "/"):
		printerr("Unsafe test user-data directory")
		quit(2); return
	var store = Store.new("user://forge_restart")
	var args := OS.get_cmdline_user_args()
	if args.size() != 1: quit(2); return
	if args[0] == "write":
		var model := Blueprint.fresh()
		model.name = "Restart specimen"
		model.components.append(Blueprint.component("wing"))
		var result: Dictionary = store.save(model, 0)
		print("FORGE_RESTART_WRITE ", result.error)
		quit(0 if result.error.is_empty() else 1)
	elif args[0] == "read":
		var ids: PackedStringArray = store.list_ids()
		if ids.size() != 1: quit(1); return
		var result: Dictionary = store.load_latest(ids[0])
		var ok: bool = result.error.is_empty() and result.blueprint.id == ids[0] and result.blueprint.name == "Restart specimen" and result.blueprint.components.size() == 1 and result.blueprint.components[0].kind == "wing"
		print("FORGE_RESTART_READ ", "PASS" if ok else "FAIL")
		quit(0 if ok else 1)
	else: quit(2)
