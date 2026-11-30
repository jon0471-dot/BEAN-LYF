extends VBoxContainer
## M3 offline-first Creature Studio increment.
## Local grammar + procedural geometry + local project snapshots are real;
## external model/service rows remain explicitly unconfigured.
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Renderer3D = preload("res://scripts/render/creature_3d_renderer.gd")

const BG := Color("080d16")
const PANEL := Color("101c29")
const PANEL_ALT := Color("142231")
const BORDER := Color("263c4b")
const CYAN := Color("39e6d0")
const VIOLET := Color("9278ff")
const GREEN := Color("c6f36a")
const WHITE := Color("edf3f8")
const MUTED := Color("93a8b8")
const LUMA_PROMPT := (
	"Create LUMA, a small floating magical forest companion. It has six translucent turquoise fins, "
	+ "a soft rounded body, large expressive eyes and a glowing crystal core inside its chest. "
	+ "It moves gently, blinks, reacts when touched and explores its surroundings. "
	+ "Give it an original voice, soft movement sounds and glowing particle effects. "
	+ "Its personality is friendly, curious and cautious."
)

var project_store = null
var renderer = null
var current_project: Dictionary = {}
var current_revision := 0
var selected_component_id := ""
var undo_stack: Array[Dictionary] = []
var redo_stack: Array[Dictionary] = []
var prompt_input: TextEdit
var status_label: Label
var provider_label: Label
var hierarchy: ItemList
var component_label: Label
var x_spin: SpinBox
var y_spin: SpinBox
var z_spin: SpinBox
var sx_spin: SpinBox
var sy_spin: SpinBox
var sz_spin: SpinBox
var color_picker: ColorPickerButton
var project_select: OptionButton
var wireframe_button: CheckBox
var approve_part_button: Button
var approve_project_button: Button
var play_button: Button
var timeline_slider: HSlider
var timeline_readout: Label
var file_dialog: FileDialog
var import_dialog: FileDialog
var updating_inspector := false
var dragging_viewport := false
var last_mouse := Vector2.ZERO


func configure(store) -> void:
	project_store = store


func _ready() -> void:
	_build_ui()
	if project_store == null:
		status_label.text = "Local project storage is unavailable."
		return
	_refresh_project_list()


func _exit_tree() -> void:
	if renderer != null:
		renderer.dispose()


func set_text_scale(percent: int) -> void:
	var factor: float = float(percent) / 100.0
	for node in find_children("*", "Control", true, false):
		if node.has_meta("base_font_size"):
			node.add_theme_font_size_override(
				"font_size", roundi(float(node.get_meta("base_font_size")) * factor)
			)


func _panel() -> PanelContainer:
	var panel := PanelContainer.new()
	var style := StyleBoxFlat.new()
	style.bg_color = PANEL
	style.border_color = BORDER
	style.set_border_width_all(1)
	style.set_corner_radius_all(8)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 12
	style.content_margin_bottom = 12
	panel.add_theme_stylebox_override("panel", style)
	return panel


func _label(text: String, size: int = 13, color: Color = WHITE) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", size)
	label.set_meta("base_font_size", size)
	label.add_theme_color_override("font_color", color)
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	return label


func _button(text: String, accent: bool = false) -> Button:
	var button := Button.new()
	button.text = text
	button.custom_minimum_size.y = 36
	button.focus_mode = Control.FOCUS_ALL
	button.set_meta("base_font_size", 12)
	button.add_theme_color_override("font_color", BG if accent else WHITE)
	button.add_theme_color_override("font_hover_color", BG if accent else CYAN)
	var normal := StyleBoxFlat.new()
	normal.bg_color = CYAN if accent else PANEL_ALT
	normal.border_color = CYAN if accent else BORDER
	normal.set_border_width_all(1)
	normal.set_corner_radius_all(5)
	normal.content_margin_left = 10
	normal.content_margin_right = 10
	button.add_theme_stylebox_override("normal", normal)
	button.add_theme_stylebox_override("hover", normal.duplicate())
	return button


