extends SceneTree
## One process in a disposable-data concurrent write check.
const Store = preload("res://scripts/settings_store.gd")
func _initialize() -> void:
	var test_root := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data_root := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	var args := OS.get_cmdline_user_args()
	if test_root.is_empty() or not data_root.begins_with(test_root + "/") or args.size() != 2 or not args[0].is_valid_int() or args[1] not in ["home", "settings"]:
		printerr("Unsafe concurrent test arguments or user-data directory")
		quit(2)
		return
	var store = Store.new("user://race_" + args[0])
	var err: Error = store.save_settings({"text_scale": 110, "start_page": args[1]}, 0)
	if err == OK:
		print("RACE_SAVED ", args[1])
		quit(0)
	elif err == ERR_BUSY or err == ERR_ALREADY_IN_USE:
		print("RACE_REJECTED ", args[1])
		quit(3)
	else:
		printerr("Unexpected concurrent save error: ", err)
		quit(2)
