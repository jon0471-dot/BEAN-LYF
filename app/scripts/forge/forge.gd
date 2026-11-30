extends VBoxContainer
## Creature Forge: hierarchical blueprint editor with canvas interaction,
## editable animations and provisional local storage. No Life Engine.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Store = preload("res://scripts/forge/blueprint_store.gd")
const Interpreter = preload("res://scripts/forge/interpreter.gd")
const Preview = preload("res://scripts/forge/preview.gd")
const AnimationData = preload("res://scripts/forge/animation.gd")
const Repository = preload("res://scripts/data/repository.gd")
## Compatibility alias: the unified repository owns the creature store.
## Tests and legacy callers may still assign/read `store`; the setter
## keeps the repository in sync so both views share one store.
var _store = Store.new()
var store:
	set(value):
		_store = value
		if repo != null:
			repo.creatures = value
	get:
		return _store
var repo = null
var model: Dictionary = Blueprint.fresh()
var revision := 0
var selected := -1
var undo_stack: Array[Dictionary] = []
var redo_stack: Array[Dictionary] = []
var syncing := false
var pending_action := ""
var pending_value = null
var notice: Label
var prompt: TextEdit
var name_edit: LineEdit
var list: ItemList
var shape: OptionButton
var pattern: OptionButton
var kind: OptionButton
var fields: Dictionary = {}
var color_edit: LineEdit
var polygon_edit: LineEdit
var property_key: LineEdit
var property_value: LineEdit
var properties_label: Label
var library: OptionButton
var preview: Control
var confirm: ConfirmationDialog
var file_dialog: FileDialog
var idle_toggle: CheckButton
var part_actions: Array[Button] = []
var undo_button: Button
var redo_button: Button
var rotation_spin: SpinBox
var parent_select: OptionButton
var anim_select: OptionButton
var anim_play_button: Button
var anim_time_slider: HSlider
var anim_delete_button: Button
var anim_keyframe_button: Button
var reduced_toggle: CheckButton
var anim_playing := false
var anim_current_name := ""
var _drag_checkpointed := false

func _ready() -> void:
	repo = Repository.new()
	repo.creatures = _store
	theme = _make_theme()
	add_theme_constant_override("separation", 12)
	_build()
	_refresh_library()
	_sync()

func _style(bg: String, border: String, margin: int = 9) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = Color(bg)
	box.border_color = Color(border)
	box.set_border_width_all(1)
	box.set_corner_radius_all(5)
	box.content_margin_left = margin
	box.content_margin_right = margin
	box.content_margin_top = margin
	box.content_margin_bottom = margin
	return box

func _make_theme() -> Theme:
	var result := Theme.new()
	for control in ["Button", "OptionButton"]:
		result.set_stylebox("normal", control, _style("142231", "263c4b"))
		result.set_stylebox("hover", control, _style("1b3040", "39e6d0"))
		result.set_stylebox("pressed", control, _style("203a46", "39e6d0"))
		result.set_stylebox("disabled", control, _style("101c29", "263c4b"))
		result.set_stylebox("focus", control, _style("00000000", "9278ff", 0))
		result.set_color("font_color", control, Color("edf3f8"))
		result.set_color("font_hover_color", control, Color("39e6d0"))
		result.set_color("font_disabled_color", control, Color("637782"))
	for control in ["LineEdit", "TextEdit"]:
		result.set_stylebox("normal", control, _style("101c29", "263c4b"))
		result.set_stylebox("focus", control, _style("00000000", "9278ff", 0))
		result.set_color("font_color", control, Color("edf3f8"))
		result.set_color("font_placeholder_color", control, Color("93a8b8"))
	result.set_stylebox("panel", "ItemList", _style("101c29", "263c4b"))
	result.set_color("font_color", "ItemList", Color("edf3f8"))
	return result

func _title(text: String, size: int = 14) -> Label:
	var label := Label.new()
	label.text = text
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.add_theme_color_override("font_color", Color("edf3f8"))
	label.set_meta("base_font_size", size)
	label.add_theme_font_size_override("font_size", size)
	return label

func set_text_scale(percent: int) -> void:
	_scale_node(self, clampi(percent, 100, 125))