func _build_ui() -> void:
	add_theme_constant_override("separation", 12)
	var intro := _panel()
	add_child(intro)
	var intro_stack := VBoxContainer.new()
	intro_stack.add_theme_constant_override("separation", 8)
	intro.add_child(intro_stack)
	intro_stack.add_child(_label("CREATURE STUDIO  /  LOCAL PROCEDURAL WORKFLOW", 11, CYAN))
	intro_stack.add_child(
		_label(
			"Describe a creature. Build a procedural 3D draft, edit it, and save locally.",
			15,
			WHITE
		)
	)
	var prompt_row := HBoxContainer.new()
	prompt_row.add_theme_constant_override("separation", 10)
	intro_stack.add_child(prompt_row)
	prompt_input = TextEdit.new()
	prompt_input.custom_minimum_size = Vector2(0, 88)
	prompt_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	prompt_input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	prompt_input.placeholder_text = "Describe anatomy, materials, personality, movement and audio."
	prompt_input.text = LUMA_PROMPT
	prompt_row.add_child(prompt_input)
	var prompt_actions := VBoxContainer.new()
	prompt_actions.custom_minimum_size.x = 174
	prompt_row.add_child(prompt_actions)
	var build_button := _button("BUILD LOCAL DRAFT", true)
	build_button.pressed.connect(_build_from_prompt)
	prompt_actions.add_child(build_button)
	var example_button := _button("LOAD LUMA EXAMPLE")
	example_button.pressed.connect(func() -> void: prompt_input.text = LUMA_PROMPT)
	prompt_actions.add_child(example_button)
	project_select = OptionButton.new()
	project_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	project_select.item_selected.connect(_load_selected_project)
	prompt_actions.add_child(project_select)
	status_label = _label("No unsaved draft yet. The example prompt is editable.", 12, MUTED)
	intro_stack.add_child(status_label)

	var workspace := HBoxContainer.new()
	workspace.add_theme_constant_override("separation", 12)
	workspace.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	add_child(workspace)
	var viewport_panel := _panel()
	viewport_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	viewport_panel.size_flags_stretch_ratio = 2.0
	workspace.add_child(viewport_panel)
	var viewport_stack := VBoxContainer.new()
	viewport_stack.add_theme_constant_override("separation", 8)
	viewport_panel.add_child(viewport_stack)
	var viewport_heading := HBoxContainer.new()
	viewport_stack.add_child(viewport_heading)
	viewport_heading.add_child(_label("3D PREVIEW  /  SHADED + WIRE", 10, CYAN))
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	viewport_heading.add_child(spacer)
	wireframe_button = CheckBox.new()
	wireframe_button.text = "Wireframe"
	wireframe_button.toggled.connect(_toggle_wireframe)
	viewport_heading.add_child(wireframe_button)
	renderer = Renderer3D.new()
	var viewport_control: SubViewportContainer = renderer.create_canvas()
	viewport_control.size_flags_vertical = Control.SIZE_EXPAND_FILL
	viewport_control.gui_input.connect(_viewport_input)
	viewport_stack.add_child(viewport_control)

	var tools_column := VBoxContainer.new()
	tools_column.custom_minimum_size.x = 260
	tools_column.size_flags_horizontal = Control.SIZE_FILL
	tools_column.add_theme_constant_override("separation", 10)
	workspace.add_child(tools_column)
	var hierarchy_panel := _panel()
	tools_column.add_child(hierarchy_panel)
	var hierarchy_stack := VBoxContainer.new()
	hierarchy_stack.add_theme_constant_override("separation", 6)
	hierarchy_panel.add_child(hierarchy_stack)
	hierarchy_stack.add_child(_label("COMPONENT HIERARCHY", 10, CYAN))
	hierarchy = ItemList.new()
	hierarchy.custom_minimum_size = Vector2(0, 128)
	hierarchy.item_selected.connect(_select_component)
	hierarchy_stack.add_child(hierarchy)
	component_label = _label("Select a generated part to inspect it.", 11, MUTED)
	hierarchy_stack.add_child(component_label)
	var inspector_grid := GridContainer.new()
	inspector_grid.columns = 2
	inspector_grid.add_theme_constant_override("h_separation", 8)
	inspector_grid.add_theme_constant_override("v_separation", 4)
	hierarchy_stack.add_child(inspector_grid)
	for pair in [
		["X", "x"], ["Y", "y"], ["Z", "z"], ["Scale X", "sx"], ["Scale Y", "sy"], ["Scale Z", "sz"]
	]:
		inspector_grid.add_child(_label(pair[0], 11, MUTED))
		var spin := SpinBox.new()
		spin.min_value = -10.0 if pair[1] in ["x", "y", "z"] else 0.05
		spin.max_value = 10.0
		spin.step = 0.05
		spin.value_changed.connect(_inspector_changed)
		inspector_grid.add_child(spin)
		match pair[1]:
			"x":
				x_spin = spin
			"y":
				y_spin = spin
			"z":
				z_spin = spin
			"sx":
				sx_spin = spin
			"sy":
				sy_spin = spin
			"sz":
				sz_spin = spin
	var color_row := HBoxContainer.new()
	color_row.add_child(_label("Material colour", 11, MUTED))
	color_picker = ColorPickerButton.new()
	color_picker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	color_picker.color_changed.connect(_color_changed)
	color_row.add_child(color_picker)
	hierarchy_stack.add_child(color_row)
	var component_actions := HBoxContainer.new()
	component_actions.add_theme_constant_override("separation", 6)
	var regenerate := _button("RESET PART")
	regenerate.pressed.connect(_regenerate_selected)
	component_actions.add_child(regenerate)
	approve_part_button = _button("APPROVE PART")
	approve_part_button.pressed.connect(_approve_selected)
	component_actions.add_child(approve_part_button)
	hierarchy_stack.add_child(component_actions)

	var production_panel := _panel()
	tools_column.add_child(production_panel)
	var production_stack := VBoxContainer.new()
	production_stack.add_theme_constant_override("separation", 6)
	production_panel.add_child(production_stack)
	production_stack.add_child(_label("PRODUCTION / HONEST STATUS", 10, CYAN))
	provider_label = _label(
		(
			"Local parser uses deterministic rules. Geometry is procedural, not GIFTZ/NIIKI output. "
			+ "Animation is root bob/sway; no skeletal rig.\n"
			+ "RIISHE Chat: separate local workspace · GIFTZ Coding: not connected · LAXII Image: not connected.\n"
			+ "JAZMII Video: deployment unverified · NIIKI 3D/VFX: no verified runtime.\n"
			+ "GANGZII: speech documented, creature SFX unverified. Agents disconnected; "
			+ "no prompts transmitted."
		),
		10,
		MUTED
	)
	production_stack.add_child(provider_label)

	var timeline_panel := _panel()
	add_child(timeline_panel)
	var timeline_row := HBoxContainer.new()
	timeline_row.add_theme_constant_override("separation", 8)
	timeline_panel.add_child(timeline_row)
	play_button = _button("PLAY IDLE")
	play_button.pressed.connect(_toggle_play)
	timeline_row.add_child(play_button)
	var timeline_title := _label("ANIMATION  /  IDLE BOB + SWAY", 10, CYAN)
	timeline_row.add_child(timeline_title)
	timeline_slider = HSlider.new()
	timeline_slider.min_value = 0.0
	timeline_slider.max_value = 2.4
	timeline_slider.step = 0.01
	timeline_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	timeline_slider.value_changed.connect(_seek_animation)
	timeline_row.add_child(timeline_slider)
	timeline_readout = _label("0.00 s", 10, MUTED)
	timeline_row.add_child(timeline_readout)
	var file_actions := HBoxContainer.new()
	file_actions.add_theme_constant_override("separation", 8)
	var undo_button := _button("UNDO")
	undo_button.pressed.connect(_undo)
	file_actions.add_child(undo_button)
	var redo_button := _button("REDO")
	redo_button.pressed.connect(_redo)
	file_actions.add_child(redo_button)
	approve_project_button = _button("APPROVE PROJECT")
	approve_project_button.pressed.connect(_approve_project)
	file_actions.add_child(approve_project_button)
	var save_button := _button("SAVE PROJECT", true)
	save_button.pressed.connect(_save_project)
	file_actions.add_child(save_button)
	var import_button := _button("IMPORT JSON")
	import_button.pressed.connect(_import_project)
	file_actions.add_child(import_button)
	var export_button := _button("EXPORT JSON")
	export_button.pressed.connect(_export_project)
	file_actions.add_child(export_button)
	add_child(file_actions)
	import_dialog = FileDialog.new()
	import_dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	import_dialog.access = FileDialog.ACCESS_FILESYSTEM
	import_dialog.add_filter("*.json", "BEAN LYF portable creature project")
	import_dialog.file_selected.connect(_import_selected_path)
	add_child(import_dialog)
	file_dialog = FileDialog.new()
	file_dialog.file_mode = FileDialog.FILE_MODE_SAVE_FILE
	file_dialog.access = FileDialog.ACCESS_FILESYSTEM
	file_dialog.add_filter("*.json", "BEAN LYF portable creature project")
	file_dialog.file_selected.connect(_export_selected_path)
	add_child(file_dialog)


