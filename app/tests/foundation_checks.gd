extends SceneTree

const Store = preload("res://scripts/settings_store.gd")
const SessionLogScript = preload("res://scripts/session_log.gd")
class UnreadableStore extends Store:
	func _open_directory() -> DirAccess:
		return null

class UnavailableLog extends SessionLogScript:
	func start() -> bool:
		return false

class UnwritableStore extends Store:
	func save_settings(_values: Dictionary, _expected_revision: int) -> Error:
		return ERR_FILE_CANT_WRITE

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
	check(store.save_settings({"text_scale": 999, "start_page": "home"}, 0) == ERR_INVALID_DATA, "invalid text scale is rejected")
	check(store.save_settings({"text_scale": 110, "start_page": "invalid"}, 0) == ERR_INVALID_DATA, "invalid start page is rejected")
	check(store.save_settings({"text_scale": 125, "start_page": "collection"}, 0) == OK, "valid settings snapshot saves")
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
	check(reloaded.save_settings({"text_scale": 110, "start_page": "home"}, recovered["revision"]) == OK, "save after recovery creates a new snapshot")
	check(FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 1)) and FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 2)), "recovery save preserves earlier snapshots")
	check(reloaded.save_settings(Store.DEFAULTS, 1) == ERR_ALREADY_IN_USE, "stale revision cannot overwrite newer settings")
	check(reloaded.load_settings()["values"] == {"text_scale": 110, "start_page": "home"}, "stale save preserves latest values")
	var lock_path := ProjectSettings.globalize_path(path.path_join(".settings-save-lock"))
	check(DirAccess.make_dir_absolute(lock_path) == OK, "test acquires writer lock")
	check(reloaded.save_settings(Store.DEFAULTS, 3) == ERR_BUSY, "another writer or interrupted lock blocks saving")
	check(DirAccess.dir_exists_absolute(lock_path), "store does not remove another writer lock")
	check(DirAccess.remove_absolute(lock_path) == OK, "test releases its own lock")
	var future := ConfigFile.new()
	future.set_value("settings", "schema", 99)
	future.save(path.path_join("settings_%020d.cfg" % 4))
	check(not reloaded.load_settings()["writable"] and reloaded.save_settings(Store.DEFAULTS, 4) == ERR_UNAVAILABLE, "future schema blocks writes")
	var blocker_path := path.path_join("not_a_directory")
	var blocker := FileAccess.open(blocker_path, FileAccess.WRITE)
	blocker.store_string("untouched")
	blocker.close()
	var blocked_store = Store.new(blocker_path.path_join("child"))
	check(not blocked_store.load_settings()["writable"] and blocked_store.save_settings(Store.DEFAULTS, 0) == ERR_UNAVAILABLE, "unavailable settings directory disables saving")
	check(FileAccess.get_file_as_string(blocker_path) == "untouched", "failed write preserves existing file")
	var unreadable = UnreadableStore.new(path)
	var unreadable_result: Dictionary = unreadable.load_settings()
	check(not unreadable_result["writable"] and unreadable_result["warning"].contains("cannot be read"), "unreadable snapshot directory disables saving instead of reporting empty defaults")
	check(unreadable.save_settings(Store.DEFAULTS, 0) == ERR_UNAVAILABLE, "unreadable snapshot directory cannot be overwritten")
	check(FileAccess.file_exists(path.path_join("settings_%020d.cfg" % 1)), "unreadable directory failure preserves earlier snapshot")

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
	scene.nav["data"].pressed.emit()
	check(scene.current_page == "data" and scene.pages["data"].visible and scene.data_status.text.contains("1 settings snapshot"), "local data navigation shows actual snapshot count")
	scene.refresh_data_button.pressed.emit()
	check(scene.data_status.text.contains("local log file"), "refresh reads actual local log status")
	scene.nav["settings"].pressed.emit()
	var other_store = Store.new()
	check(other_store.save_settings({"text_scale": 125, "start_page": "home"}, 1) == OK, "another instance saves newer settings")
	scene.scale_select.select(0)
	scene.save_button.pressed.emit()
	check(scene.save_message.text.contains("another instance") and scene.scale_select.get_selected_id() == 100, "UI reports stale settings without discarding edits")
	check(scene.store.load_settings()["values"]["text_scale"] == 125, "stale UI save does not overwrite newer settings")
	scene.reload_button.pressed.emit()
	check(scene.scale_select.get_selected_id() == 125 and scene.settings_revision == 2, "explicit reload refreshes settings and revision")
	scene.scale_select.select(1)
	scene.start_select.select(1)
	scene.save_button.pressed.emit()
	check(scene.settings_revision == 3 and scene.settings["text_scale"] == 110, "reloaded UI can save a new snapshot")
	var all_settings_ok := true
	for scale_index in range(3):
		for page_index in range(3):
			scene.scale_select.select(scale_index)
			scene.start_select.select(page_index)
			scene.save_button.pressed.emit()
			var expected := {"text_scale": [100, 110, 125][scale_index], "start_page": ["home", "collection", "settings"][page_index]}
			all_settings_ok = all_settings_ok and scene.store.load_settings()["values"] == expected and scene.page_title.get_theme_font_size("font_size") == roundi(25 * expected["text_scale"] / 100.0)
	check(all_settings_ok, "all nine settings combinations persist and apply their text scale")
	scene.scale_select.select(1)
	scene.start_select.select(1)
	scene.save_button.pressed.emit()
	scene.nav["home"].pressed.emit()
	check(scene.current_page == "home" and scene.pages["home"].visible, "overview navigation returns to the home page")
	var actual_store = scene.store
	scene.store = UnreadableStore.new(path)
	scene.nav["data"].pressed.emit()
	check(scene.data_status.text.contains("Snapshot count unavailable") and scene.data_status.text.contains("saving disabled"), "local-data page reports unreadable settings without claiming an empty directory")
	scene.store = actual_store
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
	var degraded = load("res://scenes/main.tscn").instantiate()
	degraded.logger = UnavailableLog.new()
	root.add_child(degraded)
	await process_frame
	check(degraded.start_warning.contains("Local log unavailable"), "startup displays a simulated local log failure")
	degraded.nav["settings"].pressed.emit()
	degraded.save_button.pressed.emit()
	check(degraded.save_message.text.contains("Settings saved, but the local log could not be written"), "save reports a simulated logging failure without denying saved settings")
	var prior_values: Dictionary = degraded.settings.duplicate()
	degraded.store = UnwritableStore.new()
	degraded.scale_select.select(2)
	degraded.save_button.pressed.emit()
	check(degraded.settings == prior_values and degraded.save_message.text.contains("Could not save settings"), "simulated save failure preserves active settings and displays an error")
	degraded.queue_free()
	await process_frame
	var future_scene = load("res://scenes/main.tscn").instantiate()
	future_scene.store = Store.new(path)
	root.add_child(future_scene)
	await process_frame
	check(future_scene.save_button.disabled and future_scene.start_warning.contains("newer version"), "future-schema settings disable the UI save control with a warning")
	future_scene.queue_free()
	await process_frame
	print("RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