func _scale_node(node: Node, percent: int) -> void:
	if node is Label or node is Button or node is LineEdit or node is TextEdit or node is ItemList:
		var base := int(node.get_meta("base_font_size", 14))
		node.add_theme_font_size_override("font_size", roundi(base * percent / 100.0))
	for child in node.get_children():
		_scale_node(child, percent)

func _button(text: String, action: Callable) -> Button:
	var button := Button.new()
	button.text = text
	button.custom_minimum_size.y = 38
	button.pressed.connect(action)
	return button

func _build() -> void:
	add_child(_title("CREATURE FORGE  /  EARLY M2", 22))
	add_child(_title("Create editable 2D components locally. The keyword interpreter is not AI. Creature storage is provisional; the Life Engine is not implemented.", 13))
	prompt = TextEdit.new()
	prompt.placeholder_text = "Describe supported parts: a turquoise body and three eyes with two violet wings"
	prompt.custom_minimum_size.y = 70
	add_child(prompt)
	add_child(_button("Interpret description as a new draft", _ask_interpret))
	notice = _title("Start with a blank draft, or describe components above.", 12)
	add_child(notice)
	var controls := HBoxContainer.new()
	controls.add_theme_constant_override("separation", 8)
	add_child(controls)
	controls.add_child(_button("New blank", _ask_new))
	undo_button = _button("Undo", _undo)
	redo_button = _button("Redo", _redo)
	controls.add_child(undo_button)
	controls.add_child(redo_button)
	controls.add_child(_button("Save draft", _save))
	var identity := HBoxContainer.new()
	identity.add_theme_constant_override("separation", 8)
	add_child(identity)
	name_edit = LineEdit.new()
	name_edit.placeholder_text = "Creature name"
	name_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	identity.add_child(name_edit)
	identity.add_child(_button("Apply name", _apply_name))
	var columns := HBoxContainer.new()
	columns.add_theme_constant_override("separation", 14)
	add_child(columns)
	var editor := VBoxContainer.new()
	editor.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	editor.add_theme_constant_override("separation", 8)
	columns.add_child(editor)
	editor.add_child(_title("COMPONENTS  /  bottom to top", 12))
	list = ItemList.new()
	list.custom_minimum_size = Vector2(220, 130)
	list.item_selected.connect(_select)
	editor.add_child(list)
	kind = OptionButton.new()
	for item in Blueprint.KINDS: kind.add_item(item.capitalize())
	editor.add_child(kind)
	var parts := HBoxContainer.new()
	editor.add_child(parts)
	parts.add_child(_button("Add", _add_part))
	for entry in [["Remove", _remove_part], ["↑ layer", _move_up], ["↓ layer", _move_down]]:
		var button := _button(entry[0], entry[1])
		part_actions.append(button)
		parts.add_child(button)
	shape = OptionButton.new()
	for item in Blueprint.SHAPES: shape.add_item(item.capitalize())
	shape.item_selected.connect(_shape_changed)
	editor.add_child(_title("Shape"))
	editor.add_child(shape)
	pattern = OptionButton.new()
	for item in Blueprint.PATTERNS: pattern.add_item(item.capitalize())
	pattern.item_selected.connect(_pattern_changed)
	editor.add_child(_title("Pattern"))
	editor.add_child(pattern)
	for field in ["x", "y", "width", "height"]:
		var row := HBoxContainer.new()
		editor.add_child(row)
		var label := _title(field.capitalize())
		label.custom_minimum_size.x = 70
		row.add_child(label)
		var spin := SpinBox.new()
		spin.min_value = -500 if field in ["x", "y"] else 1
		spin.max_value = 500
		spin.step = 1
		spin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		spin.value_changed.connect(_number_changed.bind(field))
		row.add_child(spin)
		fields[field] = spin
	var rotation_row := HBoxContainer.new()
	editor.add_child(rotation_row)
	var rotation_label := _title("Rotation")
	rotation_label.custom_minimum_size.x = 70
	rotation_row.add_child(rotation_label)
	rotation_spin = SpinBox.new()
	rotation_spin.min_value = -180
	rotation_spin.max_value = 180
	rotation_spin.step = 1
	rotation_spin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rotation_spin.value_changed.connect(_rotation_changed)
	rotation_row.add_child(rotation_spin)
	editor.add_child(_title("Parent  /  empty means root"))
	parent_select = OptionButton.new()
	parent_select.item_selected.connect(_parent_changed)
	editor.add_child(parent_select)
	color_edit = LineEdit.new()
	color_edit.placeholder_text = "#RRGGBB"
	editor.add_child(color_edit)
	var color_button := _button("Apply color", _apply_color)
	part_actions.append(color_button)
	editor.add_child(color_button)
	polygon_edit = LineEdit.new()
	polygon_edit.placeholder_text = "Polygon x,y; x,y; x,y (each -1 to 1)"
	editor.add_child(polygon_edit)
	var polygon_button := _button("Apply custom polygon", _apply_polygon)
	part_actions.append(polygon_button)
	editor.add_child(polygon_button)
	var right := VBoxContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.add_theme_constant_override("separation", 8)
	columns.add_child(right)
	right.add_child(_title("LIVE 2D PREVIEW  /  drag to move, cyan dot resizes, violet dot rotates", 12))
	preview = Preview.new()
	preview.component_clicked.connect(_canvas_clicked)
	preview.component_moved.connect(_canvas_moved)
	preview.component_resized.connect(_canvas_resized)
	preview.component_rotated.connect(_canvas_rotated)
	preview.drag_finished.connect(_canvas_drag_finished)
	right.add_child(preview)
	idle_toggle = CheckButton.new()
	idle_toggle.text = "Idle motion preview"
	idle_toggle.toggled.connect(preview.set_idle)
	right.add_child(idle_toggle)
	right.add_child(_title("ANIMATION  /  editable tracks, deterministic playback", 12))
	anim_select = OptionButton.new()
	anim_select.add_item("None")
	for preset_name in ["idle", "blink", "bob", "turn", "move", "interact"]:
		anim_select.add_item(preset_name.capitalize())
	anim_select.item_selected.connect(_anim_selected)
	right.add_child(anim_select)
	var anim_row := HBoxContainer.new()
	anim_row.add_theme_constant_override("separation", 8)
	right.add_child(anim_row)
	anim_play_button = _button("Play", _anim_play_toggled)
	anim_row.add_child(anim_play_button)
	anim_time_slider = HSlider.new()
	anim_time_slider.min_value = 0.0
	anim_time_slider.max_value = 2.0
	anim_time_slider.step = 0.01
	anim_time_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	anim_time_slider.value_changed.connect(_anim_time_changed)
	anim_row.add_child(anim_time_slider)
	var anim_edit_row := HBoxContainer.new()
	anim_edit_row.add_theme_constant_override("separation", 8)
	right.add_child(anim_edit_row)
	anim_keyframe_button = _button("Add keyframe at playhead", _anim_add_keyframe)
	anim_edit_row.add_child(anim_keyframe_button)
	anim_delete_button = _button("Delete animation", _anim_delete)
	anim_edit_row.add_child(anim_delete_button)
	reduced_toggle = CheckButton.new()
	reduced_toggle.text = "Reduced motion (no animation playback)"
	reduced_toggle.toggled.connect(_reduced_toggled)
	right.add_child(reduced_toggle)
	right.add_child(_title("CUSTOM PROPERTY  /  text only", 12))
	property_key = LineEdit.new()
	property_key.placeholder_text = "Property name"
	right.add_child(property_key)
	property_value = LineEdit.new()
	property_value.placeholder_text = "Property value"
	right.add_child(property_value)
	right.add_child(_button("Set property", _set_property))
	right.add_child(_button("Remove property by name", _remove_property))
	properties_label = _title("No custom properties.", 12)
	right.add_child(properties_label)
	right.add_child(_title("SAVED DRAFTS  /  local snapshots", 12))
	library = OptionButton.new()
	right.add_child(library)
	right.add_child(_button("Refresh saved drafts", _refresh_library))
	right.add_child(_button("Open selected draft", _ask_open))
	right.add_child(_button("Import blueprint JSON", _import_dialog))
	right.add_child(_button("Export blueprint JSON", _export_dialog))
	confirm = ConfirmationDialog.new()
	confirm.title = "Replace this draft?"
	confirm.dialog_text = "The current draft and its undo history will be replaced. Save first if you want to keep changes."
	confirm.ok_button_text = "Replace draft"
	confirm.confirmed.connect(_confirmed)
	confirm.canceled.connect(_cancel)
	add_child(confirm)
	file_dialog = FileDialog.new()
	file_dialog.access = FileDialog.ACCESS_FILESYSTEM
	file_dialog.filters = PackedStringArray(["*.json ; Blueprint JSON"])
	file_dialog.file_selected.connect(_file_selected)
	file_dialog.dir_selected.connect(_export_selected)
	add_child(file_dialog)