func _build_from_prompt() -> void:
	var parsed: Dictionary = Spec.parse_prompt(prompt_input.text)
	if not parsed.error.is_empty():
		status_label.text = parsed.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	_record_undo()
	current_project = parsed.project
	current_revision = 0
	selected_component_id = ""
	undo_stack.clear()
	redo_stack.clear()
	var rendered: Dictionary = renderer.render(current_project)
	if not rendered.error.is_empty():
		status_label.text = "Build failed: " + rendered.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	_refresh_hierarchy()
	_refresh_project_list()
	status_label.text = (
		"%s · %d editable procedural mesh components · local-only draft; not saved yet."
		% [current_project.name, rendered.mesh_count]
	)
	status_label.add_theme_color_override("font_color", GREEN)


func _refresh_hierarchy() -> void:
	hierarchy.clear()
	if current_project.is_empty():
		return
	for component in current_project.procedural.components:
		var approved_mark := "✓ " if bool(component.get("approved", false)) else "· "
		hierarchy.add_item(approved_mark + str(component.name) + "  /  " + str(component.kind))
		hierarchy.set_item_metadata(hierarchy.item_count - 1, component.id)
	if approve_project_button != null:
		approve_project_button.text = (
			"REOPEN PROJECT" if current_project.get("approved", false) else "APPROVE PROJECT"
		)
	for i in range(hierarchy.item_count):
		if hierarchy.get_item_metadata(i) == selected_component_id:
			hierarchy.select(i)
			_select_component(i)
			break


