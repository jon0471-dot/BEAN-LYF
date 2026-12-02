extends VBoxContainer
## Canonical imagination-to-creature workflow. The local interpreter is a
## deterministic rules parser, never claimed as model inference.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const CreatureReview = preload("res://scripts/creature/creature_review.gd")
const CreatureCatalog = preload("res://scripts/creature/creature_catalog.gd")
const Renderer3D = preload("res://scripts/render/creature_3d_renderer.gd")
const ForgeRenderer = preload("res://scripts/render/renderer.gd")

const TEXT_MUTED := Color("93a8b8")
const TEXT_CYAN := Color("39e6d0")
const TEXT_GREEN := Color("c6f36a")
const TEXT_WARN := Color("ffcc7a")
const CONTROL_BG := Color("142231")
const MAX_UNDO := 40
const DEFAULT_PROMPT := "A small floating turquoise forest creature with a soft body, three expressive eyes, two translucent fins, gentle movement, a curious and affectionate personality, and a preference for berries. It glows softly and rests among mossy stones."

var draft_store = null
var repository = null
var approval_handler: Callable
var renderer = null
var blueprint: Dictionary = {}
var draft_id := ""
var draft_revision := 0
var target_creature_id := ""
var target_creature_revision := 0
var draft_prompt := ""
var undo_stack: Array[Dictionary] = []
var redo_stack: Array[Dictionary] = []
var updating := false
var compare_snapshot: Dictionary = {}
var compare_showing := false

var prompt_input: TextEdit
var name_input: LineEdit
var species_input: LineEdit
var description_input: TextEdit
var plan_select: OptionButton
var material_select: OptionButton
var pattern_select: OptionButton
var structure_input: LineEdit
var size_input: LineEdit
var body_color: ColorPickerButton
var eye_color: ColorPickerButton
var eye_style: OptionButton
var eye_layout: OptionButton
var mouth_select: OptionButton
var count_controls: Dictionary = {}
var proportion_controls: Dictionary = {}
var temperament_input: LineEdit
var traits_input: LineEdit
var food_input: LineEdit
var movement_input: LineEdit
var voice_input: LineEdit
var habitat_input: LineEdit
var communication_input: LineEdit
var habits_input: LineEdit
var abilities_input: LineEdit
var custom_parts: TextEdit
var custom_kind: OptionButton
var custom_anchor: OptionButton
var custom_count: SpinBox
var habitat_select: OptionButton
var draft_select: OptionButton
var creature_select: OptionButton
var history_select: OptionButton
var status_label: Label
var preview_label: Label
var preview_host: Control
var forge_preview
var forge_preview_status: Label


func configure(store, repo, approve: Callable) -> void:
	draft_store = store
	repository = repo
	approval_handler = approve


func _ready() -> void:
	_build_interface()
	_new_draft()
	_refresh_saved_lists()


func _exit_tree() -> void:
	if renderer != null:
		renderer.dispose()


func _label(text: String, color: Color = TEXT_MUTED, size: int = 12) -> Label:
	var node := Label.new()
	node.text = text
	node.add_theme_font_size_override("font_size", size)
	node.add_theme_color_override("font_color", color)
	node.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	return node


func _section(title: String) -> VBoxContainer:
	var panel := PanelContainer.new()
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var style := StyleBoxFlat.new()
	style.bg_color = Color("101c29")
	style.border_color = Color("263c4b")
	style.set_border_width_all(1)
	style.set_corner_radius_all(8)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	panel.add_theme_stylebox_override("panel", style)
	add_child(panel)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 8)
	panel.add_child(box)
	box.add_child(_label(title, TEXT_CYAN, 11))
	return box


func _line_edit(placeholder: String, value: String = "") -> LineEdit:
	var field := LineEdit.new()
	field.placeholder_text = placeholder
	field.text = value
	field.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return field


func _choice(options: Array[String]) -> OptionButton:
	var value := OptionButton.new()
	for option in options:
		value.add_item(option.capitalize())
		value.set_item_metadata(value.item_count - 1, option)
	value.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return value


func _spin(prefix: String, minimum: float, maximum: float, step: float = 1.0) -> SpinBox:
	var value := SpinBox.new()
	value.min_value = minimum
	value.max_value = maximum
	value.step = step
	value.prefix = prefix
	value.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return value