func _checkpoint() -> void:
	undo_stack.append(model.duplicate(true))
	if undo_stack.size() > 100: undo_stack.pop_front()
	redo_stack.clear()

func _sync() -> void:
	syncing = true
	name_edit.text = model.name
	list.clear()
	for part in model.components:
		var prefix := "  ↳ " if not part.get("parent_id", "").is_empty() else ""
		list.add_item("%s%s · %s · %s" % [prefix, part.kind.capitalize(), part.shape, part.color])
	if selected >= model.components.size(): selected = model.components.size() - 1
	if selected >= 0:
		list.select(selected)
		var part: Dictionary = model.components[selected]
		shape.select(Blueprint.SHAPES.find(part.shape))
		pattern.select(Blueprint.PATTERNS.find(part.pattern))
		for field in fields: fields[field].set_value_no_signal(float(part[field]))
		rotation_spin.set_value_no_signal(float(part.get("rotation", 0.0)))
		_refresh_parent_options(part)
		color_edit.text = part.color
		var points: Array[String] = []
		for p in part.points: points.append("%s,%s" % [p[0], p[1]])
		polygon_edit.text = "; ".join(points)
	else:
		color_edit.text = ""
		polygon_edit.text = ""
		rotation_spin.set_value_no_signal(0.0)
		parent_select.clear()
		parent_select.add_item("None (root)")
	shape.disabled = selected < 0
	pattern.disabled = selected < 0
	for button in part_actions: button.disabled = selected < 0
	undo_button.disabled = undo_stack.is_empty()
	redo_button.disabled = redo_stack.is_empty()
	for field in fields: fields[field].editable = selected >= 0
	rotation_spin.editable = selected >= 0
	parent_select.disabled = selected < 0
	var property_lines: Array[String] = []
	for key in model.properties: property_lines.append(key + ": " + model.properties[key])
	properties_label.text = "\n".join(property_lines) if not property_lines.is_empty() else "No custom properties."
	preview.show_blueprint(model)
	preview.set_selected(selected)
	_refresh_animation_controls()
	syncing = false

