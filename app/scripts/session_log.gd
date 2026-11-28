extends RefCounted
## Log fixed event codes only. Never write paths, settings values or user content.
var file: FileAccess

func start() -> bool:
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("user://logs")) != OK:
		return false
	var name := "session_%d_%08x.log" % [int(Time.get_unix_time_from_system()), randi()]
	var path := "user://logs/" + name
	if FileAccess.file_exists(path):
		return false
	file = FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return false
	return event("START")

func event(code: String) -> bool:
	if file == null or code not in ["START", "SETTINGS_SAVED", "SETTINGS_ERROR", "SETTINGS_RECOVERED", "SHUTDOWN"]:
		return false
	file.store_line("%s %s" % [Time.get_datetime_string_from_system(true), code])
	file.flush()
	return file.get_error() == OK

func finish() -> void:
	event("SHUTDOWN")
	if file != null:
		file.close()
		file = null