func _build_interface() -> void:
	add_theme_constant_override("separation", 10)
	add_child(_label("IMAGINATION STUDIO  /  CANONICAL CREATURE BLUEPRINT", TEXT_CYAN, 11))
	add_child(_label("Imagine it. Shape it. Preview it. Approve only when it is yours.", Color("edf3f8"), 24))
	add_child(_label("The built-in interpreter is a deterministic local rules parser, not a reasoning model. Your complete description is preserved; unmapped details remain visible for manual review. Guided editing and creation work offline without Qwen or an external provider.", TEXT_MUTED, 13))
	var prompt_section := _section("01  ·  YOUR IMAGINATION")
	prompt_input = TextEdit.new()
	prompt_input.placeholder_text = "Describe appearance, anatomy, movement, voice, personality, food, habitat and habits."
	prompt_input.text = DEFAULT_PROMPT
	prompt_input.custom_minimum_size.y = 94
	prompt_input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	prompt_section.add_child(prompt_input)
	var prompt_actions := HBoxContainer.new()
	prompt_section.add_child(prompt_actions)
	var interpret := Button.new()
	interpret.text = "Interpret as local draft"
	interpret.pressed.connect(_interpret_prompt)
	prompt_actions.add_child(interpret)
	var new_button := Button.new()
	new_button.text = "New blank creature"
	new_button.pressed.connect(_new_draft)
	prompt_actions.add_child(new_button)
	var provider := _label("No configured natural-language inference provider is connected. Deterministic parser + guided editor are available.", TEXT_WARN)
	prompt_section.add_child(provider)

	var workspace := HBoxContainer.new()
	workspace.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	workspace.size_flags_vertical = Control.SIZE_EXPAND_FILL
	workspace.add_theme_constant_override("separation", 12)
	add_child(workspace)
	var editor_scroll := ScrollContainer.new()
	editor_scroll.custom_minimum_size.x = 440
	editor_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	editor_scroll.size_flags_stretch_ratio = 1.0
	editor_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	workspace.add_child(editor_scroll)
	var editor := VBoxContainer.new()
	editor.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	editor.add_theme_constant_override("separation", 8)
	editor_scroll.add_child(editor)
	var identity := _make_panel("02  ·  IDENTITY AND DESCRIPTION")
	editor.add_child(identity)
	name_input = _line_edit("Creature name")
	identity.add_child(name_input)
	species_input = _line_edit("Species or lineage (free-form)")
	identity.add_child(species_input)
	description_input = TextEdit.new()
	description_input.placeholder_text = "Long description; preserved even where the local parser cannot map a phrase."
	description_input.custom_minimum_size.y = 72
	identity.add_child(description_input)

	var anatomy := _make_panel("03  ·  BODY AND APPEARANCE")
	editor.add_child(anatomy)
	plan_select = _choice(["abstract", "bipedal", "quadrupedal", "serpentine", "avian", "aquatic", "floating"])
	anatomy.add_child(plan_select)
	structure_input = _line_edit("Body structure (capsule, soft, plated…)")
	anatomy.add_child(structure_input)
	size_input = _line_edit("Scale label (tiny, small, medium…)")
	anatomy.add_child(size_input)
	material_select = _choice(["soft organic", "fur", "scales", "feathers", "translucent", "shell", "crystal"])
	anatomy.add_child(material_select)
	pattern_select = _choice(["solid", "stripes", "dots", "speckles"])
	anatomy.add_child(pattern_select)
	var colors := HBoxContainer.new()
	body_color = ColorPickerButton.new()
	body_color.text = "Body colour"
	body_color.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	colors.add_child(body_color)
	eye_color = ColorPickerButton.new()
	eye_color.text = "Eye colour"
	eye_color.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	colors.add_child(eye_color)
	anatomy.add_child(colors)
	var face := HBoxContainer.new()
	eye_style = _choice(["round", "oval", "slit", "expressive"])
	face.add_child(eye_style)
	eye_layout = _choice(["paired", "clustered", "vertical", "asymmetric"])
	face.add_child(eye_layout)
	mouth_select = _choice(["none", "smile", "beak", "muzzle"])
	face.add_child(mouth_select)
	anatomy.add_child(face)
	var proportions := GridContainer.new()
	proportions.columns = 3
	for key in ["width", "height", "depth"]:
		var control := _spin(key.capitalize() + " ", 0.45, 2.8, 0.05)
		proportion_controls[key] = control
		proportions.add_child(control)
		control.value_changed.connect(_structured_change.bind("proportion:" + key))
	anatomy.add_child(_label("Relative proportions · 1.0 is the base form", TEXT_MUTED))
	anatomy.add_child(proportions)
	var counts := GridContainer.new()
	counts.columns = 2
	for field in ["eyes", "heads", "limbs", "wings", "fins", "tails", "horns", "ears", "spikes", "segments"]:
		var maximum := 16.0 if field == "eyes" else 12.0 if field != "heads" else 4.0
		var control := _spin(field.capitalize() + " ", 0.0, maximum)
		count_controls[field] = control
		counts.add_child(control)
		control.value_changed.connect(_structured_change.bind("count:" + field))
	anatomy.add_child(_label("Primitive composition is capped at 72 generated parts. Segments, head groups and custom appendages are bounded.", TEXT_MUTED))
	anatomy.add_child(counts)
	custom_kind = _choice(["tentacle", "fin", "wing", "limb", "tail", "horn", "ear", "spike", "segment", "head"])
	custom_anchor = _choice(["center", "front", "back", "left", "right", "top", "bottom"])
	custom_count = _spin("Count ", 1, 8)
	var custom_row := HBoxContainer.new()
	custom_row.add_child(custom_kind)
	custom_row.add_child(custom_anchor)
	custom_row.add_child(custom_count)
	anatomy.add_child(custom_row)
	var add_part := Button.new()
	add_part.text = "Add custom attached part"
	add_part.pressed.connect(_add_custom_part)
	anatomy.add_child(add_part)
	custom_parts = TextEdit.new()
	custom_parts.placeholder_text = "Custom attachments (validated JSON array)"
	custom_parts.custom_minimum_size.y = 82
	anatomy.add_child(custom_parts)

	var behavior := _make_panel("04  ·  PERSONALITY AND LIFE DESIGN")
	editor.add_child(behavior)
	temperament_input = _line_edit("Temperament")
	behavior.add_child(temperament_input)
	traits_input = _line_edit("Traits · curious, playful, calm, protective, independent…")
	behavior.add_child(traits_input)
	food_input = _line_edit("Food preferences")
	behavior.add_child(food_input)
	movement_input = _line_edit("Movement and locomotion")
	behavior.add_child(movement_input)
	voice_input = _line_edit("Voice characteristics")
	behavior.add_child(voice_input)
	communication_input = _line_edit("Communication style")
	behavior.add_child(communication_input)
	habitat_input = _line_edit("Habitat preferences")
	behavior.add_child(habitat_input)
	habits_input = _line_edit("Daily habits · comma-separated")
	behavior.add_child(habits_input)
	abilities_input = _line_edit("Special abilities · comma-separated")
	behavior.add_child(abilities_input)

	var right := VBoxContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.size_flags_stretch_ratio = 1.25
	right.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right.add_theme_constant_override("separation", 8)
	workspace.add_child(right)
	var preview_section := _make_panel("LIVE 3D PREVIEW  ·  rotate drag / zoom wheel")
	preview_section.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right.add_child(preview_section)
	preview_label = _label("Draft preview updates from the canonical blueprint.", TEXT_MUTED)
	preview_section.add_child(preview_label)
	renderer = Renderer3D.new()
	var canvas: SubViewportContainer = renderer.create_canvas()
	canvas.custom_minimum_size = Vector2(520, 380)
	canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	preview_section.add_child(canvas)
	preview_section.add_child(_label("SYNCHRONIZED FORGE PROJECTION  ·  existing 2D component renderer", TEXT_CYAN, 10))
	forge_preview_status = _label("2D projection will follow the same reviewed typed blueprint.", TEXT_MUTED)
	preview_section.add_child(forge_preview_status)
	forge_preview = ForgeRenderer.create_canvas()
	forge_preview.custom_minimum_size = Vector2(520, 260)
	forge_preview.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	preview_section.add_child(forge_preview)
	var preview_controls := HBoxContainer.new()
	preview_section.add_child(preview_controls)
	for action in ["idle", "walk", "happy", "curious"]:
		var action_button := Button.new()
		action_button.text = action.capitalize()
		action_button.pressed.connect(_preview_action.bind(action))
		preview_controls.add_child(action_button)
	var capture_compare := Button.new()
	capture_compare.text = "Capture / compare A"
	capture_compare.pressed.connect(_capture_compare)
	preview_controls.add_child(capture_compare)
	var compare_toggle := Button.new()
	compare_toggle.text = "Toggle A/B"
	compare_toggle.pressed.connect(_toggle_compare)
	preview_controls.add_child(compare_toggle)

	var persistence := _make_panel("05  ·  DRAFT RECOVERY AND OWNER APPROVAL")
	right.add_child(persistence)
	draft_select = OptionButton.new()
	draft_select.item_selected.connect(_load_draft_selected)
	persistence.add_child(draft_select)
	creature_select = OptionButton.new()
	creature_select.item_selected.connect(_load_creature_selected)
	persistence.add_child(creature_select)
	habitat_select = OptionButton.new()
	persistence.add_child(habitat_select)
	history_select = OptionButton.new()
	persistence.add_child(history_select)
	var actions := GridContainer.new()
	actions.columns = 3
	for pair in [["Undo", _undo], ["Redo", _redo], ["Restore revision", _restore_revision], ["Save draft", _save_draft], ["Refresh lists", _refresh_saved_lists], ["Approve → habitat", _approve]]:
		var button := Button.new()
		button.text = str(pair[0])
		button.pressed.connect(pair[1])
		actions.add_child(button)
	persistence.add_child(actions)
	status_label = _label("This design is a draft. It is not in your permanent collection.", TEXT_MUTED)
	persistence.add_child(status_label)

	# Every supported structured field updates the canonical blueprint and the
	# same renderer instance; text fields commit on submit/focus loss.
	for control in [plan_select, material_select, pattern_select, eye_style, eye_layout, mouth_select]:
		control.item_selected.connect(_structured_change.bind("choice"))
	for control in [body_color, eye_color]:
		control.color_changed.connect(_structured_change.bind("color"))
	for control in [name_input, species_input, structure_input, size_input, temperament_input, traits_input, food_input, movement_input, voice_input, habitat_input, communication_input, habits_input, abilities_input]:
		control.text_submitted.connect(_structured_change.bind("text"))
		control.focus_exited.connect(_structured_change.bind("text"))
	description_input.focus_exited.connect(_structured_change.bind("description"))
	custom_parts.focus_exited.connect(_custom_parts_commit)