func _refresh_parent_options(part: Dictionary) -> void:
	parent_select.clear()
	parent_select.add_item("None (root)")
	parent_select.set_item_metadata(0, "")
	var current: String = part.get("parent_id", "")
	var current_index := 0
	for i in range(model.components.size()):
		var candidate: Dictionary = model.components[i]
		if candidate.id == part.id:
			continue
		parent_select.add_item("%s · %s" % [candidate.kind.capitalize(), candidate.shape])
		parent_select.set_item_metadata(parent_select.item_count - 1, candidate.id)
		if candidate.id == current:
			current_index = parent_select.item_count - 1
	parent_select.select(current_index)

const PRESET_NAMES := ["idle", "blink", "bob", "turn", "move", "interact"]

func _animation_names() -> Array[String]:
	var names: Array[String] = []
	for preset_name in PRESET_NAMES:
		names.append(preset_name.capitalize())
	for anim in model.get("animations", []):
		if not anim.name.to_lower() in PRESET_NAMES:
			names.append(anim.name)
	return names

func _find_animation(name: String) -> Dictionary:
	for anim in model.get("animations", []):
		if anim.name == name:
			return anim
	return {}

func _refresh_animation_controls() -> void:
	anim_select.clear()
	anim_select.add_item("None")
	anim_select.set_item_metadata(0, "")
	for name in _animation_names():
		anim_select.add_item(name)
		anim_select.set_item_metadata(anim_select.item_count - 1, name)
	var index := 0
	for i in range(anim_select.item_count):
		if anim_select.get_item_metadata(i) == anim_current_name:
			index = i
			break
	anim_select.select(index)
	var active: Dictionary = _find_animation(anim_current_name)
	preview.set_animation(active)
	preview.set_playing(anim_playing and not active.is_empty())
	anim_play_button.text = "Pause" if anim_playing else "Play"
	anim_play_button.disabled = active.is_empty()
	anim_time_slider.max_value = float(active.get("duration", 2.0)) if not active.is_empty() else 2.0
	anim_time_slider.editable = not active.is_empty()
	anim_delete_button.disabled = active.is_empty()
	anim_keyframe_button.disabled = active.is_empty() or active.get("tracks", []).is_empty()

