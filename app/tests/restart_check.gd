extends SceneTree
const Store = preload("res://scripts/settings_store.gd")
func _initialize() -> void:
	var test_root := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data_root := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if test_root.is_empty() or not data_root.begins_with(test_root + "/"):
		printerr("Unsafe test user-data directory; refusing to run")
		quit(2)
		return
	var args := OS.get_cmdline_user_args()
	var store = Store.new("user://restart_test")
	if args.size() == 1 and args[0] == "write":
		var err: Error = store.save_settings({"text_scale": 125, "start_page": "settings"}, 0)
		print("RESTART_WRITE ", err)
		quit(0 if err == OK else 1)
	elif args.size() == 1 and args[0] == "stale":
		var err: Error = store.save_settings({"text_scale": 100, "start_page": "home"}, 0)
		print("RESTART_STALE ", "PASS" if err == ERR_ALREADY_IN_USE else "FAIL")
		quit(0 if err == ERR_ALREADY_IN_USE else 1)
	elif args.size() == 1 and args[0] == "unreadable":
		var result: Dictionary = store.load_settings()
		var err: Error = store.save_settings({"text_scale": 100, "start_page": "home"}, 0)
		var ok: bool = not result["writable"] and err != OK
		print("RESTART_UNREADABLE ", "PASS" if ok else "FAIL", " writable=", result["writable"], " error=", err, " warning=", result["warning"])
		quit(0 if ok else 1)
	elif args.size() == 1 and args[0] == "read":
		var result: Dictionary = store.load_settings()
		var ok: bool = result["values"] == {"text_scale": 125, "start_page": "settings"}
		print("RESTART_READ ", "PASS" if ok else "FAIL")
		quit(0 if ok else 1)
	else:
		printerr("Expected write, stale, unreadable or read")
		quit(2)
