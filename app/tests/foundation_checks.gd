extends SceneTree

const Store = preload("res://scripts/settings_store.gd")
var passed := 0
var failed := 0

func _initialize() -> void:
	call_deferred("_run")

func check(condition: bool, description: String) -> void:
	if condition:
		passed += 1
		print("PASS ", description)
	else:
		failed += 1
		printerr("FAIL ", description)

func _run() -> void:
	var test_root := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data_root := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if test_root.is_empty() or not data_root.begins_with(test_root + "/"):
		printerr("Unsafe test user-data directory; refusing to run")
		quit(2)
		return
	var path := "user://test_snapshot_%d_%08x" % [int(Time.get_unix_time_from_system()), randi()]
	var store = Store.new(path)
	var loaded: Dictionary = store.load_settings()
	check(loaded["values"] == Store.DEFAULTS and loaded["writable"], "fresh settings default safely")
	check(store.save_settings({"text_scale": 999, "start_page": "home"}) == ERR_INVALID_DATA, "invalid text scale is rejected")
	check(store.save_settings({"text_scale": 110, "start_page": "invalid"}) == ERR_INVALID_DATA, "invalid start page is rejected")
	check(store.save_settings({"text_scale": 125, "start_page": "collection"}) == OK, "valid settings snapshot saves")
	var reloaded = Store.new(path)
	check(reloaded.load_settings()["values"] == {"text_scale": 125, "start_page": "collection"}, "new store instance reads saved values")
	var invalid := ConfigFile.new()
	invalid.set_value("settings", "schema", 1)
	invalid.set_value("settings", "text_scale", 999)
	invalid.set_value("settings", "start_page", "home")
	invalid.save(path.path_join("settings_%020d.cfg" % 2))
	var recovered: Dictionary = reloaded.load_settings()
	check(recovered["values"]["text_scale"] == 125 and not recovered["warning"].is_empty(), "damaged latest snapshot falls back without overwriting")
	check(FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 2)), "damaged snapshot remains intact")
	check(reloaded.save_settings({"text_scale": 110, "start_page": "home"}) == OK, "save after recovery creates a new snapshot")
	check(FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 1)) and FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 2)), "recovery save preserves earlier snapshots")
	var future := ConfigFile.new()
	future.set_value("settings", "schema", 99)
	future.save(path.path_join("settings_%020d.cfg" % 4))
	check(not reloaded.load_settings()["writable"] and reloaded.save_settings(Store.DEFAULTS) == ERR_UNAVAILABLE, "future schema blocks writes")
	var blocker_path := path.path_join("not_a_directory")
	var blocker := FileAccess.open(blocker_path, FileAccess.WRITE)
	blocker.store_string("untouched")
	blocker.close()
	var blocked_store = Store.new(blocker_path.path_join("child"))
	check(not blocked_store.load_settings()["writable"] and blocked_store.save_settings(Store.DEFAULTS) == ERR_UNAVAILABLE, "unavailable settings directory disables saving")
	check(FileAccess.get_file_as_string(blocker_path) == "untouched", "failed write preserves existing file")

	var scene = load("res://scenes/main.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	check(scene.current_page == "home", "native shell starts on overview by default")
	scene.nav["collection"].pressed.emit()
	check(scene.current_page == "collection" and scene.pages["collection"].visible and not scene.pages["home"].visible, "collection navigation switches the visible page")
	scene.nav["settings"].pressed.emit()
	check(scene.current_page == "settings" and scene.pages["settings"].visible, "settings navigation switches the visible page")
	scene._navigate("not-a-page")
	check(scene.current_page == "settings", "unknown navigation target is ignored")
	scene.scale_select.select(1)
	scene.start_select.select(1)
	scene.save_button.pressed.emit()
	check(scene.settings["text_scale"] == 110 and scene.settings["start_page"] == "collection", "settings UI saves selected values")
	check(scene.store.load_settings()["values"] == scene.settings, "settings UI saved a readable snapshot")
	scene.queue_free()
	await process_frame
	var second = load("res://scenes/main.tscn").instantiate()
	root.add_child(second)
	await process_frame
	check(second.current_page == "collection" and second.settings["text_scale"] == 110, "new shell instance restores settings and startup navigation")
	second.queue_free()
	await process_frame
	var log_dir := DirAccess.open("user://logs")
	var log_files := log_dir.get_files() if log_dir != null else PackedStringArray()
	var found_session := false
	for name in log_files:
		var contents := FileAccess.get_file_as_string("user://logs/" + name)
		if contents.contains("START") and contents.contains("SETTINGS_SAVED") and contents.contains("SHUTDOWN"):
			found_session = true
	check(found_session, "session log records fixed startup, save and shutdown events")
	print("RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