func _select(index: int) -> void:
	selected = index
	_sync()

func _add_part() -> void:
	if model.components.size() >= Blueprint.MAX_COMPONENTS:
		notice.text = "Maximum 64 components."
		return
	_checkpoint()
	model.components.append(Blueprint.component(Blueprint.KINDS[kind.selected]))
	selected = model.components.size() - 1
	_sync()

func _remove_part() -> void:
	if selected < 0: return
	_checkpoint()
	var removed_id: String = model.components[selected].id
	var removed_parent: String = model.components[selected].get("parent_id", "")
	model.components.remove_at(selected)
	# Reparent children of the removed component so the hierarchy stays valid.
	for part in model.components:
		if part.get("parent_id", "") == removed_id:
			part.parent_id = removed_parent
	_sync()

func _move_up() -> void:
	_move(1)
func _move_down() -> void:
	_move(-1)
func _move(delta: int) -> void:
	var target := selected + delta
	if selected < 0 or target < 0 or target >= model.components.size(): return
	_checkpoint()
	var part = model.components[selected]
	model.components[selected] = model.components[target]
	model.components[target] = part
	selected = target
	_sync()

func _shape_changed(index: int) -> void:
	if syncing or selected < 0: return
	if Blueprint.SHAPES[index] == "polygon" and model.components[selected].points.size() < 3:
		notice.text = "Enter at least three normalized points and choose Apply custom polygon."
		_sync()
		return
	_checkpoint()
	model.components[selected].shape = Blueprint.SHAPES[index]
	_sync()

func _pattern_changed(index: int) -> void:
	if syncing or selected < 0: return
	_checkpoint()
	model.components[selected].pattern = Blueprint.PATTERNS[index]
	_sync()

func _number_changed(value: float, field: String) -> void:
	if syncing or selected < 0: return
	_checkpoint()
	model.components[selected][field] = value
	undo_button.disabled = false
	redo_button.disabled = true
	preview.show_blueprint(model)

func _rotation_changed(value: float) -> void:
	if syncing or selected < 0: return
	_checkpoint()
	model.components[selected].rotation = value
	undo_button.disabled = false
	redo_button.disabled = true
	preview.show_blueprint(model)

func _parent_changed(index: int) -> void:
	if syncing or selected < 0: return
	var parent_id: String = parent_select.get_item_metadata(index)
	var candidate := model.duplicate(true)
	candidate.components[selected].parent_id = parent_id
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty():
		notice.text = error
		_sync()
		return
	_checkpoint()
	model = candidate
	_sync()

func _canvas_clicked(index: int) -> void:
	_drag_checkpointed = false
	if index >= 0:
		selected = index
		_sync()

func _canvas_drag_checkpoint() -> void:
	if not _drag_checkpointed:
		_checkpoint()
		_drag_checkpointed = true

func _canvas_moved(index: int, new_x: float, new_y: float) -> void:
	if index < 0 or index >= model.components.size(): return
	_canvas_drag_checkpoint()
	model.components[index].x = new_x
	model.components[index].y = new_y
	preview.show_blueprint(model)
	_sync_controls_only()

func _canvas_resized(index: int, new_width: float, new_height: float) -> void:
	if index < 0 or index >= model.components.size(): return
	_canvas_drag_checkpoint()
	model.components[index].width = new_width
	model.components[index].height = new_height
	preview.show_blueprint(model)
	_sync_controls_only()

func _canvas_rotated(index: int, new_rotation: float) -> void:
	if index < 0 or index >= model.components.size(): return
	_canvas_drag_checkpoint()
	model.components[index].rotation = new_rotation
	preview.show_blueprint(model)
	_sync_controls_only()

func _canvas_drag_finished() -> void:
	_drag_checkpointed = false
	_sync()

