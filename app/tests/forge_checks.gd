extends SceneTree
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Store = preload("res://scripts/forge/blueprint_store.gd")
const Interpreter = preload("res://scripts/forge/interpreter.gd")
const Forge = preload("res://scripts/forge/forge.gd")
var passed := 0
var failed := 0
func check(ok: bool, message: String) -> void:
	if ok: passed += 1; print("PASS ", message)
	else: failed += 1; printerr("FAIL ", message)
func _initialize() -> void:
	call_deferred("_run")
func _run() -> void:
	var root_path := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if root_path.is_empty() or not data.begins_with(root_path + "/"):
		printerr("Unsafe test user-data directory")
		quit(2)
		return
	var model := Blueprint.fresh()
	check(Blueprint.validate(model).is_empty(), "empty abstract creature validates")
	model.components.append(Blueprint.component("body"))
	model.properties["role"] = "explorer"
	check(Blueprint.validate(model).is_empty(), "component and custom property validate")
	var bad := model.duplicate(true)
	bad.schema = 2
	check(not Blueprint.validate(bad).is_empty(), "future schema rejected")
	bad = model.duplicate(true); bad.components.append(bad.components[0].duplicate(true))
	check(not Blueprint.validate(bad).is_empty(), "duplicate component IDs rejected")
	bad = model.duplicate(true); bad.components[0].width = -1
	check(not Blueprint.validate(bad).is_empty(), "invalid dimensions rejected")
	bad = model.duplicate(true); bad.components[0].x = INF
	check(not Blueprint.validate(bad).is_empty(), "non-finite coordinates rejected")
	bad = model.duplicate(true); bad.components[0].kind = ["body"]
	check(not Blueprint.validate(bad).is_empty(), "wrong-type component kind rejected")
	bad = model.duplicate(true); bad.components[0] = null
	check(not Blueprint.validate(bad).is_empty(), "null component rejected")
	bad = model.duplicate(true); bad.properties = []
	check(not Blueprint.validate(bad).is_empty(), "wrong-type properties rejected")
	bad = model.duplicate(true); bad.components[0].color = "#123xyz"
	check(not Blueprint.validate(bad).is_empty(), "invalid colors rejected")
	bad = model.duplicate(true); bad.components[0].shape = "polygon"; bad.components[0].points = [[0,0],[0,0],[0,0]]
	check(not Blueprint.validate(bad).is_empty(), "degenerate polygon rejected")
	bad.components[0].points = [[-1,-1],[1,-1],[0,1]]
	check(Blueprint.validate(bad).is_empty(), "custom polygon validates")
	bad["executable"] = "unexpected"
	check(not Blueprint.validate(bad).is_empty(), "unknown top-level field rejected")
	bad = model.duplicate(true); bad.components[0].extra = "unsupported"
	check(not Blueprint.validate(bad).is_empty(), "unknown component field rejected")
	bad = model.duplicate(true); bad.components[0].shape = "polygon"; bad.components[0].points = [[-1,-1],[1,1],[-1,1],[1,-1]]
	check(not Blueprint.validate(bad).is_empty(), "self-intersecting polygon rejected")
	bad.components[0].points = [[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1],[0,-1]]
	check(not Blueprint.validate(bad).is_empty(), "polygon with touching or overlapping edges rejected")
	var complex := Blueprint.fresh()
	for i in range(64): complex.components.append(Blueprint.component("custom"))
	check(Blueprint.validate(complex).is_empty(), "64-component abstract creature validates")
	complex.components.append(Blueprint.component("custom"))
	check(not Blueprint.validate(complex).is_empty(), "component limit enforced")
	var store = Store.new("user://forge_test")
	var saved: Dictionary = store.save(model, 0)
	check(saved.error.is_empty(), "save structured draft")
	var loaded: Dictionary = store.load_latest(model.id)
	check(loaded.error.is_empty() and loaded.blueprint == model, "complete blueprint round trip")
	check(not store.save(model, 0).error.is_empty(), "stale save rejected")
	model.name = "Second"
	check(store.save(model, 1).error.is_empty(), "new revision saves")
	check(store.load_latest(model.id).blueprint.name == "Second", "latest version reloads")
	var snapshot_one: String = store.directory.path_join(model.id).path_join("snapshot_%020d.json" % 1)
	check(store.read_json(snapshot_one).blueprint.name == "Untitled", "older snapshot preserved")
	var damaged_model := Blueprint.fresh()
	check(store.save(damaged_model, 0).error.is_empty(), "create recovery test creature")
	var damaged_path: String = store.directory.path_join(damaged_model.id).path_join("snapshot_%020d.json" % 2)
	var damaged := FileAccess.open(damaged_path, FileAccess.WRITE); damaged.store_string("broken"); damaged.close()
	check(not store.load_latest(damaged_model.id).error.is_empty() and not store.save(damaged_model, 1).error.is_empty(), "damaged newest snapshot blocks save rather than losing data")
	check(FileAccess.file_exists(damaged_path) and FileAccess.file_exists(store.directory.path_join(damaged_model.id).path_join("snapshot_%020d.json" % 1)), "damaged and prior creature snapshots are retained")
	var exported: Dictionary = store.export_new(model, ProjectSettings.globalize_path("user://"))
	check(exported.error.is_empty() and store.read_json(exported.path).blueprint == model, "portable JSON export and import preserve blueprint")
	var second_export: Dictionary = store.export_new(model, ProjectSettings.globalize_path("user://"))
	check(second_export.error.is_empty() and second_export.path != exported.path and FileAccess.file_exists(exported.path), "export reserves a distinct folder without replacing previous exports")
	var bad_path := "user://invalid_import.json"
	var out := FileAccess.open(bad_path, FileAccess.WRITE); out.store_string("not json"); out.close()
	check(not store.read_json(bad_path).error.is_empty(), "invalid JSON rejected")
	out = FileAccess.open(bad_path, FileAccess.WRITE); out.store_string("x".repeat(262145)); out.close()
	check(not store.read_json(bad_path).error.is_empty(), "oversized input rejected")
	var parsed: Dictionary = Interpreter.interpret("a turquoise body and three eyes with two violet wings, telepathy")
	check(parsed.blueprint.components.size() == 6 and parsed.unsupported.has("telepathy"), "keyword parser creates editable components and discloses unknown terms")
	check(Blueprint.validate(parsed.blueprint).is_empty(), "interpreted blueprint validates")
	check(Interpreter.interpret("").blueprint.components.is_empty(), "empty description creates no invented parts")
	check(Interpreter.interpret("red").unsupported.has("unused modifier: red"), "unused description modifiers are disclosed")
	var ui = Forge.new()
	ui.store = Store.new("user://forge_ui")
	root.add_child(ui)
	await process_frame
	ui.set_text_scale(125)
	check(ui.get_child(0).get_theme_font_size("font_size") == 28, "Forge controls honor the workspace text scale")
	ui._add_part()
	check(ui.model.components.size() == 1 and ui.selected == 0, "UI adds a component")
	ui._number_changed(45, "x")
	ui.color_edit.text = "#ff0055"; ui._apply_color()
	ui.pattern.select(1); ui._pattern_changed(1)
	check(ui.model.components[0].x == 45 and ui.model.components[0].color == "#ff0055" and ui.model.components[0].pattern == "stripes", "UI edits position, color and pattern")
	ui._undo(); check(ui.model.components[0].pattern == "solid", "UI undo restores previous edit")
	ui._redo(); check(ui.model.components[0].pattern == "stripes", "UI redo reapplies edit")
	ui.polygon_edit.text = "-1,-1; 1,-1; 0,1"; ui._apply_polygon()
	check(ui.model.components[0].shape == "polygon", "UI creates a custom polygon")
	ui.kind.select(1); ui._add_part(); ui._move_down()
	check(ui.model.components[0].kind == "eye", "UI moves component layer")
	ui._remove_part(); check(ui.model.components.size() == 1, "UI removes selected component")
	ui.property_key.text = "purpose"; ui.property_value.text = "observer"; ui._set_property()
	check(ui.model.properties.get("purpose") == "observer" and ui.properties_label.text.contains("observer"), "UI sets and displays custom property")
	ui._remove_property(); check(not ui.model.properties.has("purpose"), "UI removes custom property")
	ui._save(); check(ui.revision == 1, "UI saves draft")
	var ui_export: Dictionary = ui.store.export_new(ui.model, ProjectSettings.globalize_path("user://"))
	ui.name_edit.text = "Edited"; ui._apply_name(); ui._save()
	ui._request_replace("import", ui_export.path); ui._confirmed(); ui.confirm.hide()
	check(ui.model.name == "Untitled" and ui.revision == 2, "import of an existing ID keeps latest revision for non-destructive restore")
	ui._save()
	check(ui.revision == 3 and ui.store.load_latest(ui.model.id).blueprint.name == "Untitled", "imported backup saves as a new revision")
	var id: String = ui.model.id
	ui._ask_new(); ui._cancel(); ui.confirm.hide()
	check(ui.model.id == id, "cancel new draft preserves current edits")
	ui._ask_new(); ui._confirmed(); ui.confirm.hide()
	check(ui.model.id != id and ui.model.components.is_empty(), "confirmed new draft generates a new identity")
	ui._refresh_library(); ui._ask_open(); ui._confirmed(); ui.confirm.hide()
	check(ui.model.id == id and ui.model.components.size() == 1, "UI reopens saved structured draft")
	ui.prompt.text = "red body and 3 eyes with impossible telepathy"
	ui._ask_interpret(); ui._confirmed(); ui.confirm.hide()
	check(ui.model.components.size() == 4 and ui.notice.text.contains("telepathy"), "UI exposes interpreter output and unsupported terms")
	ui.queue_free()
	await process_frame
	print("FORGE RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