func _make_panel(title: String) -> VBoxContainer:
	var stack := VBoxContainer.new()
	stack.add_theme_constant_override("separation", 6)
	stack.add_child(_label(title, TEXT_CYAN, 11))
	return stack


func _new_draft() -> void:
	blueprint = TypedBlueprint.fresh()
	blueprint.name = "Untitled life form"
	blueprint.body.anatomy.limbs = 2
	blueprint.body.anatomy.heads = 1
	blueprint.body.plan = "abstract"
	blueprint.body.structure = "soft organic body"
	blueprint.personality.traits = ["curious"]
	blueprint.behavior.daily_habits = []
	draft_prompt = DEFAULT_PROMPT
	draft_id = Blueprint.uuid()
	draft_revision = 0
	target_creature_id = ""
	target_creature_revision = 0
	undo_stack.clear()
	redo_stack.clear()
	compare_snapshot.clear()
	_populate_controls()
	_render_preview()
	if status_label != null:
		if draft_store != null:
			var baseline: Dictionary = draft_store.save_draft(draft_id, blueprint, draft_prompt, 0)
			if str(baseline.get("error", "")).is_empty():
				draft_revision = int(baseline.revision)
				_refresh_saved_lists()
				status_label.text = "New private draft · recovery baseline saved as revision 1. Not permanent until owner approval."
			else:
				status_label.text = "New local draft · recovery baseline could not be saved: " + str(baseline.error)
				status_label.add_theme_color_override("font_color", TEXT_WARN)
		else:
			status_label.text = "New local draft · not permanent until owner approval."