func _sync_controls_only() -> void:
	syncing = true
	if selected >= 0 and selected < model.components.size():
		var part: Dictionary = model.components[selected]
		for field in fields: fields[field].set_value_no_signal(float(part[field]))
		rotation_spin.set_value_no_signal(float(part.get("rotation", 0.0)))
	syncing = false

func _anim_selected(index: int) -> void:
	if syncing: return
	var name: String = anim_select.get_item_metadata(index)
	if name.is_empty():
		anim_current_name = ""
		anim_playing = false
		_refresh_animation_controls()
		return
	if not _find_animation(name).is_empty():
		anim_current_name = name
		preview.play_time = 0.0
		_refresh_animation_controls()
		return
	var preset_name: String = name.to_lower()
	var created: Dictionary = AnimationData.preset(preset_name, model)
	if created.is_empty():
		notice.text = "Preset '%s' needs a %s component." % [preset_name, "eye" if preset_name == "blink" else "body"]
		anim_current_name = ""
		_refresh_animation_controls()
		return
	_checkpoint()
	model.animations.append(created)
	anim_current_name = created.name
	_sync()

func _anim_delete() -> void:
	if anim_current_name.is_empty():
		return
	_checkpoint()
	for i in range(model.animations.size()):
		if model.animations[i].name == anim_current_name:
			model.animations.remove_at(i)
			break
	anim_current_name = ""
	anim_playing = false
	_sync()

func _anim_add_keyframe() -> void:
	var active: Dictionary = _find_animation(anim_current_name)
	if active.is_empty() or active.get("tracks", []).is_empty():
		return
	var time: float = anim_time_slider.value
	var track: Dictionary = active.tracks[0]
	var value := float(track.keyframes[track.keyframes.size() - 1].value)
	if selected >= 0 and selected < model.components.size():
		var part: Dictionary = model.components[selected]
		if part.id == track.component_id:
			value = float(part.get(track.property, value))
	var candidate := model.duplicate(true)
	for anim in candidate.animations:
		if anim.name == anim_current_name:
			var frames: Array = anim.tracks[0].keyframes
			frames.append(AnimationData.keyframe(time, value))
			frames.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a.time) < float(b.time))
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty():
		notice.text = error
		return
	_checkpoint()
	model = candidate
	_sync()

func _anim_play_toggled() -> void:
	anim_playing = not anim_playing
	_refresh_animation_controls()

func _anim_time_changed(value: float) -> void:
	preview.play_time = value
	preview.queue_redraw()

func _reduced_toggled(enabled: bool) -> void:
	preview.set_reduced_motion(enabled)

func open_draft(id: String) -> bool:
	var result: Dictionary = repo.load_creature(id)
	if not result.error.is_empty():
		notice.text = result.error
		return false
	model = result.blueprint
	revision = result.revision
	selected = -1
	undo_stack.clear()
	redo_stack.clear()
	anim_playing = false
	anim_current_name = ""
	notice.text = "Opened saved draft."
	_sync()
	return true

func _apply_name() -> void:
	var candidate := model.duplicate(true)
	candidate.name = name_edit.text.strip_edges()
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty(): notice.text = error; return
	_checkpoint()
	model = candidate
	_sync()

func _apply_color() -> void:
	if selected < 0: return
	var candidate := model.duplicate(true)
	candidate.components[selected].color = color_edit.text.strip_edges()
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty(): notice.text = error; return
	_checkpoint()
	model = candidate
	_sync()

func _apply_polygon() -> void:
	if selected < 0: return
	var points := []
	for pair in polygon_edit.text.split(";", false):
		var xy := pair.strip_edges().split(",", false)
		if xy.size() != 2 or not xy[0].strip_edges().is_valid_float() or not xy[1].strip_edges().is_valid_float():
			notice.text = "Enter points as x,y; x,y; x,y, between -1 and 1."
			return
		points.append([float(xy[0]), float(xy[1])])
	var candidate := model.duplicate(true)
	candidate.components[selected].shape = "polygon"
	candidate.components[selected].points = points
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty(): notice.text = error; return
	_checkpoint()
	model = candidate
	_sync()

func _set_property() -> void:
	var candidate := model.duplicate(true)
	candidate.properties[property_key.text.strip_edges()] = property_value.text
	var error: String = Blueprint.validate(candidate)
	if not error.is_empty(): notice.text = error; return
	_checkpoint()
	model = candidate
	_sync()
	notice.text = "Custom property saved in the draft."

