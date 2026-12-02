extends SceneTree
const Journal = preload("res://scripts/creature/approval_journal.gd")

func _initialize() -> void:
	if not OS.has_feature("linux"):
		print("M523 BOOT IDENTITY: skipped outside Linux")
		quit(0)
		return
	var journal := Journal.new()
	var pid := OS.get_process_id()
	var identity := journal._process_identity(pid)
	var parts := identity.split(":")
	if parts.size() != 2 or parts[0] != _read_boot_id() or not parts[1].is_valid_int():
		_fail("procfs instance is not boot-bound")
		return
	if journal._owner_status({"pid": pid, "process_start_ticks": identity}) != "live":
		_fail("live owner identity rejected")
		return
	var old_boot := "00000000-0000-4000-8000-000000000001:" + parts[1]
	if journal._owner_status({"pid": pid, "process_start_ticks": old_boot}) != "stale":
		_fail("same PID and ticks across a new boot treated as live")
		return
	if journal._owner_status({"pid": pid, "process_start_ticks": parts[1]}) != "unknown":
		_fail("old PID and ticks incorrectly trusted")
		return
	if journal._owner_status({"pid": 2147483647, "process_start_ticks": parts[1]}) != "stale":
		_fail("provably dead legacy owner cannot be reclaimed")
		return
	print("M523 BOOT IDENTITY: live, different boot, legacy live/dead owner passed")
	quit(0)

func _read_boot_id() -> String:
	var file := FileAccess.open("/proc/sys/kernel/random/boot_id", FileAccess.READ)
	return file.get_line().strip_edges() if file != null else ""

func _fail(message: String) -> void:
	push_error(message)
	quit(2)