func _interpret_prompt() -> void:
	var interpreted: Dictionary = CreatureReview.draft_from_prompt(prompt_input.text)
	if not str(interpreted.get("error", "")).is_empty():
		status_label.text = str(interpreted.error)
		status_label.add_theme_color_override("font_color", TEXT_WARN)
		return
	var prior_id := str(blueprint.get("id", ""))
	var prior_version := int(blueprint.get("appearance_version", 0))
	_push_undo()
	blueprint = interpreted.blueprint.duplicate(true)
	if Blueprint.valid_id(prior_id):
		blueprint.id = prior_id
	blueprint.appearance_version = prior_version + 1
	blueprint.behavior = {"daily_habits": [], "communication": str(blueprint.body.voice), "special_abilities": []}
	blueprint.personality.preferences.food = _infer_food_preference(prompt_input.text)
	blueprint.creation.method = "local_rule_parser_v1"
	blueprint.creation.model_used = false
	draft_prompt = prompt_input.text
	redo_stack.clear()
	_populate_controls()
	_render_preview()
	status_label.text = "Deterministic local interpretation · review every field. Original description retained; no model was used."
	status_label.add_theme_color_override("font_color", TEXT_GREEN)


func _infer_food_preference(text: String) -> String:
	var lower := text.to_lower()
	for food in ["berry", "berries", "fruit", "seeds", "moss", "nectar", "fish", "leaves", "insects"]:
		if lower.contains(food):
			return "berries" if food == "berry" else food
	return "berry"