func _remove_property() -> void:
	var key := property_key.text.strip_edges()
	if not model.properties.has(key):
		notice.text = "No property with that name."
		return
	_checkpoint()
	model.properties.erase(key)
	_sync()
	notice.text = "Custom property removed from the draft."

func _undo() -> void:
	if undo_stack.is_empty(): return
	redo_stack.append(model.duplicate(true))
	model = undo_stack.pop_back()
	_sync()
func _redo() -> void:
	if redo_stack.is_empty(): return
	undo_stack.append(model.duplicate(true))
	model = redo_stack.pop_back()
	_sync()

func _ask_new() -> void:
	_request_replace("new", null)
func _ask_interpret() -> void:
	if prompt.text.strip_edges().is_empty(): notice.text = "Enter a description first."; return
	if prompt.text.length() > 4000: notice.text = "Description is limited to 4000 characters."; return
	_request_replace("interpret", prompt.text)
func _ask_open() -> void:
	if library.selected < 0: notice.text = "No saved draft selected."; return
	_request_replace("open", library.get_item_metadata(library.selected))
func _request_replace(action: String, value) -> void:
	pending_action = action
	pending_value = value
	confirm.popup_centered()
func _cancel() -> void:
	pending_action = ""
	pending_value = null
func _confirmed() -> void:
	var action := pending_action
	var value = pending_value
	_cancel()
	var next: Dictionary
	var next_revision := 0
	var message := "New blank draft."
	if action == "new": next = Blueprint.fresh()
	elif action == "interpret":
		var parsed: Dictionary = Interpreter.interpret(value)
		next = parsed.blueprint
		message = "Understood: " + (", ".join(parsed.understood) if not parsed.understood.is_empty() else "none") + "\nUnsupported or unrecognized: " + (", ".join(parsed.unsupported) if not parsed.unsupported.is_empty() else "none")
	elif action == "open":
		var result: Dictionary = repo.load_creature(value)
		if not result.error.is_empty(): notice.text = result.error; return
		next = result.blueprint
		next_revision = result.revision
		message = "Opened saved draft."
	elif action == "import":
		var result: Dictionary = repo.import_blueprint(value)
		if not result.error.is_empty(): notice.text = result.error; return
		next = result.blueprint
		var existing_path: String = repo.creatures.directory.path_join(next.id)
		if DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(existing_path)):
			var existing: Dictionary = repo.load_creature(next.id)
			if not existing.error.is_empty():
				notice.text = "Existing creature cannot be read; import was not applied: " + existing.error
				return
			next_revision = existing.revision
			message = "Imported backup for review. Save creates a new snapshot for this existing ID."
		else:
			message = "Imported for review. Save creates a new local draft with this ID."
	else: return
	model = next
	revision = next_revision
	selected = -1
	undo_stack.clear()
	redo_stack.clear()
	anim_playing = false
	anim_current_name = ""
	notice.text = message
	_sync()

func _save() -> void:
	var result: Dictionary = repo.save_creature(model, revision)
	if not result.error.is_empty(): notice.text = result.error; return
	revision = result.revision
	notice.text = "Saved local draft snapshot %d." % revision
	if result.has("warning"): notice.text += " " + result.warning
	_refresh_library()
func _refresh_library() -> void:
	library.clear()
	for entry in repo.list_creatures():
		library.add_item((entry.name if not entry.has("error") else "Unreadable draft") + "  ·  " + entry.id.substr(0, 8))
		library.set_item_metadata(-1, entry.id)
func _import_dialog() -> void:
	file_dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	file_dialog.title = "Import blueprint JSON"
	file_dialog.popup_centered_ratio(0.75)
func _export_dialog() -> void:
	file_dialog.file_mode = FileDialog.FILE_MODE_OPEN_DIR
	file_dialog.title = "Choose a parent folder for a new export"
	file_dialog.popup_centered_ratio(0.75)
func _file_selected(path: String) -> void:
	if file_dialog.file_mode == FileDialog.FILE_MODE_OPEN_FILE:
		_request_replace("import", path)

func _export_selected(path: String) -> void:
	var result: Dictionary = repo.export_blueprint(model, path)
	notice.text = "Exported blueprint to " + result.path if result.error.is_empty() else result.error