func _select_component(index: int) -> void:
	if index < 0 or current_project.is_empty():
		return
	selected_component_id = str(hierarchy.get_item_metadata(index))
	var component := _find_component(selected_component_id)
	if component.is_empty():
		return
	updating_inspector = true
	component_label.text = (
		"%s  ·  %s  ·  %s" % [component.name, component.kind, component.mesh_kind]
	)
	approve_part_button.text = "UNAPPROVE PART" if component.approved else "APPROVE PART"
	x_spin.value = float(component.position[0])
	y_spin.value = float(component.position[1])
	z_spin.value = float(component.position[2])
	sx_spin.value = float(component.scale[0])
	sy_spin.value = float(component.scale[1])
	sz_spin.value = float(component.scale[2])
	color_picker.color = Color.from_string(str(component.color), CYAN)
	updating_inspector = false


func _find_component(component_id: String) -> Dictionary:
	if current_project.is_empty():
		return {}
	for component in current_project.procedural.components:
		if component.id == component_id:
			return component
	return {}


func _ensure_editable(component: Dictionary) -> bool:
	if current_project.get("approved", false):
		status_label.text = "Project approved: choose REOPEN PROJECT before editing."
		for i in range(hierarchy.item_count):
			if hierarchy.get_item_metadata(i) == selected_component_id:
				_select_component(i)
				break
		return false
	if component.get("approved", false):
		status_label.text = "Component approved: choose UNAPPROVE PART before editing."
		for i in range(hierarchy.item_count):
			if hierarchy.get_item_metadata(i) == selected_component_id:
				_select_component(i)
				break
		return false
	return true


func _inspector_changed(_value: float) -> void:
	if updating_inspector or selected_component_id.is_empty():
		return
	var component := _find_component(selected_component_id)
	if component.is_empty() or not _ensure_editable(component):
		return
	var new_position := [x_spin.value, y_spin.value, z_spin.value]
	var new_scale := [sx_spin.value, sy_spin.value, sz_spin.value]
	if component.position == new_position and component.scale == new_scale:
		return
	_record_undo()
	component.position = new_position
	component.scale = new_scale
	_render_current()