func _populate_controls() -> void:
	if blueprint.is_empty() or name_input == null:
		return
	updating = true
	name_input.text = str(blueprint.name)
	species_input.text = str(blueprint.species)
	description_input.text = str(blueprint.description)
	prompt_input.text = draft_prompt
	_select_metadata(plan_select, str(blueprint.body.plan))
	_select_metadata(material_select, str(blueprint.body.material))
	_select_metadata(pattern_select, str(blueprint.body.pattern))
	_select_metadata(eye_style, str(blueprint.body.eye_style))
	_select_metadata(eye_layout, str(blueprint.body.get("eye_layout", "paired")))
	_select_metadata(mouth_select, str(blueprint.body.mouth))
	structure_input.text = str(blueprint.body.structure)
	size_input.text = str(blueprint.body.size)
	body_color.color = Color.from_string(str(blueprint.body.primary_color), Color("39e6d0"))
	eye_color.color = Color.from_string(str(blueprint.body.eye_color), Color("edf3f8"))
	for key in proportion_controls:
		proportion_controls[key].set_value_no_signal(float(blueprint.body.proportions.get(key, 1.0)))
	for key in count_controls:
		var body_key: String = "eyes" if key == "eyes" else str(key)
		var value := int(blueprint.body.eyes) if key == "eyes" else int(blueprint.body.anatomy.get(body_key, 0))
		count_controls[key].set_value_no_signal(value)
	temperament_input.text = str(blueprint.personality.temperament)
	traits_input.text = ", ".join(PackedStringArray(blueprint.personality.traits))
	food_input.text = str(blueprint.personality.preferences.get("food", "berry"))
	movement_input.text = str(blueprint.body.movement)
	voice_input.text = str(blueprint.body.voice)
	habitat_input.text = str(blueprint.body.habitat)
	communication_input.text = str(blueprint.behavior.get("communication", ""))
	habits_input.text = ", ".join(PackedStringArray(blueprint.behavior.get("daily_habits", [])))
	abilities_input.text = ", ".join(PackedStringArray(blueprint.behavior.get("special_abilities", [])))
	custom_parts.text = JSON.stringify(blueprint.body.anatomy.get("appendages", []), "\t")
	updating = false
	_refresh_history()


func _select_metadata(option: OptionButton, metadata: String) -> void:
	for index in range(option.item_count):
		if str(option.get_item_metadata(index)) == metadata:
			option.select(index)
			return
	option.select(0)


func _history_state() -> Dictionary:
	return {
		"blueprint": blueprint.duplicate(true),
		"prompt": draft_prompt,
		"draft_id": draft_id,
		"draft_revision": draft_revision,
		"target_creature_id": target_creature_id,
		"target_creature_revision": target_creature_revision,
	}


func _push_undo() -> void:
	if blueprint.is_empty():
		return
	undo_stack.append(_history_state())
	while undo_stack.size() > MAX_UNDO:
		undo_stack.pop_front()
	redo_stack.clear()


func _restore_history_state(state: Dictionary) -> void:
	blueprint = state.blueprint.duplicate(true)
	blueprint.appearance_version = int(blueprint.appearance_version) + 1
	draft_prompt = str(state.get("prompt", draft_prompt))
	draft_id = str(state.get("draft_id", draft_id))
	draft_revision = int(state.get("draft_revision", draft_revision))
	target_creature_id = str(state.get("target_creature_id", target_creature_id))
	target_creature_revision = int(state.get("target_creature_revision", target_creature_revision))
	_populate_controls()
	_render_preview()


func _undo() -> void:
	if undo_stack.is_empty():
		status_label.text = "No earlier unsaved studio edit. Saved versions remain available in revision history."
		return
	redo_stack.append(_history_state())
	_restore_history_state(undo_stack.pop_back())
	status_label.text = "Undo restored the previous draft state."


func _redo() -> void:
	if redo_stack.is_empty():
		status_label.text = "No studio edit to redo."
		return
	undo_stack.append(_history_state())
	_restore_history_state(redo_stack.pop_back())
	status_label.text = "Redo restored the later draft state."


func _structured_change(_value: Variant = null, field: String = "") -> void:
	if updating or blueprint.is_empty():
		return
	var before := blueprint.duplicate(true)
	var candidate := blueprint.duplicate(true)
	candidate.name = name_input.text.strip_edges()
	candidate.species = species_input.text.strip_edges()
	candidate.description = description_input.text
	candidate.body.plan = str(plan_select.get_item_metadata(plan_select.selected))
	candidate.body.structure = structure_input.text.strip_edges()
	candidate.body.size = size_input.text.strip_edges()
	candidate.body.material = str(material_select.get_item_metadata(material_select.selected))
	candidate.body.pattern = str(pattern_select.get_item_metadata(pattern_select.selected))
	candidate.body.primary_color = "#" + body_color.color.to_html(false).trim_prefix("#")
	candidate.body.eye_color = "#" + eye_color.color.to_html(false).trim_prefix("#")
	candidate.body.eye_style = str(eye_style.get_item_metadata(eye_style.selected))
	candidate.body.eye_layout = str(eye_layout.get_item_metadata(eye_layout.selected))
	candidate.body.mouth = str(mouth_select.get_item_metadata(mouth_select.selected))
	candidate.body.eyes = int(count_controls.eyes.value)
	for key in proportion_controls:
		candidate.body.proportions[key] = float(proportion_controls[key].value)
	for key in count_controls:
		if key != "eyes":
			candidate.body.anatomy[key] = int(count_controls[key].value)
	candidate.personality.temperament = temperament_input.text.strip_edges()
	candidate.personality.traits = _split_list(traits_input.text)
	candidate.personality.preferences.food = food_input.text.strip_edges()
	candidate.body.movement = movement_input.text.strip_edges()
	candidate.body.voice = voice_input.text.strip_edges()
	candidate.body.habitat = habitat_input.text.strip_edges()
	candidate.behavior.communication = communication_input.text.strip_edges()
	candidate.behavior.daily_habits = _split_list(habits_input.text)
	candidate.behavior.special_abilities = _split_list(abilities_input.text)
	if field == "appendages":
		var parsed: Variant = JSON.parse_string(custom_parts.text)
		if typeof(parsed) != TYPE_ARRAY:
			status_label.text = "Custom attachments must be a JSON array; current valid draft kept."
			return
		for appendage in parsed:
			if typeof(appendage) == TYPE_DICTIONARY and typeof(appendage.get("count")) == TYPE_FLOAT and is_finite(float(appendage.count)) and floorf(float(appendage.count)) == float(appendage.count):
				appendage.count = int(appendage.count)
		candidate.body.anatomy.appendages = parsed
	var comparable := candidate.duplicate(true)
	comparable.appearance_version = int(blueprint.appearance_version)
	if JSON.stringify(blueprint) == JSON.stringify(comparable):
		return
	candidate.appearance_version = int(blueprint.appearance_version) + 1
	var problem := TypedBlueprint.validate(candidate)
	if not problem.is_empty():
		status_label.text = "Correction not applied: " + problem
		status_label.add_theme_color_override("font_color", TEXT_WARN)
		return
	if JSON.stringify(before) == JSON.stringify(candidate):
		return
	_push_undo()
	blueprint = candidate
	_render_preview()
	status_label.text = "Draft updated · preview rebuilt from canonical data. Save draft to preserve this revision."
	status_label.add_theme_color_override("font_color", TEXT_MUTED)


