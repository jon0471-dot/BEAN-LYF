extends Node

signal received(mode: String, data: Dictionary)
var processes := {}
var buffers := {}
var heartbeat := 0.0


func start(mode: String) -> bool:
	if processes.has(mode):
		return true
	var root := ProjectSettings.globalize_path("res://").trim_suffix("/").get_base_dir()
	var python := root.path_join(".venv/Scripts/python.exe")
	if not FileAccess.file_exists(python):
		received.emit(mode, {"event":"error","message":"Python environment missing. Run Setup.ps1 first."})
		return false
	var result := OS.execute_with_pipe(python, ["-X", "utf8", "-u", root.path_join("worker.py"), mode], false)
	if result.is_empty():
		received.emit(mode, {"event":"error","message":"Could not launch the " + mode + " process."})
		return false
	processes[mode] = result
	buffers[mode] = PackedByteArray()
	return true


func send(mode: String, request: Dictionary) -> void:
	if not start(mode):
		return
	var pipe: FileAccess = processes[mode].stdio
	pipe.store_string(JSON.stringify(request) + "\n")
	if pipe.get_error() != OK:
		received.emit(mode, {"event":"error","message":"The local worker could not receive this request."})


func _process(delta: float) -> void:
	heartbeat += delta
	if heartbeat >= 2.0 and processes.has("agent"):
		heartbeat = 0.0
		send("agent", {"op":"ping"})
	for mode in processes.keys():
		var child: Dictionary = processes[mode]
		var pipe: FileAccess = child.stdio
		var buf: PackedByteArray = buffers[mode]
		for n in 16:
			var chunk := pipe.get_buffer(65536)
			if chunk.is_empty():
				break
			buf.append_array(chunk)
			var end := buf.find(10)
			while end != -1:
				var line := buf.slice(0,end).get_string_from_utf8().strip_edges()
				buf = buf.slice(end+1)
				if not line.is_empty():
					var obj = JSON.parse_string(line)
					if obj is Dictionary:
						received.emit(mode, obj)
				end = buf.find(10)
		buffers[mode] = buf
		var errors: PackedByteArray = child.stderr.get_buffer(16384)
		if errors.size():
			printerr(errors.get_string_from_utf8())
		if not OS.is_process_running(child.pid):
			processes.erase(mode)
			buffers.erase(mode)
			received.emit(mode, {"event":"error","message":"The " + mode + " process stopped. Check the local installation."})


func _exit_tree() -> void:
	for mode in processes.keys():
		send(mode, {"op":"quit"})
		processes[mode].stdio.close()