func _color_changed(color: Color) -> void:
	if updating_inspector or selected_component_id.is_empty():
		return
	var component := _find_component(selected_component_id)
	if component.is_empty() or not _ensure_editable(component):
		return
	_record_undo()
	component.color = color.to_html(false)
	_render_current()


func _render_current() -> void:
	var result: Dictionary = renderer.render(current_project)
	if not result.error.is_empty():
		status_label.text = "Preview refused: " + result.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	_refresh_hierarchy()
	for i in range(hierarchy.item_count):
		if hierarchy.get_item_metadata(i) == selected_component_id:
			hierarchy.select(i)
			_select_component(i)
			break
	status_label.text = "Unsaved local edit · %d procedural components." % result.mesh_count
	status_label.add_theme_color_override("font_color", Color("ffcc7a"))


func _regenerate_selected() -> void:
	if current_project.is_empty() or selected_component_id.is_empty():
		status_label.text = "Select a component before resetting it to its generated definition."
		return
	var component := _find_component(selected_component_id)
	if component.is_empty() or not _ensure_editable(component):
		return
	var baseline: Dictionary = {}
	for original in current_project.procedural.baseline_components:
		if original.id == selected_component_id:
			baseline = original
			break
	if component.is_empty() or baseline.is_empty():
		status_label.text = "No original procedural definition is available for this component."
		return
	_record_undo()
	for i in range(current_project.procedural.components.size()):
		if current_project.procedural.components[i].id == selected_component_id:
			current_project.procedural.components[i] = baseline.duplicate(true)
			break
	_render_current()


func _approve_selected() -> void:
	if current_project.is_empty() or selected_component_id.is_empty():
		status_label.text = "Select a component before changing its approval."
		return
	if current_project.get("approved", false):
		status_label.text = "Reopen the approved project before changing component approval."
		return
	var component := _find_component(selected_component_id)
	if component.is_empty():
		return
	_record_undo()
	component.approved = not bool(component.get("approved", false))
	current_project.validation.approval = (
		"component_approved_by_user" if component.approved else "pending"
	)
	_refresh_hierarchy()
	status_label.text = (
		"%s %s locally. Save the project to persist this state."
		% [component.name, "approved" if component.approved else "reopened for editing"]
	)
	status_label.add_theme_color_override("font_color", GREEN if component.approved else MUTED)


func _approve_project() -> void:
	if current_project.is_empty():
		status_label.text = "Build a creature before changing project approval."
		return
	_record_undo()
	var reopening: bool = bool(current_project.get("approved", false))
	current_project.approved = not reopening
	for component in current_project.procedural.components:
		component.approved = not reopening
	current_project.validation.approval = "pending" if reopening else "approved_by_user"
	_refresh_hierarchy()
	status_label.text = (
		"Project reopened for editing."
		if reopening
		else "Project and current components approved. Save to persist approval."
	)
	status_label.add_theme_color_override("font_color", MUTED if reopening else GREEN)


func _record_undo() -> void:
	if current_project.is_empty():
		return
	undo_stack.append(current_project.duplicate(true))
	if undo_stack.size() > 40:
		undo_stack.pop_front()
	redo_stack.clear()


func _undo() -> void:
	if undo_stack.is_empty():
		status_label.text = "Nothing to undo."
		return
	redo_stack.append(current_project.duplicate(true))
	current_project = undo_stack.pop_back()
	_render_current()


func _redo() -> void:
	if redo_stack.is_empty():
		status_label.text = "Nothing to redo."
		return
	undo_stack.append(current_project.duplicate(true))
	current_project = redo_stack.pop_back()
	_render_current()


func _toggle_wireframe(enabled: bool) -> void:
	if renderer != null:
		renderer.set_wireframe(enabled)


func _toggle_play() -> void:
	var is_playing: bool = play_button.text == "PLAY IDLE"
	play_button.text = "PAUSE IDLE" if is_playing else "PLAY IDLE"
	if renderer != null:
		renderer.set_playing(is_playing)