func _custom_parts_commit() -> void:
	_structured_change(null, "appendages")


func _split_list(text: String) -> Array[String]:
	var values: Array[String] = []
	for raw in text.split(","):
		var value := raw.strip_edges()
		if not value.is_empty():
			values.append(value)
	return values


func _add_custom_part() -> void:
	if blueprint.is_empty():
		return
	var parts: Array = blueprint.body.anatomy.get("appendages", []).duplicate(true)
	var color := str(blueprint.body.primary_color)
	parts.append({
		"kind": str(custom_kind.get_item_metadata(custom_kind.selected)),
		"count": int(custom_count.value),
		"anchor": str(custom_anchor.get_item_metadata(custom_anchor.selected)),
		"offset": [0.0, 0.0, 0.0],
		"scale": [0.18, 0.55, 0.18],
		"color": color,
		"asymmetric": bool(blueprint.body.anatomy.get("asymmetry", false)),
	})
	custom_parts.text = JSON.stringify(parts, "\t")
	_structured_change(null, "appendages")


func _render_preview() -> void:
	if renderer == null or blueprint.is_empty():
		return
	var result: Dictionary = renderer.render_creature(blueprint, {})
	if not str(result.get("error", "")).is_empty():
		preview_label.text = "Preview rejected safely: " + str(result.error)
		preview_label.add_theme_color_override("font_color", TEXT_WARN)
		forge_preview_status.text = "Forge projection withheld because the typed 3D preview is invalid."
		forge_preview_status.add_theme_color_override("font_color", TEXT_WARN)
		ForgeRenderer.render(forge_preview, {})
		return
	preview_label.text = "%s · %s · %d generated meshes · draft v%d" % [str(blueprint.name), str(blueprint.body.plan).capitalize(), int(result.mesh_count), int(blueprint.appearance_version)]
	preview_label.add_theme_color_override("font_color", TEXT_GREEN)
	compare_showing = false
	_refresh_forge_preview(blueprint)


func _refresh_forge_preview(source: Dictionary) -> void:
	if forge_preview == null or source.is_empty():
		return
	var prompt := str(source.get("description", "")).strip_edges()
	if prompt.is_empty():
		prompt = draft_prompt.strip_edges()
	if prompt.is_empty():
		prompt = DEFAULT_PROMPT
	var parsed: Dictionary = CreatureReview.draft_from_prompt(prompt)
	if not str(parsed.get("error", "")).is_empty():
		forge_preview_status.text = "2D Forge projection unavailable: " + str(parsed.error)
		forge_preview_status.add_theme_color_override("font_color", TEXT_WARN)
		ForgeRenderer.render(forge_preview, {})
		return
	var projected: Dictionary = CreatureReview.to_forge_blueprint(source, {"legacy_blueprint": parsed.project.legacy_blueprint})
	if not str(projected.get("error", "")).is_empty():
		forge_preview_status.text = "Forge compatibility correction needed: " + str(projected.error)
		forge_preview_status.add_theme_color_override("font_color", TEXT_WARN)
		ForgeRenderer.render(forge_preview, {})
		return
	ForgeRenderer.render(forge_preview, projected.blueprint)
	forge_preview_status.text = "%d 2D Forge components · same creature ID %s · anatomy metadata synchronized" % [projected.blueprint.components.size(), str(source.id)]
	forge_preview_status.add_theme_color_override("font_color", TEXT_GREEN)


