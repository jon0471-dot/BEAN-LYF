extends Control
## The first-play experience uses the existing Godot-owned Forge, Life Core,
## typed catalog and habitat stores. The Python brain is optional, not faked.
const Repository = preload("res://scripts/data/repository.gd")
const Forge = preload("res://scripts/forge/blueprint.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Environment = preload("res://scripts/world/environment.gd")
const Engine = preload("res://scripts/life/simulation_engine.gd")
const Care = preload("res://scripts/life/creature_life_systems.gd")
const Habitat = preload("res://scripts/playable/habitat_view.gd")
const INK := Color("142c33")
const DARK := Color("0e2028")
const PANEL := Color("1c3940")
const MINT := Color("9fe1ba")
const CREAM := Color("f9f1df")
const MUTED := Color("b0c7bf")
const COLORS := ["#69c9ae", "#d7aeec", "#f2b37e", "#8fbce4", "#e9d583"]
const COLOR_NAMES := ["Meadow mint", "Lilac dusk", "Apricot", "Rain blue", "Honey gold"]
const TRAITS := ["Curious", "Gentle", "Playful", "Brave"]
const PLANS := ["Floating", "Quadrupedal", "Aquatic", "Avian"]

var repo = Repository.new()
var engine = Engine.new()
var profile: Dictionary = {}
var typed: Dictionary = {}
var world: Dictionary = {}
var life_revision := 0
var typed_revision := 0
var habitat_revision := 0
var ticks_since_save := 0
var has_unsaved := false
var walk_target := Vector2(-1, -1)
var elapsed_ui := 0.0
var creature_picker: OptionButton
var name_input: LineEdit
var creation_error: Label
var color_picker: OptionButton
var trait_picker: OptionButton
var plan_picker: OptionButton
var onboarding: CenterContainer
var canvas
var name_label: Label
var status_label: Label
var activity_label: Label
var time_label: Label
var need_bars: Dictionary = {}
var care_buttons: Array[Button] = []
var save_button: Button
var back_button: Button

func _ready() -> void:
	get_tree().auto_accept_quit = false
	_build_ui()
	_reload_collection()

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		if _save():
			get_tree().quit()
	elif what == NOTIFICATION_APPLICATION_FOCUS_OUT and has_unsaved:
		_save()

func _exit_tree() -> void:
	if has_unsaved:
		_save()

func _process(delta: float) -> void:
	if profile.is_empty():
		return
	var result: Dictionary = engine.advance(minf(delta, 1.0))
	if not str(result.get("error", "")).is_empty():
		status_label.text = "Simulation paused: " + str(result.error)
		engine.pause()
		return
	var ticks := int(result.get("ticks", 0))
	if ticks > 0:
		for i in range(ticks):
			if walk_target.x >= 0.0:
				var p: Dictionary = profile.simulation.position
				var moved := Vector2(float(p.x), float(p.y)).move_toward(walk_target, 28.0)
				profile.simulation.position = {"x": moved.x, "y": moved.y}
				profile.simulation.needs.energy = clampf(float(profile.simulation.needs.energy) - 0.004, 0.0, 1.0)
				if moved.distance_to(walk_target) < 1.0:
					walk_target = Vector2(-1, -1)
			var problem: String = Care.advance_tick(profile)
			if not problem.is_empty():
				engine.pause()
				status_label.text = "Care stopped: " + problem
				return
		ticks_since_save += ticks
		has_unsaved = true
		if ticks_since_save >= 6:
			_save()
	elapsed_ui += delta
	if elapsed_ui >= 0.2:
		elapsed_ui = 0.0
		_refresh_hud()

func _box(color: Color, radius: int = 16) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.set_corner_radius_all(radius)
	style.set_content_margin_all(12.0)
	return style

func _text(value: String, point_size: int = 16, color: Color = CREAM) -> Label:
	var label := Label.new()
	label.text = value
	label.add_theme_color_override("font_color", color)
	label.add_theme_font_size_override("font_size", point_size)
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	return label

func _button(value: String, accent: bool = false) -> Button:
	var button := Button.new()
	button.text = value
	button.custom_minimum_size = Vector2(0, 46)
	button.add_theme_font_size_override("font_size", 15)
	button.add_theme_color_override("font_color", INK if accent else CREAM)
	button.add_theme_color_override("font_hover_color", INK if accent else CREAM)
	button.add_theme_stylebox_override("normal", _box(MINT if accent else PANEL, 12))
	button.add_theme_stylebox_override("hover", _box(Color("c0efd2") if accent else Color("31555b"), 12))
	button.add_theme_stylebox_override("pressed", _box(Color("82cfa1") if accent else INK, 12))
	return button

func _stack(gap: int = 12) -> VBoxContainer:
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", gap)
	return column

func _build_ui() -> void:
	var background := ColorRect.new()
	background.color = DARK
	background.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(background)
	var layout := VBoxContainer.new()
	layout.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layout.add_theme_constant_override("separation", 0)
	add_child(layout)
	var header := PanelContainer.new()
	header.add_theme_stylebox_override("panel", _box(INK, 0))
	layout.add_child(header)
	var head_row := HBoxContainer.new()
	head_row.add_theme_constant_override("separation", 18)
	header.add_child(head_row)
	head_row.add_child(_text("✦  BEAN LYF", 25, MINT))
	var subtitle := _text("YOUR LITTLE WORLD  /  A QUIET PLACE TO GROW", 12, MUTED)
	subtitle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_row.add_child(subtitle)
	var studio := _button("Open Studio ↗")
	studio.pressed.connect(_open_studio)
	head_row.add_child(studio)
	var row := HBoxContainer.new()
	row.size_flags_vertical = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("separation", 10)
	layout.add_child(row)
	var left := PanelContainer.new()
	left.custom_minimum_size.x = 235
	left.add_theme_stylebox_override("panel", _box(INK, 0))
	row.add_child(left)
	var side := _stack(15)
	left.add_child(side)
	side.add_child(_text("YOUR GARDEN", 12, MINT))
	side.add_child(_text("Every little life begins somewhere.", 21))
	var new_button := _button("+ Create a creature", true)
	new_button.pressed.connect(func(): onboarding.show(); name_input.grab_focus())
	side.add_child(new_button)
	side.add_child(_text("My creatures", 14, MUTED))
	creature_picker = OptionButton.new()
	creature_picker.item_selected.connect(_select_creature)
	side.add_child(creature_picker)
	name_label = _text("Welcome home", 25)
	side.add_child(name_label)
	activity_label = _text("Give your first creature a name to begin.", 13, MUTED)
	side.add_child(activity_label)
	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	side.add_child(spacer)
	side.add_child(_text("LOCAL FIRST  •  NO CONNECTION REQUIRED", 11, MINT))
	side.add_child(_text("Your creatures and their days are saved on this device.", 12, MUTED))
	var middle := _stack(8)
	middle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(middle)
	var caption := _text("THE MEADOW     /     Tap anywhere to guide your creature", 13, MUTED)
	middle.add_child(caption)
	canvas = Habitat.new()
	canvas.custom_minimum_size = Vector2(400, 400)
	canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	canvas.ground_tapped.connect(_move_to)
	middle.add_child(canvas)
	status_label = _text("A peaceful day awaits.", 15, MINT)
	middle.add_child(status_label)
	var right := PanelContainer.new()
	right.custom_minimum_size.x = 274
	right.add_theme_stylebox_override("panel", _box(INK, 0))
	row.add_child(right)
	var care_scroll := ScrollContainer.new()
	care_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	care_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	right.add_child(care_scroll)
	var care := _stack(12)
	care_scroll.add_child(care)
	care.add_child(_text("THE DAILY CHECK-IN", 12, MINT))
	care.add_child(_text("How are we feeling?", 22))
	time_label = _text("Day 1  •  Morning", 13, MUTED)
	care.add_child(time_label)
	for entry in [["Hunger", "hunger"], ["Energy", "energy"], ["Happiness", "mood"], ["Health", "health"]]:
		care.add_child(_text(str(entry[0]), 13, MUTED))
		var bar := ProgressBar.new()
		bar.custom_minimum_size.y = 16
		bar.show_percentage = false
		bar.max_value = 100
		bar.add_theme_stylebox_override("background", _box(PANEL, 6))
		bar.add_theme_stylebox_override("fill", _box(MINT, 6))
		care.add_child(bar)
		need_bars[str(entry[1])] = bar
	care.add_child(_text("CARE & CONNECTION", 12, MINT))
	for action in [["Feed berries", "feed"], ["Play together", "play"], ["Take a rest", "rest"], ["Give water", "water"], ["Say hello", "pet"]]:
		var button := _button(str(action[0]), str(action[1]) == "feed")
		button.pressed.connect(_act.bind(str(action[1])))
		care.add_child(button)
		care_buttons.append(button)
	save_button = _button("Save progress")
	save_button.pressed.connect(_manual_save)
	care.add_child(save_button)
	onboarding = CenterContainer.new()
	onboarding.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	onboarding.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(onboarding)
	var modal := PanelContainer.new()
	modal.custom_minimum_size = Vector2(460, 0)
	modal.add_theme_stylebox_override("panel", _box(PANEL, 20))
	onboarding.add_child(modal)
	var form := _stack(15)
	modal.add_child(form)
	form.add_child(_text("MEET YOUR NEW FRIEND", 12, MINT))
	form.add_child(_text("A little life, a big world.", 28))
	form.add_child(_text("Choose a name and a look. You can begin playing right away.", 14, MUTED))
	creation_error = _text("", 13, Color("f6b6a2"))
	form.add_child(creation_error)
	name_input = LineEdit.new()
	name_input.placeholder_text = "Creature name (1–100 characters)"
	name_input.max_length = 100
	form.add_child(name_input)
	name_input.text_submitted.connect(func(_value: String): _create_creature())
	form.add_child(_text("Coat colour", 13, MUTED))
	color_picker = OptionButton.new()
	for value in COLOR_NAMES:
		color_picker.add_item(value)
	color_picker.select(0)
	form.add_child(color_picker)
	form.add_child(_text("Personality", 13, MUTED))
	trait_picker = OptionButton.new()
	for value in TRAITS:
		trait_picker.add_item(value)
	trait_picker.select(0)
	form.add_child(trait_picker)
	form.add_child(_text("Shape", 13, MUTED))
	plan_picker = OptionButton.new()
	for value in PLANS:
		plan_picker.add_item(value)
	plan_picker.select(0)
	form.add_child(plan_picker)
	var create := _button("Welcome to the meadow →", true)
	create.pressed.connect(_create_creature)
	form.add_child(create)
	back_button = _button("Back to my garden")
	back_button.pressed.connect(_close_onboarding)
	form.add_child(back_button)
	_refresh_hud()

func _open_studio() -> void:
	if not _save():
		return
	get_tree().auto_accept_quit = true
	get_tree().change_scene_to_file("res://scenes/main.tscn")

func _close_onboarding() -> void:
	if not profile.is_empty():
		onboarding.hide()

func _default_world() -> Dictionary:
	var result: Dictionary = Environment.fresh("The Meadow")
	result.objects = [Environment.world_object("food", 146, 430),
		Environment.world_object("shelter", 652, 402), Environment.world_object("toy", 518, 485)]
	return result

func _world_for(creature_id: String) -> Dictionary:
	var entries: Array[Dictionary] = repo.list_environments()
	for entry in entries:
		if entry.has("error"):
			continue
		var loaded: Dictionary = repo.environments.load_latest(str(entry.id))
		if loaded.get("error", "").is_empty() and loaded.environment.placements.any(func(p: Dictionary) -> bool: return str(p.creature_id) == creature_id):
			habitat_revision = int(loaded.revision)
			return loaded.environment
	return {}

func _create_message(message: String) -> void:
	creation_error.text = message
	status_label.text = message

func _create_creature() -> void:
	var chosen_name := name_input.text.strip_edges()
	if chosen_name.is_empty() or chosen_name.length() > 100:
		_create_message("Choose a name between 1 and 100 characters.")
		return
	var candidate: Dictionary = Typed.fresh(chosen_name)
	candidate.body.primary_color = COLORS[color_picker.selected]
	candidate.body.plan = PLANS[plan_picker.selected].to_lower()
	candidate.personality.temperament = TRAITS[trait_picker.selected].to_lower()
	candidate.personality.traits = [candidate.personality.temperament]
	var invalid: String = Typed.validate(candidate)
	if not invalid.is_empty():
		_create_message("Check appearance: " + invalid)
		return
	var forge: Dictionary = Forge.fresh()
	forge.id = candidate.id
	forge.name = chosen_name
	forge.description = "Created in the meadow."
	var body: Dictionary = Forge.component("body")
	body.color = candidate.body.primary_color
	forge.components = [body]
	var result: Dictionary = repo.save_creature(forge, 0)
	if not result.get("error", "").is_empty():
		_create_message("Could not save creature: " + str(result.error))
		return
	var created_world: Dictionary = _default_world()
	created_world.placements.append(Environment.placement(str(candidate.id), 400.0, 310.0))
	var saved_world: Dictionary = repo.environments.save(created_world, 0)
	if not saved_world.get("error", "").is_empty():
		_create_message("Creature saved, but habitat needs repair: " + str(saved_world.error))
		return
	var initial: Dictionary = repo.get_life_profile(str(candidate.id))
	if not initial.get("error", "").is_empty():
		_create_message("Creature saved, but life needs repair: " + str(initial.error))
		return
	var fresh: Dictionary = initial.profile
	fresh.identity.attributes = {"species": candidate.species, "traits": candidate.personality.temperament,
		"preference_food": "berry", "habitat": "The Meadow", "needs_profile": JSON.stringify(candidate.needs_profile)}
	fresh.simulation.environment_id = str(created_world.id)
	fresh.simulation.position = {"x": 400.0, "y": 310.0}
	var saved_life: Dictionary = repo.save_life_profile(fresh, int(initial.revision))
	if not saved_life.get("error", "").is_empty():
		_create_message("Creature saved, but life checkpoint needs repair: " + str(saved_life.error))
		return
	var archived: Dictionary = Catalog.save_creature(candidate, fresh, 0)
	if not archived.get("error", "").is_empty():
		_create_message("Life saved; appearance archive needs repair: " + str(archived.error))
		return
	_reload_collection(str(candidate.id))
	status_label.text = "%s has arrived! Try feeding, playing or exploring the meadow." % chosen_name
	onboarding.hide()


func _reload_collection(preferred_id: String = "") -> void:
	creature_picker.clear()
	var selected := -1
	for entry in repo.list_creatures():
		if entry.has("error") or not Catalog.load_creature(str(entry.id)).get("error", "").is_empty() or _world_for(str(entry.id)).is_empty():
			continue
		creature_picker.add_item(str(entry.name))
		creature_picker.set_item_metadata(creature_picker.item_count - 1, str(entry.id))
		if str(entry.id) == preferred_id:
			selected = creature_picker.item_count - 1
	if creature_picker.item_count == 0:
		onboarding.show()
		return
	if selected < 0:
		selected = 0
	creature_picker.select(selected)
	_select_creature(selected)
	onboarding.hide()

func _select_creature(index: int) -> void:
	if index < 0 or index >= creature_picker.item_count:
		return
	if has_unsaved and not _save():
		return
	var id := str(creature_picker.get_item_metadata(index))
	var loaded: Dictionary = repo.get_life_profile(id)
	if not loaded.get("error", "").is_empty():
		status_label.text = "Could not open life state: " + str(loaded.error)
		return
	var typed_result: Dictionary = Catalog.load_creature(id)
	if not typed_result.get("error", "").is_empty():
		status_label.text = "Could not open appearance: " + str(typed_result.error)
		return
	var habitat: Dictionary = _world_for(id)
	if habitat.is_empty():
		status_label.text = "Habitat placement is missing. Creature data was not changed."
		return
	var next_engine = Engine.new()
	var profile_copy: Dictionary = loaded.profile
	var problem: String = next_engine.bind(profile_copy, habitat)
	if not problem.is_empty():
		status_label.text = "Habitat could not start: " + problem
		return
	problem = next_engine.start()
	if not problem.is_empty():
		status_label.text = "Simulation could not start: " + problem
		return
	profile = profile_copy
	walk_target = Vector2(-1, -1)
	typed = typed_result.blueprint
	world = habitat
	life_revision = int(loaded.revision)
	typed_revision = int(typed_result.revision)
	engine = next_engine
	has_unsaved = true # placement initialization/running status are checkpointed
	ticks_since_save = 0
	name_label.text = str(profile.identity.name)
	status_label.text = "Welcome back, %s. Your meadow is ready." % str(profile.identity.name)
	_refresh_hud()
	_save()

func _refresh_hud() -> void:
	for button in care_buttons:
		button.disabled = profile.is_empty()
	if save_button != null:
		save_button.disabled = profile.is_empty()
	if back_button != null:
		back_button.disabled = profile.is_empty()
	if profile.is_empty():
		return
	var needs: Dictionary = profile.simulation.needs
	var development: Dictionary = profile.development
	need_bars["hunger"].value = 100.0 * (1.0 - float(needs.hunger))
	need_bars["energy"].value = 100.0 * float(needs.energy)
	need_bars["mood"].value = 100.0 * float(development.mood)
	need_bars["health"].value = 100.0 * float(development.health)
	time_label.text = "Day %d  •  Tick %d  •  Growth %d%%" % [1 + floori(float(profile.simulation.tick) / 120.0), int(profile.simulation.tick), int(float(development.growth) * 100.0)]
	activity_label.text = "Feeling %s  ·  %s  ·  %s" % ["bright" if float(development.mood) >= 0.55 else "quiet", str(typed.personality.temperament), str(profile.simulation.current_behaviour.action)]
	canvas.profile = profile
	canvas.creature = typed
	canvas.world = world
	canvas.queue_redraw()

func _move_to(position: Vector2) -> void:
	if profile.is_empty():
		return
	walk_target = position
	canvas.show_response("explore")
	status_label.text = "%s is heading across the meadow." % str(profile.identity.name)


func _act(action: String) -> void:
	if profile.is_empty():
		return
	var d: Dictionary = profile.development
	var needs: Dictionary = profile.simulation.needs
	match action:
		"feed":
			var fed: Dictionary = Care.feed(profile, "berry", str(profile.identity.attributes.get("preference_food", "")))
			if not str(fed.get("error", "")).is_empty():
				status_label.text = str(fed.error)
				return
			status_label.text = "%s enjoyed berries. Hunger eased and trust grew." % str(profile.identity.name)
		"play":
			if float(needs.energy) < 0.12:
				status_label.text = "%s is too tired to play. Let them rest first." % str(profile.identity.name)
				return
			needs.energy = clampf(float(needs.energy) - 0.12, 0.0, 1.0)
			needs.hunger = clampf(float(needs.hunger) + 0.05, 0.0, 1.0)
			d.mood = clampf(float(d.mood) + 0.13, 0.0, 1.0)
			d.experience += 2
			d.growth = clampf(float(d.growth) + 0.015, 0.0, 1.0)
			status_label.text = "Playtime! Happiness rose, but %s used some energy." % str(profile.identity.name)
		"rest":
			needs.energy = clampf(float(needs.energy) + 0.3, 0.0, 1.0)
			needs.rest = clampf(float(needs.rest) + 0.3, 0.0, 1.0)
			d.mood = clampf(float(d.mood) + 0.03, 0.0, 1.0)
			status_label.text = "%s curled up for a restorative nap." % str(profile.identity.name)
		"water":
			var watered: Dictionary = Care.give_water(profile)
			if not str(watered.get("error", "")).is_empty():
				status_label.text = str(watered.error)
				return
			status_label.text = "%s had a drink. Thirst eased." % str(profile.identity.name)
		"pet":
			needs.social = clampf(float(needs.social) + 0.10, 0.0, 1.0)
			d.trust = clampf(float(d.trust) + 0.045, 0.0, 1.0)
			d.bonding = clampf(float(d.bonding) + 0.035, 0.0, 1.0)
			d.mood = clampf(float(d.mood) + 0.06, 0.0, 1.0)
			d.last_interaction_unix = int(Time.get_unix_time_from_system())
			status_label.text = "%s leaned closer. Your bond grew." % str(profile.identity.name)
		_:
			return
	if action in ["play", "rest", "pet"]:
		profile.simulation.current_behaviour = {"action": "rest" if action == "rest" else "interact", "target_id": "", "tick": int(profile.simulation.tick)}
	has_unsaved = true
	canvas.show_response(action)
	_refresh_hud()
	_save()

func _manual_save() -> void:
	if not has_unsaved:
		status_label.text = "Everything is already saved on this device."
	else:
		_save()

func _save() -> bool:
	if profile.is_empty() or not has_unsaved:
		return true
	var saved: Dictionary = repo.save_life_profile(profile, life_revision)
	if not str(saved.get("error", "")).is_empty():
		status_label.text = "Save blocked; progress remains in memory. " + str(saved.error)
		return false
	life_revision = int(saved.revision)
	# Keep the typed appearance archive's physical profile current too.
	var archived: Dictionary = Catalog.save_creature(typed, profile, typed_revision)
	if not str(archived.get("error", "")).is_empty():
		status_label.text = "Life saved; appearance archive needs retry: " + str(archived.error)
		return false
	typed_revision = int(archived.revision)
	# Keep the authoritative habitat placement in sync with Life Core's
	# position. If publication fails, retain the live state and retry later.
	var updated_world: Dictionary = world.duplicate(true)
	var position: Dictionary = profile.simulation.position
	var placement_changed := false
	for placement in updated_world.placements:
		if str(placement.creature_id) == str(profile.creature_id):
			if not is_equal_approx(float(placement.x), float(position.x)) or not is_equal_approx(float(placement.y), float(position.y)):
				placement.x = float(position.x)
				placement.y = float(position.y)
				placement_changed = true
			break
	if placement_changed:
		var placed: Dictionary = repo.environments.save(updated_world, habitat_revision)
		if not str(placed.get("error", "")).is_empty():
			status_label.text = "Life saved; habitat checkpoint needs retry: " + str(placed.error)
			return false
		habitat_revision = int(placed.revision)
		world = updated_world
		canvas.world = world
	has_unsaved = false
	ticks_since_save = 0
	if not status_label.text.ends_with("  ·  Saved"):
		status_label.text += "  ·  Saved"
	return true
