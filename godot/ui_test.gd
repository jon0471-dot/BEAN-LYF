extends SceneTree
## Run only via tests/test_ui.py with a disposable BEAN_HOME and export destination.
var app
var failed := false
var errors := []
var results := {}

func _initialize() -> void:
	_run.call_deferred()

func _event(_runtime: String, data: Dictionary) -> void:
	if data.event == "error":
		errors.append(data.message)
	if data.event == "result":
		results[data.op] = data

func _until(test: Callable, step: String, seconds:=40) -> bool:
	var until := Time.get_ticks_msec()+seconds*1000
	while not test.call() and errors.is_empty() and Time.get_ticks_msec() < until:
		await process_frame
	if not test.call() or not errors.is_empty():
		printerr("FAILED: ",step," / ",errors," / ",app.status.text)
		failed = true
		quit(1)
		return false
	print("PASS: ",step)
	return true

func _run() -> void:
	var home := OS.get_environment("BEAN_HOME")
	var target := OS.get_environment("BEAN_UI_EXPORT")
	if home.is_empty() or target.is_empty() or FileAccess.file_exists(home.path_join("library.sqlite3")):
		quit(3)
		return
	app = load("res://main.tscn").instantiate()
	root.add_child(app)
	app.bridge.received.connect(_event)
	if not await _until(func(): return app.load_state, "Agent bridge startup"):
		return
	app._options()
	app._dismiss()
	app._expressions()
	app._react("curiosity")
	app._desktop()
	app._dismiss()
	app._system()
	app._dismiss()
	app.with_concept = false
	app.with_ai = false
	app.name_field.text = "Pico"
	app.name_field.text_changed.emit("Pico")
	app.prompt.text = "A four-armed lilac glider with round ears, a yellow scarf, wings and a soft voice."
	app.prompt_value = app.prompt.text
	app.main_action.pressed.emit()
	if not await _until(func(): return app.mode=="review", "Creator bridge, saved draft & review"):
		return
	if not await _until(func(): return app.draft.name=="Pico" and app.stage.rig._arms.size()==4, "Rebuild from generated identity",2):
		return
	app._toggle_view()
	if not await _until(func(): return app.stage.flat, "2D portrait",2):
		return
	app._toggle_view()
	app._sample()
	if not await _until(func(): return app.audio.playing and app.envelope.size()>2, "Voice playback and amplitude envelope",10):
		return
	app._end_audio()
	app.main_action.pressed.emit()
	if not await _until(func(): return app.mode=="chat" and app.active.approved, "Approved companion"):
		return
	app._tools()
	app._dismiss()
	app._voice_chat()
	app._dismiss()
	app._float_companion()
	app.floating.position = Vector2i(-30000,-30000)
	await create_timer(0.35).timeout
	if not await _until(func(): return app.floating.visible and root.mode==Window.MODE_MINIMIZED,
			"Floating companion while minimized",4):
		return
	app.floating.stop_requested.emit()
	app.floating.return_requested.emit()
	if not await _until(func(): return not app.floating.visible and root.mode!=Window.MODE_MINIMIZED,
			"Return from floating mode",4):
		return
	app._library()
	app._dismiss()
	app._hint("Create a happy sound effect")
	app.speak = false
	app.main_action.pressed.emit()
	if not await _until(func(): return results.has("ask") and results.ask.ok, "Agent task submitted by the composer"):
		return
	app.export_project = results.ask.folder.replace("\\","/").get_file()
	app.export_identity = app.active.id
	app._save_bundle(target)
	if not await _until(func(): return results.has("export") and FileAccess.file_exists(results.export.folder.path_join("manifest.json")), "Verified file export"):
		return
	app._dismiss()
	app._preview(app.active.id)
	if not await _until(func(): return app.mode=="review", "Library selection"):
		return
	app._edit()
	app.scope = 1
	app.prompt_value = "A deep voice"
	app.main_action.pressed.emit()
	if not await _until(func(): return app.mode=="review" and app.draft.version==2 and app.active.version==1, "Revision isolation"):
		return
	app._open_chat()
	app._stop()
	await process_frame
	quit(0)