func _preview_action(action: String) -> void:
	if renderer == null:
		return
	if action == "idle":
		renderer.set_playing(true)
	else:
		renderer.play_action(action)


func _capture_compare() -> void:
	compare_snapshot = blueprint.duplicate(true)
	compare_showing = false
	status_label.text = "Comparison A captured from the current reviewed blueprint. Continue editing, then toggle A/B."


func _toggle_compare() -> void:
	if compare_snapshot.is_empty():
		status_label.text = "Capture comparison A first."
		return
	compare_showing = not compare_showing
	var shown: Dictionary = compare_snapshot if compare_showing else blueprint
	var result: Dictionary = renderer.render_creature(shown, {})
	if not str(result.get("error", "")).is_empty():
		status_label.text = "Comparison preview rejected: " + str(result.error)
	else:
		preview_label.text = ("A · " if compare_showing else "B · ") + str(shown.name) + " · " + str(shown.body.plan) + " · " + str(result.mesh_count) + " real 3D meshes"
		_refresh_forge_preview(shown)


func _save_draft() -> void:
	if draft_store == null or blueprint.is_empty():
		status_label.text = "Draft storage is unavailable."
		return
	draft_prompt = prompt_input.text
	if draft_prompt.length() > 4000:
		status_label.text = "Draft prompt exceeds 4,000 characters; shorten it before saving."
		return
	var saved: Dictionary = draft_store.save_draft(draft_id, blueprint, draft_prompt, draft_revision, target_creature_id, target_creature_revision if not target_creature_id.is_empty() else -1)
	if not str(saved.get("error", "")).is_empty():
		status_label.text = str(saved.error)
		status_label.add_theme_color_override("font_color", TEXT_WARN)
		return
	draft_revision = int(saved.revision)
	_refresh_saved_lists()
	_refresh_history()
	status_label.text = "Saved private draft revision %d. It is not in the permanent creature collection." % draft_revision
	status_label.add_theme_color_override("font_color", TEXT_GREEN)


func _refresh_saved_lists() -> void:
	if draft_select == null:
		return
	draft_select.clear()
	draft_select.add_item("Open a saved draft…")
	draft_select.set_item_metadata(0, "")
	if draft_store != null:
		for row in draft_store.list_drafts():
			draft_select.add_item("%s · draft r%d" % [str(row.name), int(row.revision)])
			draft_select.set_item_metadata(draft_select.item_count - 1, str(row.draft_id))
	creature_select.clear()
	creature_select.add_item("Refine a permanent creature…")
	creature_select.set_item_metadata(0, "")
	if repository != null:
		for row in repository.list_creatures():
			if row.has("error"):
				continue
			creature_select.add_item("%s · r%d" % [str(row.name), int(row.revision)])
			creature_select.set_item_metadata(creature_select.item_count - 1, str(row.id))
	habitat_select.clear()
	habitat_select.add_item("Choose habitat at approval…")
	habitat_select.set_item_metadata(0, "")
	if repository != null:
		for row in repository.list_environments():
			if row.has("error"):
				continue
			habitat_select.add_item(str(row.name))
			habitat_select.set_item_metadata(habitat_select.item_count - 1, str(row.id))
	if history_select != null:
		history_select.clear()
		history_select.add_item("Select saved revision to restore…")
		_refresh_history()


func _load_draft_selected(index: int) -> void:
	if index <= 0 or draft_store == null:
		return
	var loaded: Dictionary = draft_store.load_latest(str(draft_select.get_item_metadata(index)))
	if not str(loaded.get("error", "")).is_empty():
		status_label.text = str(loaded.error)
		return
	var snapshot: Dictionary = loaded.snapshot
	blueprint = snapshot.blueprint.duplicate(true)
	draft_id = str(snapshot.draft_id)
	draft_revision = int(snapshot.revision)
	draft_prompt = str(snapshot.prompt)
	target_creature_id = str(snapshot.get("approved_creature_id", ""))
	target_creature_revision = int(snapshot.get("base_creature_revision", -1))
	undo_stack.clear()
	redo_stack.clear()
	_populate_controls()
	_render_preview()
	status_label.text = "Recovered saved local draft revision %d." % draft_revision