func _seek_animation(seconds: float) -> void:
	if renderer != null:
		renderer.seek_animation(seconds)
	timeline_readout.text = "%.2f s" % seconds
	if play_button != null and play_button.text != "PAUSE IDLE":
		renderer.set_playing(false)


func _viewport_input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var mouse := event as InputEventMouseButton
		if mouse.button_index == MOUSE_BUTTON_LEFT:
			dragging_viewport = mouse.pressed
			last_mouse = mouse.position
		elif mouse.pressed and mouse.button_index == MOUSE_BUTTON_WHEEL_UP:
			renderer.zoom(-0.35)
		elif mouse.pressed and mouse.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			renderer.zoom(0.35)
	elif event is InputEventMouseMotion and dragging_viewport:
		var motion := event as InputEventMouseMotion
		renderer.orbit(motion.position - last_mouse)
		last_mouse = motion.position


func _refresh_project_list() -> void:
	if project_select == null or project_store == null:
		return
	project_select.clear()
	project_select.add_item("Open saved project…")
	project_select.set_item_metadata(0, "")
	for creature_id in project_store.list_ids():
		var loaded: Dictionary = project_store.load_latest(creature_id)
		if loaded.error.is_empty():
			project_select.add_item("%s  ·  rev %d" % [loaded.project.name, loaded.revision])
			project_select.set_item_metadata(project_select.item_count - 1, creature_id)
	project_select.select(0)


func _load_selected_project(index: int) -> void:
	if index <= 0:
		return
	var creature_id: String = str(project_select.get_item_metadata(index))
	var loaded: Dictionary = project_store.load_latest(creature_id)
	if not loaded.error.is_empty():
		status_label.text = loaded.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	current_project = loaded.project
	current_revision = int(loaded.revision)
	prompt_input.text = current_project.original_prompt
	selected_component_id = ""
	undo_stack.clear()
	redo_stack.clear()
	var result: Dictionary = renderer.render(current_project)
	_refresh_hierarchy()
	status_label.text = (
		"Loaded %s · revision %d · %d procedural components."
		% [current_project.name, current_revision, result.mesh_count]
	)
	status_label.add_theme_color_override("font_color", GREEN)


func _save_project() -> void:
	if current_project.is_empty() or project_store == null:
		status_label.text = "Build a local creature draft before saving."
		return
	current_project.creation_history.append(
		{"action": "saved", "at_unix": int(Time.get_unix_time_from_system())}
	)
	var result: Dictionary = project_store.save(current_project, current_revision)
	if not result.error.is_empty():
		current_project.creation_history.pop_back()
		status_label.text = result.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	current_revision = int(result.revision)
	_refresh_project_list()
	status_label.text = (
		"Saved %s · revision %d · portable project JSON, local storage only."
		% [current_project.name, current_revision]
	)
	status_label.add_theme_color_override("font_color", GREEN)


func _import_project() -> void:
	import_dialog.popup_centered_ratio(0.75)


func _import_selected_path(path: String) -> void:
	var imported: Dictionary = project_store.import_json(path)
	if not imported.get("error", "").is_empty():
		status_label.text = imported.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	current_project = imported.project
	current_revision = int(imported.revision)
	prompt_input.text = current_project.original_prompt
	selected_component_id = ""
	undo_stack.clear()
	redo_stack.clear()
	var result: Dictionary = renderer.render(current_project)
	_refresh_hierarchy()
	_refresh_project_list()
	status_label.text = (
		"Imported %s · revision %d · validated procedural data; external assets are referenced only."
		% [current_project.name, current_revision]
	)
	status_label.add_theme_color_override("font_color", GREEN)


func _export_project() -> void:
	if current_project.is_empty():
		status_label.text = "Build a creature before exporting."
		return
	file_dialog.current_file = current_project.name.to_snake_case() + ".bean-creature.json"
	file_dialog.popup_centered_ratio(0.75)


func _export_selected_path(path: String) -> void:
	var result: Dictionary = project_store.export_json(current_project, path)
	if result.error.is_empty():
		status_label.text = "Portable project exported to %s." % path
		status_label.add_theme_color_override("font_color", GREEN)
	else:
		status_label.text = result.error
		status_label.add_theme_color_override("font_color", Color("ffcc7a"))