func _load_creature_selected(index: int) -> void:
	if index <= 0 or repository == null:
		return
	var creature_id := str(creature_select.get_item_metadata(index))
	var typed := CreatureCatalog.load_creature(creature_id)
	if not str(typed.get("error", "")).is_empty():
		var legacy: Dictionary = repository.load_creature(creature_id)
		if not str(legacy.get("error", "")).is_empty():
			status_label.text = str(legacy.error)
			return
		blueprint = TypedBlueprint.from_legacy_blueprint(legacy.blueprint)
		target_creature_revision = 0
	else:
		blueprint = typed.blueprint.duplicate(true)
		target_creature_revision = int(typed.revision)
	target_creature_id = creature_id
	draft_prompt = str(blueprint.description)
	# Each editing session starts a new draft at the selected canonical base.
	# Reusing an earlier approved draft could silently inherit its old base.
	draft_id = Blueprint.uuid()
	draft_revision = 0
	if draft_store != null:
		var baseline_saved: Dictionary = draft_store.save_draft(draft_id, blueprint, draft_prompt, 0, creature_id, target_creature_revision)
		if str(baseline_saved.get("error", "")).is_empty():
			draft_revision = int(baseline_saved.revision)
	undo_stack.clear()
	redo_stack.clear()
	_populate_controls()
	_render_preview()
	status_label.text = "Editing a staged revision of permanent creature %s. Existing records remain unchanged until Approve." % creature_id


func _refresh_history() -> void:
	if history_select == null:
		return
	history_select.clear()
	history_select.add_item("Select saved revision to restore…")
	if draft_store == null or draft_id.is_empty():
		return
	var history: Dictionary = draft_store.load_history(draft_id)
	if not str(history.get("error", "")).is_empty():
		return
	for version in history.get("history", []):
		history_select.add_item("r%d · %s" % [int(version.revision), str(version.blueprint.name)])
		history_select.set_item_metadata(history_select.item_count - 1, int(version.revision))


func _restore_revision() -> void:
	if history_select.selected <= 0 or draft_store == null:
		status_label.text = "Choose a saved revision to restore."
		return
	var wanted := int(history_select.get_item_metadata(history_select.selected))
	var history: Dictionary = draft_store.load_history(draft_id)
	for version in history.get("history", []):
		if int(version.revision) == wanted:
			_push_undo()
			blueprint = version.blueprint.duplicate(true)
			blueprint.appearance_version = int(blueprint.appearance_version) + 1
			draft_prompt = str(version.prompt)
			_populate_controls()
			_render_preview()
			status_label.text = "Restored saved revision r%d into the current draft. Save to add a new revision." % wanted
			return
	status_label.text = "Selected saved revision is no longer available."


func _approve() -> void:
	if approval_handler.is_null() or not approval_handler.is_valid():
		status_label.text = "Permanent creation service is unavailable; draft remains untouched."
		return
	var problem := TypedBlueprint.validate(blueprint)
	if not problem.is_empty():
		status_label.text = "Approval blocked: " + problem
		return
	var morphology: Dictionary = preload("res://scripts/creature/creature_morphology.gd").build(blueprint)
	if not str(morphology.get("error", "")).is_empty():
		status_label.text = "Approval blocked by anatomy validation: " + str(morphology.error)
		return
	var preview: Dictionary = renderer.render_creature(blueprint, {})
	if not str(preview.get("error", "")).is_empty():
		status_label.text = "Approval blocked: actual 3D preview failed: " + str(preview.error)
		return
	var habitat_id := "" if habitat_select.selected <= 0 else str(habitat_select.get_item_metadata(habitat_select.selected))
	var result: Dictionary = approval_handler.call(blueprint.duplicate(true), habitat_id, target_creature_id, target_creature_revision)
	if not str(result.get("error", "")).is_empty():
		status_label.text = "Permanent approval failed safely: " + str(result.error) + " Draft is still available."
		status_label.add_theme_color_override("font_color", TEXT_WARN)
		return
	target_creature_id = str(result.creature_id)
	target_creature_revision = int(result.get("blueprint_revision", 0))
	blueprint.id = target_creature_id
	_render_preview()
	if draft_store != null:
		var linked: Dictionary = draft_store.load_latest(draft_id)
		if linked.get("error", "").is_empty() and str(linked.snapshot.get("approved_creature_id", "")) == target_creature_id and int(linked.revision) == draft_revision + 1:
			# The journaled approval already installed this exact draft link.
			draft_revision = int(linked.revision)
		else:
			var saved_draft: Dictionary = draft_store.save_draft(draft_id, blueprint, draft_prompt, draft_revision, target_creature_id)
			if str(saved_draft.get("error", "")).is_empty():
				draft_revision = int(saved_draft.revision)
			else:
				status_label.text = "Creature approved and persisted; studio link/history needs attention: " + str(saved_draft.error)
				return
	_refresh_saved_lists()
	_refresh_history()
	status_label.text = ("Approval locally reconciled · stable ID %s · Python acknowledgement pending in the durable outbox." % target_creature_id) if bool(result.get("pending_sync", false)) else ("Approved · stable ID %s · canonical blueprint, Life Core and habitat saved. Personality is a structured simulation profile, not learned intelligence." % target_creature_id)
	status_label.add_theme_color_override("font_color", TEXT_GREEN)


func refresh_lists() -> void:
	_refresh_saved_lists()


func _refresh_studio() -> void:
	_refresh_saved_lists()
	_render_preview()
