extends Control

const Store = preload("res://scripts/settings_store.gd")
const SessionLogScript = preload("res://scripts/session_log.gd")
const Orbit = preload("res://scripts/orbit_art.gd")
const Forge = preload("res://scripts/forge/forge.gd")
const CreatureStudio = preload("res://scripts/forge/creature_studio.gd")
const BlueprintStore = preload("res://scripts/forge/blueprint_store.gd")
const Config = preload("res://scripts/core/config.gd")
const AppState = preload("res://scripts/core/app_state.gd")
const AppServices = preload("res://scripts/core/app_services.gd")
const Repository = preload("res://scripts/data/repository.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const Environment = preload("res://scripts/world/environment.gd")
const BG := Color("080d16")
const PANEL := Color("101c29")
const PANEL_ALT := Color("142231")
const BORDER := Color("263c4b")
const CYAN := Color("39e6d0")
const VIOLET := Color("9278ff")
const GREEN := Color("c6f36a")
const WHITE := Color("edf3f8")
const MUTED := Color("93a8b8")

var store = Store.new()
var logger = SessionLogScript.new()
var settings: Dictionary = {}
var settings_writable := true
var settings_revision := 0
var start_warning := ""
var current_page := "home"
var pages: Dictionary = {}
var nav: Dictionary = {}
var text_nodes: Array[Control] = []
var scale_select: OptionButton
var start_select: OptionButton
var save_button: Button
var save_message: Label
var data_status: Label
var refresh_data_button: Button
var reload_button: Button
var recovery_select: OptionButton
var recovery_refresh: Button
var recovery_button: Button
var recovery_confirm: ConfirmationDialog
var recovery_message: Label
var recovery_points: Array[Dictionary] = []
var recovery_revision := 0
var pending_recovery: Dictionary = {}
var page_title: Label
var page_index: Label
var collection_list: ItemList
var collection_status: Label
# Collection uses the unified repository (repo.creatures) exclusively.
var state = AppState.new()
var services = AppServices.new()
var repo = Repository.new()
var collection_search: LineEdit
var collection_sort: OptionButton
var collection_rename: LineEdit
var home_recent: Label
var home_status: Label
var env_list: ItemList
var env_status: Label
var env_name: LineEdit
var env_store = null
var life_select: OptionButton
var life_status: Label
var life_instincts: Dictionary = {}
var life_goals_text: TextEdit
var life_autonomy: OptionButton
var life_profile: Dictionary = {}
var life_revision := 0
var memory_status: Label
var memory_list: ItemList
var asset_list: ItemList
var asset_status: Label
var asset_dialog: FileDialog
var notify_label: Label

func _ready() -> void:
	services.start()
	env_store = services.environments
	var logging_ok: bool = logger.start()
	var loaded: Dictionary = store.load_settings()
	settings = loaded["values"]
	settings_writable = loaded["writable"]
	settings_revision = loaded["revision"]
	start_warning = loaded["warning"]
	if not start_warning.is_empty():
		logger.event("SETTINGS_RECOVERED")
	if not logging_ok:
		start_warning += ("  " if not start_warning.is_empty() else "") + "Local log unavailable. Check user-data folder permissions."
	_build_interface()
	_apply_scale()
	_navigate(settings["start_page"])

func _exit_tree() -> void:
	logger.finish()
	services.shutdown()

func _box(color: Color, border: Color = BORDER, radius: int = 10, margin: int = 20) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.border_color = border
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.content_margin_left = margin
	style.content_margin_right = margin
	style.content_margin_top = margin
	style.content_margin_bottom = margin
	return style

func _label(value: String, size: int = 14, color: Color = WHITE) -> Label:
	var node := Label.new()
	node.text = value
	node.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	node.add_theme_color_override("font_color", color)
	node.set_meta("base_font_size", size)
	text_nodes.append(node)
	return node

func _button(value: String, accent: bool = false) -> Button:
	var button := Button.new()
	button.text = value
	button.custom_minimum_size.y = 44
	button.alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.focus_mode = Control.FOCUS_ALL
	button.set_meta("base_font_size", 14)
	text_nodes.append(button)
	button.add_theme_color_override("font_color", BG if accent else WHITE)
	button.add_theme_color_override("font_hover_color", BG if accent else CYAN)
	button.add_theme_color_override("font_focus_color", BG if accent else CYAN)
	button.add_theme_stylebox_override("normal", _box(CYAN if accent else PANEL, CYAN if accent else BORDER, 6, 12))
	button.add_theme_stylebox_override("hover", _box(Color("72f0df") if accent else PANEL_ALT, CYAN, 6, 12))
	button.add_theme_stylebox_override("pressed", _box(Color("2ab9a8") if accent else PANEL_ALT, CYAN, 6, 12))
	button.add_theme_stylebox_override("focus", _box(Color(0, 0, 0, 0), VIOLET, 6, 12))
	return button

func _option() -> OptionButton:
	var option := OptionButton.new()
	option.set_meta("base_font_size", 14)
	text_nodes.append(option)
	option.add_theme_color_override("font_color", WHITE)
	option.add_theme_color_override("font_hover_color", CYAN)
	option.add_theme_stylebox_override("normal", _box(PANEL_ALT, BORDER, 6, 10))
	option.add_theme_stylebox_override("hover", _box(PANEL_ALT, CYAN, 6, 10))
	option.add_theme_stylebox_override("pressed", _box(PANEL_ALT, CYAN, 6, 10))
	option.add_theme_stylebox_override("focus", _box(Color(0, 0, 0, 0), VIOLET, 6, 10))
	return option

func _card() -> PanelContainer:
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", _box(PANEL))
	return card

func _stack(spacing: int = 12) -> VBoxContainer:
	var node := VBoxContainer.new()
	node.add_theme_constant_override("separation", spacing)
	return node

func _build_interface() -> void:
	var background := ColorRect.new()
	background.color = BG
	background.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	background.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(background)
	var outer := MarginContainer.new()
	outer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	outer.add_theme_constant_override("margin_left", 20)
	outer.add_theme_constant_override("margin_right", 20)
	outer.add_theme_constant_override("margin_top", 20)
	outer.add_theme_constant_override("margin_bottom", 20)
	add_child(outer)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 18)
	outer.add_child(row)
	var rail := PanelContainer.new()
	rail.custom_minimum_size.x = 220
	rail.add_theme_stylebox_override("panel", _box(Color("0d1824"), BORDER, 10, 20))
	row.add_child(rail)
	var rail_stack := _stack(10)
	rail.add_child(rail_stack)
	rail_stack.add_child(_label("◈  BEAN LYF", 21, WHITE))
	rail_stack.add_child(_label("DIGITAL LIFE  /  LOCAL", 10, CYAN))
	var space := Control.new()
	space.custom_minimum_size.y = 35
	rail_stack.add_child(space)
	rail_stack.add_child(_label("WORKSPACE", 10, MUTED))
	for entry in [["home", "01   Overview"], ["collection", "02   Collection"], ["forge", "03   Creature Forge"], ["studio", "04   Creature Studio"], ["environment", "05   Environment"], ["life", "06   Life Core"], ["memory", "07   Memory"], ["assets", "08   Assets"], ["settings", "09   Settings"], ["data", "10   Local data"]]:
		var button := _button(entry[1])
		button.pressed.connect(_navigate.bind(entry[0]))
		rail_stack.add_child(button)
		nav[entry[0]] = button
	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rail_stack.add_child(spacer)
	rail_stack.add_child(_label("M3  /  PROCEDURAL STUDIO", 10, GREEN))
	rail_stack.add_child(_label("Local construction works offline.\nBEAN AI service jobs are not connected.", 11, MUTED))
	var main := _stack(16)
	main.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(main)
	var top := HBoxContainer.new()
	main.add_child(top)
	var titles := _stack(3)
	titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(titles)
	page_index = _label("YOUR WORKSPACE  /  01", 10, CYAN)
	titles.add_child(page_index)
	page_title = _label("Overview", 25, WHITE)
	titles.add_child(page_title)
	var badge := _label("●  LOCAL FOUNDATION", 11, GREEN)
	badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	top.add_child(badge)
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	main.add_child(scroll)
	var page_host := _stack()
	page_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(page_host)
	pages["home"] = _home_page()
	pages["collection"] = _collection_page()
	pages["forge"] = Forge.new()
	var creature_studio = CreatureStudio.new()
	creature_studio.configure(services.creature_projects)
	pages["studio"] = creature_studio
	pages["environment"] = _environment_page()
	pages["life"] = _life_page()
	pages["memory"] = _memory_page()
	pages["assets"] = _assets_page()
	pages["settings"] = _settings_page()
	pages["data"] = _data_page()
	for key in ["home", "collection", "forge", "studio", "environment", "life", "memory", "assets", "settings", "data"]:
		page_host.add_child(pages[key])
	notify_label = _label("", 12, GREEN)
	main.add_child(notify_label)
	if not start_warning.is_empty():
		var warning := _label(start_warning, 12, Color("ffcc7a"))
		main.add_child(warning)
	main.add_child(_label("BEAN LYF  /  FOUNDATION + LOCAL PROCEDURAL STUDIO                         MADE FOR LOCAL LIFE", 10, MUTED))

func _home_page() -> VBoxContainer:
	var page := _stack(14)
	var hero := _card()
	page.add_child(hero)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 20)
	hero.add_child(row)
	var copy := _stack(14)
	copy.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(copy)
	copy.add_child(_label("THE BEGINNING  /  01", 11, CYAN))
	copy.add_child(_label("A space for\nlife to emerge.", 34, WHITE))
	copy.add_child(_label("A considered foundation for the worlds and lifeforms you will create. Your workspace starts here, on your device.", 15, MUTED))
	var open_settings := _button("Set up your workspace  →", true)
	open_settings.pressed.connect(_navigate.bind("settings"))
	copy.add_child(open_settings)
	var art = Orbit.new()
	art.custom_minimum_size = Vector2(200, 240)
	art.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	art.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_child(art)
	var header := HBoxContainer.new()
	page.add_child(header)
	var title := _label("Your foundation", 18, WHITE)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(title)
	header.add_child(_label("DESIGNED TO GROW  /  01—03", 10, MUTED))
	var cards := HBoxContainer.new()
	cards.add_theme_constant_override("separation", 12)
	page.add_child(cards)
	for entry in [["01 / SPACE", "Your collection", "Open Creature Forge to create an editable local draft.", CYAN], ["02 / CONTROL", "Your settings", "Choose your starting page and a comfortable text size.", VIOLET], ["03 / DIRECTION", "The Life Engine", "Memory, behaviour and autonomy are planned for later milestones.", GREEN]]:
		var card := _card()
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		cards.add_child(card)
		var v := _stack(12)
		card.add_child(v)
		v.add_child(_label(entry[0], 10, entry[3]))
		v.add_child(_label(entry[1], 16, WHITE))
		v.add_child(_label(entry[2], 12, MUTED))
	var quick := _card()
	page.add_child(quick)
	var qv := _stack(10)
	quick.add_child(qv)
	qv.add_child(_label("QUICK CREATION  /  LOCAL", 11, CYAN))
	var quick_row := HBoxContainer.new()
	quick_row.add_theme_constant_override("separation", 10)
	qv.add_child(quick_row)
	var new_creature := _button("New creature in Forge  →", true)
	new_creature.pressed.connect(_navigate.bind("forge"))
	quick_row.add_child(new_creature)
	var studio_button := _button("Open Creature Studio")
	studio_button.pressed.connect(_navigate.bind("studio"))
	quick_row.add_child(studio_button)
	var new_env := _button("New environment")
	new_env.pressed.connect(_navigate.bind("environment"))
	quick_row.add_child(new_env)
	home_recent = _label("Recently opened: none yet.", 13, MUTED)
	qv.add_child(home_recent)
	home_status = _label("", 12, MUTED)
	qv.add_child(home_status)
	return page

func _refresh_home() -> void:
	var creatures: Array[Dictionary] = repo.list_creatures()
	var readable := 0
	for entry in creatures:
		if not entry.has("error"):
			readable += 1
	home_status.text = "%d saved creature(s)  ·  %d environment(s)  ·  %d asset(s)" % [readable, repo.list_environments().size(), repo.list_assets().size()]
	if state.recent_entities.is_empty():
		home_recent.text = "Recently opened: none yet. Open a creature from Collection."
	else:
		var names: Array[String] = []
		for id in state.recent_entities:
			for entry in creatures:
				if entry.id == id:
					names.append(entry.name)
		home_recent.text = "Recently opened: " + (", ".join(names) if not names.is_empty() else "none yet.")

func _collection_page() -> VBoxContainer:
	var page := _stack(14)
	var card := _card()
	page.add_child(card)
	var v := _stack(14)
	card.add_child(v)
	v.add_child(_label("YOUR LIFE / 02", 11, CYAN))
	v.add_child(_label("Your saved creatures.", 28, WHITE))
	v.add_child(_label("Local blueprint drafts saved from Creature Forge. Select one and open it in the Forge to edit. No Life Engine simulation is running yet.", 15, MUTED))
	collection_list = ItemList.new()
	collection_list.custom_minimum_size = Vector2(400, 160)
	v.add_child(collection_list)
	collection_status = _label("No saved creatures yet. Open Creature Forge to create one.", 12, MUTED)
	v.add_child(collection_status)
	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 10)
	v.add_child(actions)
	var refresh := _button("Refresh list  ↻")
	refresh.pressed.connect(_refresh_collection)
	actions.add_child(refresh)
	var open := _button("Open in Creature Forge  →", true)
	open.pressed.connect(_open_collection_selection)
	actions.add_child(open)
	var forge_button := _button("Go to Creature Forge")
	forge_button.pressed.connect(_navigate.bind("forge"))
	actions.add_child(forge_button)
	var tools := HBoxContainer.new()
	tools.add_theme_constant_override("separation", 10)
	v.add_child(tools)
	collection_search = LineEdit.new()
	collection_search.placeholder_text = "Search by name..."
	collection_search.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	collection_search.text_changed.connect(_refresh_collection)
	tools.add_child(collection_search)
	collection_sort = _option()
	collection_sort.add_item("Name A–Z")
	collection_sort.add_item("Name Z–A")
	collection_sort.add_item("Most components")
	collection_sort.item_selected.connect(_refresh_collection)
	tools.add_child(collection_sort)
	var manage := HBoxContainer.new()
	manage.add_theme_constant_override("separation", 10)
	v.add_child(manage)
	collection_rename = LineEdit.new()
	collection_rename.placeholder_text = "New name for selected..."
	collection_rename.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	manage.add_child(collection_rename)
	var rename_button := _button("Rename selected")
	rename_button.pressed.connect(_rename_collection_selection)
	manage.add_child(rename_button)
	var trash_button := _button("Move selected to trash")
	trash_button.pressed.connect(_trash_collection_selection)
	manage.add_child(trash_button)
	return page

func _refresh_collection(_arg = null) -> void:
	collection_list.clear()
	var entries: Array[Dictionary] = repo.list_creatures()
	var query := ""
	if collection_search != null:
		query = collection_search.text.strip_edges().to_lower()
	var sort_mode := 0
	if collection_sort != null:
		sort_mode = collection_sort.selected
	var filtered: Array[Dictionary] = []
	for entry in entries:
		if query.is_empty() or entry.name.to_lower().contains(query):
			filtered.append(entry)
	filtered.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if sort_mode == 1:
			return a.name > b.name
		if sort_mode == 2:
			return a.components > b.components
		return a.name < b.name)
	if filtered.is_empty():
		collection_status.text = "No saved creatures yet. Open Creature Forge to create one." if entries.is_empty() else "No creatures match your search."
		return
	var readable := 0
	for entry in filtered:
		if entry.has("error"):
			collection_list.add_item("Unreadable draft  ·  %s" % entry.id.substr(0, 8))
		else:
			readable += 1
			collection_list.add_item("%s  ·  %d components  ·  rev %d" % [entry.name, entry.components, entry.revision])
		collection_list.set_item_metadata(collection_list.item_count - 1, entry.id)
	collection_status.text = "%d saved creature(s). Select one, then open it in the Forge." % readable

func _rename_collection_selection() -> void:
	var index := collection_list.selected
	if index < 0:
		collection_status.text = "Select a creature first."
		return
	var id: String = collection_list.get_item_metadata(index)
	var result: Dictionary = repo.rename_creature(id, collection_rename.text)
	if result.error.is_empty():
		collection_status.text = "Renamed. Saved as revision %d." % result.revision
		_notify("Creature renamed.")
		_refresh_collection()
	else:
		collection_status.text = result.error

func _trash_collection_selection() -> void:
	var index := collection_list.selected
	if index < 0:
		collection_status.text = "Select a creature first."
		return
	var id: String = collection_list.get_item_metadata(index)
	var result: Dictionary = repo.trash_creature(id)
	if result.error.is_empty():
		collection_status.text = "Moved to trash (nothing permanently deleted)."
		_notify("Creature moved to trash.")
		_refresh_collection()
	else:
		collection_status.text = result.error

func _open_collection_selection() -> void:
	var index := collection_list.selected
	if index < 0:
		collection_status.text = "Select a creature first."
		return
	var id: String = collection_list.get_item_metadata(index)
	var forge = pages["forge"]
	if forge.open_draft(id):
		state.record_recent(id)
		_navigate("forge")
	else:
		collection_status.text = forge.notice.text

func _environment_page() -> VBoxContainer:
	var page := _stack(14)
	var card := _card()
	page.add_child(card)
	var v := _stack(12)
	card.add_child(v)
	v.add_child(_label("ENVIRONMENT STUDIO  /  FOUNDATION", 11, CYAN))
	v.add_child(_label("Worlds for your creatures.", 28, WHITE))
	v.add_child(_label("Environments are saved locally as versioned data. Placement and simulation arrive in a later milestone; this page manages the data honestly.", 15, MUTED))
	env_list = ItemList.new()
	env_list.custom_minimum_size = Vector2(400, 120)
	v.add_child(env_list)
	env_status = _label("No environments yet.", 12, MUTED)
	v.add_child(env_status)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	v.add_child(row)
	env_name = LineEdit.new()
	env_name.placeholder_text = "Environment name"
	env_name.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(env_name)
	var create := _button("Create environment  →", true)
	create.pressed.connect(_create_environment)
	row.add_child(create)
	var refresh := _button("Refresh")
	refresh.pressed.connect(_refresh_environments)
	row.add_child(refresh)
	return page

func _refresh_environments() -> void:
	env_list.clear()
	var entries: Array[Dictionary] = repo.list_environments()
	if entries.is_empty():
		env_status.text = "No environments yet. Create one above."
		return
	for entry in entries:
		env_list.add_item(entry.name if not entry.has("error") else "Unreadable environment")
		env_list.set_item_metadata(env_list.item_count - 1, entry.id)
	env_status.text = "%d environment(s) saved locally." % entries.size()

func _create_environment() -> void:
	var result: Dictionary = repo.create_environment(env_name.text)
	if result.error.is_empty():
		env_status.text = "Created '%s'." % result.environment.name
		_notify("Environment created.")
		env_name.text = ""
		_refresh_environments()
	else:
		env_status.text = result.error

func _life_page() -> VBoxContainer:
	var page := _stack(14)
	var card := _card()
	page.add_child(card)
	var v := _stack(12)
	card.add_child(v)
	v.add_child(_label("LIFE CORE  /  PROFILES", 11, VIOLET))
	v.add_child(_label("Identity and behaviour profiles.", 28, WHITE))
	v.add_child(_label("Edit instincts, goals and autonomy for a saved creature. These are computational parameters, not real emotions or consciousness. Simulation is not implemented yet.", 15, MUTED))
	life_select = _option()
	life_select.item_selected.connect(_life_selected)
	v.add_child(life_select)
	life_status = _label("Select a creature to load its life profile.", 12, MUTED)
	v.add_child(life_status)
	for key in ["curiosity", "caution", "sociability", "energy"]:
		var row := HBoxContainer.new()
		v.add_child(row)
		var caption := _label(key.capitalize(), 13, WHITE)
		caption.custom_minimum_size.x = 110
		row.add_child(caption)
		var slider := HSlider.new()
		slider.min_value = 0.0
		slider.max_value = 1.0
		slider.step = 0.05
		slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		slider.value_changed.connect(_life_instinct_changed.bind(key))
		row.add_child(slider)
		life_instincts[key] = slider
	life_goals_text = TextEdit.new()
	life_goals_text.placeholder_text = "One goal per line: text | priority (0-1)"
	life_goals_text.custom_minimum_size.y = 70
	v.add_child(life_goals_text)
	var goal_row := HBoxContainer.new()
	goal_row.add_theme_constant_override("separation", 10)
	v.add_child(goal_row)
	var apply_goals := _button("Apply goals")
	apply_goals.pressed.connect(_life_apply_goals)
	goal_row.add_child(apply_goals)
	life_autonomy = _option()
	for level in ["none", "supervised", "autonomous"]:
		life_autonomy.add_item(level.capitalize())
	life_autonomy.item_selected.connect(_life_autonomy_changed)
	goal_row.add_child(life_autonomy)
	var save_life := _button("Save life profile  →", true)
	save_life.pressed.connect(_life_save)
	v.add_child(save_life)
	return page

func _refresh_life() -> void:
	life_select.clear()
	var entries: Array[Dictionary] = repo.list_creatures()
	var index := 0
	for entry in entries:
		if entry.has("error"):
			continue
		life_select.add_item(entry.name)
		life_select.set_item_metadata(life_select.item_count - 1, entry.id)
		if index == 0:
			index = life_select.item_count - 1
	if life_select.item_count > 0:
		life_select.select(index)
		_life_selected(index)
	else:
		life_status.text = "No saved creatures yet. Create one in the Forge first."

func _life_selected(index: int) -> void:
	if index < 0 or life_select.item_count == 0:
		return
	var creature_id: String = life_select.get_item_metadata(index)
	var loaded: Dictionary = repo.get_life_profile(creature_id)
	if not loaded.error.is_empty():
		life_status.text = loaded.error
		return
	life_profile = loaded.profile
	life_revision = loaded.revision
	for key in life_instincts:
		life_instincts[key].set_value_no_signal(float(life_profile.instincts[key]))
	var lines: Array[String] = []
	for goal in life_profile.goals:
		lines.append("%s | %s" % [goal.text, goal.priority])
	life_goals_text.text = "\n".join(lines)
	life_autonomy.select(["none", "supervised", "autonomous"].find(life_profile.memory.autonomy))
	life_status.text = "Loaded life profile (revision %d)." % life_revision

func _life_instinct_changed(value: float, key: String) -> void:
	if life_profile.is_empty():
		return
	life_profile.instincts[key] = value

func _life_apply_goals() -> void:
	if life_profile.is_empty():
		return
	var goals: Array = []
	for line in life_goals_text.text.split("\n"):
		var parts := line.split("|")
		if parts.size() != 2:
			life_status.text = "Goals must be 'text | priority' per line."
			return
		var text := parts[0].strip_edges()
		var priority := float(parts[1].strip_edges())
		if text.is_empty() or priority < 0.0 or priority > 1.0:
			life_status.text = "Goal priority must be 0-1 with non-empty text."
			return
		goals.append(LifeCore.goal("g%d" % goals.size(), text, priority))
	var problem: String = LifeCore.validate_goals(goals)
	if not problem.is_empty():
		life_status.text = problem
		return
	life_profile.goals = goals
	life_status.text = "Goals staged. Save the profile to persist."

func _life_autonomy_changed(index: int) -> void:
	if life_profile.is_empty():
		return
	life_profile.memory.autonomy = ["none", "supervised", "autonomous"][index]

func _life_save() -> void:
	if life_profile.is_empty():
		life_status.text = "Select a creature first."
		return
	var result: Dictionary = repo.save_life_profile(life_profile, life_revision)
	if result.error.is_empty():
		life_revision = result.revision
		life_status.text = "Saved life profile revision %d." % life_revision
		_notify("Life profile saved.")
	else:
		life_status.text = result.error

func _memory_page() -> VBoxContainer:
	var page := _stack(14)
	var card := _card()
	page.add_child(card)
	var v := _stack(12)
	card.add_child(v)
	v.add_child(_label("MEMORY & LEARNING  /  OVERVIEW", 11, GREEN))
	v.add_child(_label("What your creatures remember.", 28, WHITE))
	v.add_child(_label("Experience records are stored locally per creature. Learning and adaptation are not implemented yet; this page shows stored records honestly.", 15, MUTED))
	memory_list = ItemList.new()
	memory_list.custom_minimum_size = Vector2(400, 160)
	v.add_child(memory_list)
	memory_status = _label("No memory records yet.", 12, MUTED)
	v.add_child(memory_status)
	var refresh := _button("Refresh memory  ↻")
	refresh.pressed.connect(_refresh_memory)
	v.add_child(refresh)
	return page

func _refresh_memory() -> void:
	memory_list.clear()
	var total := 0
	for id in repo.life.list_ids():
		var loaded: Dictionary = repo.life.load_latest(id)
		if loaded.error.is_empty():
			for entry in loaded.profile.memory.entries:
				memory_list.add_item("[%s] %s (tick %d)" % [entry.kind, entry.text, entry.tick])
				total += 1
	memory_status.text = "%d memory record(s) across saved creatures." % total if total > 0 else "No memory records yet. Records appear here once experiences are stored."

func _assets_page() -> VBoxContainer:
	var page := _stack(14)
	var card := _card()
	page.add_child(card)
	var v := _stack(12)
	card.add_child(v)
	v.add_child(_label("ASSET LIBRARY  /  LOCAL", 11, CYAN))
	v.add_child(_label("Your local assets.", 28, WHITE))
	v.add_child(_label("Import images, audio or data files into local storage. Assets are copied, never uploaded. Thumbnails and 3D asset support arrive later.", 15, MUTED))
	asset_list = ItemList.new()
	asset_list.custom_minimum_size = Vector2(400, 140)
	v.add_child(asset_list)
	asset_status = _label("No assets imported yet.", 12, MUTED)
	v.add_child(asset_status)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	v.add_child(row)
	var import_button := _button("Import asset file  →", true)
	import_button.pressed.connect(_import_asset_dialog)
	row.add_child(import_button)
	var refresh := _button("Refresh")
	refresh.pressed.connect(_refresh_assets)
	row.add_child(refresh)
	asset_dialog = FileDialog.new()
	asset_dialog.access = FileDialog.ACCESS_FILESYSTEM
	asset_dialog.file_selected.connect(_asset_file_selected)
	page.add_child(asset_dialog)
	return page

func _refresh_assets() -> void:
	asset_list.clear()
	var entries: Array[Dictionary] = repo.list_assets()
	if entries.is_empty():
		asset_status.text = "No assets imported yet."
		return
	for entry in entries:
		asset_list.add_item("%s  ·  %d bytes" % [entry.file, entry.bytes])
	asset_status.text = "%d asset(s) stored locally." % entries.size()

func _import_asset_dialog() -> void:
	asset_dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	asset_dialog.title = "Import asset file"
	asset_dialog.popup_centered_ratio(0.75)

func _asset_file_selected(path: String) -> void:
	var result: Dictionary = repo.import_asset(path)
	if result.error.is_empty():
		asset_status.text = "Imported %s." % result.asset.file
		_notify("Asset imported.")
		_refresh_assets()
	else:
		asset_status.text = result.error

func _settings_page() -> VBoxContainer:
	var page := _stack(14)
	page.add_child(_label("Make this workspace yours.", 22, WHITE))
	page.add_child(_label("Changes are stored locally as settings snapshots, separate from application files. This is not a creature database.", 13, MUTED))
	var card := _card()
	page.add_child(card)
	var v := _stack(16)
	card.add_child(v)
	v.add_child(_label("DISPLAY  /  TEXT SIZE", 11, CYAN))
	v.add_child(_label("Choose a comfortable reading size.", 14, WHITE))
	scale_select = _option()
	for scale in [100, 110, 125]:
		scale_select.add_item("%d%%" % scale, scale)
	scale_select.select([100, 110, 125].find(settings["text_scale"]))
	scale_select.custom_minimum_size = Vector2(180, 42)
	scale_select.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	v.add_child(scale_select)
	v.add_child(_label("STARTUP  /  FIRST PAGE", 11, VIOLET))
	v.add_child(_label("Select the page shown when BEAN LYF opens.", 14, WHITE))
	start_select = _option()
	for item in ["Overview", "Collection", "Settings"]:
		start_select.add_item(item)
	start_select.select(["home", "collection", "settings"].find(settings["start_page"]))
	start_select.custom_minimum_size = Vector2(180, 42)
	start_select.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	v.add_child(start_select)
	save_button = _button("Save settings  →", true)
	save_button.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	save_button.disabled = not settings_writable
	save_button.pressed.connect(_save_settings)
	v.add_child(save_button)
	reload_button = _button("Discard unsaved edits & reload", false)
	reload_button.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	reload_button.pressed.connect(_reload_settings)
	v.add_child(reload_button)
	save_message = _label("Settings are only changed when you save.", 12, MUTED)
	v.add_child(save_message)
	var recovery := _card()
	page.add_child(recovery)
	var r := _stack(14)
	recovery.add_child(r)
	r.add_child(_label("RECOVERY  /  SETTINGS SNAPSHOTS", 11, VIOLET))
	r.add_child(_label("Restore an earlier saved preference as a new snapshot. Existing snapshots are kept.", 14, WHITE))
	recovery_select = _option()
	recovery_select.custom_minimum_size.y = 42
	r.add_child(recovery_select)
	var recovery_actions := HBoxContainer.new()
	recovery_actions.add_theme_constant_override("separation", 10)
	r.add_child(recovery_actions)
	recovery_refresh = _button("Refresh snapshots")
	recovery_refresh.pressed.connect(_refresh_recovery)
	recovery_actions.add_child(recovery_refresh)
	recovery_button = _button("Restore selected  →", true)
	recovery_button.pressed.connect(_confirm_recovery)
	recovery_actions.add_child(recovery_button)
	recovery_message = _label("", 12, MUTED)
	r.add_child(recovery_message)
	recovery_confirm = ConfirmationDialog.new()
	recovery_confirm.title = "Restore saved settings?"
	recovery_confirm.dialog_text = "This discards unsaved settings selections and creates a new snapshot from the selected version. Earlier snapshots are retained."
	recovery_confirm.ok_button_text = "Restore settings"
	recovery_confirm.confirmed.connect(_restore_recovery)
	recovery_confirm.canceled.connect(_cancel_recovery)
	page.add_child(recovery_confirm)
	var version := _card()
	page.add_child(version)
	var vv := _stack(10)
	version.add_child(vv)
	vv.add_child(_label("VERSION  /  ABOUT", 11, CYAN))
	vv.add_child(_label("%s %s  ·  Godot 4.7.2  ·  Blueprint schema v%d" % [Config.APP_NAME, Config.APP_VERSION, Config.BLUEPRINT_SCHEMA], 14, WHITE))
	vv.add_child(_label("Local-first build. No account, no server, no cloud AI required.", 12, MUTED))
	return page

func _data_page() -> VBoxContainer:
	var page := _stack(14)
	page.add_child(_label("Your data stays yours.", 22, WHITE))
	page.add_child(_label("Inspect the local settings and diagnostic files used by this foundation. No creature database is present yet.", 13, MUTED))
	var card := _card()
	page.add_child(card)
	var v := _stack(15)
	card.add_child(v)
	v.add_child(_label("LOCAL USER-DATA DIRECTORY", 11, CYAN))
	var location := LineEdit.new()
	location.text = ProjectSettings.globalize_path("user://")
	location.editable = false
	location.tooltip_text = "Select and copy this path to locate your data."
	location.set_meta("base_font_size", 14)
	text_nodes.append(location)
	v.add_child(location)
	v.add_child(_label("STORAGE STATUS", 11, VIOLET))
	data_status = _label("", 14, WHITE)
	v.add_child(data_status)
	refresh_data_button = _button("Refresh local status  ↻")
	refresh_data_button.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	refresh_data_button.pressed.connect(_refresh_data)
	v.add_child(refresh_data_button)
	v.add_child(_label("Settings snapshots and diagnostic logs are separate from application binaries. Backup and restore are currently manual; see the development instructions.", 12, MUTED))
	v.add_child(_label("Creature, life, environment and asset data live in their own local folders under the user-data directory. Verify a copied backup with tools/verify_backup.py.", 12, MUTED))
	return page

func _refresh_data() -> void:
	var log_dir := DirAccess.open("user://logs")
	var log_text := "%d local log file(s)" % log_dir.get_files().size() if log_dir != null else "Log directory unavailable"
	var loaded: Dictionary = store.load_settings()
	var state := "Settings loaded (write access not tested)" if loaded["writable"] else "Settings saving disabled"
	var files = store._files()
	var snapshot_text := "%d settings snapshot(s)" % files.size() if files != null else "Snapshot count unavailable"
	data_status.text = "%s  ·  %s\n%s" % [state, snapshot_text, log_text]
	if not loaded["warning"].is_empty():
		data_status.text += "\n" + loaded["warning"]

func _reload_settings() -> void:
	var loaded: Dictionary = store.load_settings()
	settings = loaded["values"]
	settings_revision = loaded["revision"]
	settings_writable = loaded["writable"]
	scale_select.select([100, 110, 125].find(settings["text_scale"]))
	start_select.select(["home", "collection", "settings"].find(settings["start_page"]))
	save_button.disabled = not settings_writable
	_apply_scale()
	save_message.text = loaded["warning"] if not loaded["warning"].is_empty() else "Saved settings reloaded. Unsaved edits were discarded."
	save_message.add_theme_color_override("font_color", Color("ffcc7a") if not loaded["warning"].is_empty() else GREEN)

func _refresh_recovery() -> void:
	var loaded: Dictionary = store.load_settings()
	recovery_revision = loaded["revision"]
	recovery_points.clear()
	if loaded["writable"]:
		recovery_points = store.recovery_points()
	recovery_select.clear()
	for point in recovery_points:
		recovery_select.add_item("Snapshot %d  ·  %d%% text  ·  %s" % [point["revision"], point["values"]["text_scale"], point["values"]["start_page"].capitalize()])
	recovery_select.disabled = recovery_points.is_empty()
	recovery_button.disabled = recovery_points.is_empty()
	if not loaded["writable"]:
		recovery_message.text = loaded["warning"]
	elif recovery_points.is_empty():
		recovery_message.text = "No readable settings snapshots are available yet."
	else:
		recovery_message.text = "Select a snapshot, then confirm before restoring."

func _confirm_recovery() -> void:
	var index := recovery_select.selected
	if index < 0 or index >= recovery_points.size():
		return
	pending_recovery = recovery_points[index].duplicate(true)
	pending_recovery["expected_revision"] = recovery_revision
	recovery_confirm.dialog_text = "Restore snapshot %d (%d%% text, %s startup)? This discards unsaved selections and creates a new snapshot; all earlier snapshots are retained." % [pending_recovery["revision"], pending_recovery["values"]["text_scale"], pending_recovery["values"]["start_page"].capitalize()]
	recovery_confirm.popup_centered()

func _cancel_recovery() -> void:
	pending_recovery = {}

func _restore_recovery() -> void:
	if pending_recovery.is_empty():
		return
	var selected := pending_recovery
	pending_recovery = {}
	# An external edit to the selected file must not silently change the
	# values approved in the confirmation dialog.
	var still_present := false
	for point in store.recovery_points():
		if point["file"] == selected["file"] and point["values"] == selected["values"]:
			still_present = true
			break
	if not still_present:
		recovery_message.text = "The selected snapshot changed or is unavailable. Refresh and review it again."
		return
	var err: Error = store.save_settings(selected["values"], selected["expected_revision"])
	if err != OK:
		logger.event("SETTINGS_ERROR")
		if err == ERR_ALREADY_IN_USE:
			recovery_message.text = "Settings changed in another instance. Refresh snapshots and review them again."
		elif err == ERR_BUSY:
			recovery_message.text = "A settings save is locked. Wait, or see the recovery instructions if interrupted."
		else:
			recovery_message.text = "Could not restore settings. Existing snapshots were retained."
		if store.lock_release_failed:
			recovery_message.text += " The save lock could not be cleared; see recovery instructions."
		return
	settings = selected["values"].duplicate()
	settings_revision = selected["expected_revision"] + 1
	settings_writable = true
	save_button.disabled = false
	scale_select.select([100, 110, 125].find(settings["text_scale"]))
	start_select.select(["home", "collection", "settings"].find(settings["start_page"]))
	_apply_scale()
	var logged: bool = logger.event("SETTINGS_SAVED")
	_refresh_recovery()
	recovery_message.text = "Settings restored as a new snapshot. The startup page applies next time."
	if not logged:
		recovery_message.text += " The local log could not be written."
	if store.lock_release_failed:
		recovery_message.text += " The save lock could not be cleared; see recovery instructions."
	save_message.text = "Restored settings are active; previous snapshots were retained."
	save_message.add_theme_color_override("font_color", GREEN if logged and not store.lock_release_failed else Color("ffcc7a"))

func _navigate(id: String) -> void:
	if not pages.has(id):
		return
	state.navigate(id)
	current_page = id
	for key in pages:
		pages[key].visible = key == id
	nav[key].modulate = Color.WHITE if key == id else Color("9cafbc")
	if id == "data":
		_refresh_data()
	elif id == "settings":
		_refresh_recovery()
	elif id == "collection":
		_refresh_collection()
	elif id == "home":
		_refresh_home()
	elif id == "environment":
		_refresh_environments()
	elif id == "life":
		_refresh_life()
	elif id == "memory":
		_refresh_memory()
	elif id == "assets":
		_refresh_assets()
	var titles := {"home": ["YOUR WORKSPACE  /  01", "Overview"], "collection": ["YOUR WORKSPACE  /  02", "Collection"], "forge": ["YOUR WORKSPACE  /  03", "Creature Forge"], "studio": ["YOUR WORKSPACE  /  04", "Creature Studio"], "environment": ["YOUR WORKSPACE  /  05", "Environment Studio"], "life": ["YOUR WORKSPACE  /  06", "Life Core"], "memory": ["YOUR WORKSPACE  /  07", "Memory & Learning"], "assets": ["YOUR WORKSPACE  /  08", "Asset Library"], "settings": ["YOUR WORKSPACE  /  09", "Settings"], "data": ["YOUR WORKSPACE  /  10", "Local data"]}
	page_index.text = titles[id][0]
	page_title.text = titles[id][1]

func _notify(message: String) -> void:
	notify_label.text = message

func _apply_scale() -> void:
	for node in text_nodes:
		if is_instance_valid(node):
			node.add_theme_font_size_override("font_size", roundi(int(node.get_meta("base_font_size")) * int(settings["text_scale"]) / 100.0))
	if pages.has("forge"):
		pages["forge"].set_text_scale(settings["text_scale"])
	if pages.has("studio"):
		pages["studio"].set_text_scale(settings["text_scale"])

func _save_settings() -> void:
	var updated := {"text_scale": scale_select.get_selected_id(), "start_page": ["home", "collection", "settings"][start_select.selected]}
	var err: Error = store.save_settings(updated, settings_revision)
	if err != OK:
		logger.event("SETTINGS_ERROR")
		if err == ERR_ALREADY_IN_USE:
			save_message.text = "Settings changed in another instance. Reload saved settings before saving; your selections are still shown."
		elif err == ERR_BUSY:
			save_message.text = "A settings save is locked. Wait for the other instance, or see the recovery instructions if a previous save was interrupted."
		else:
			save_message.text = "Could not save settings. Check the user-data folder and try again. Previous snapshots were retained."
		if store.lock_release_failed:
			save_message.text += " The save lock could not be cleared; see the recovery instructions."
		save_message.add_theme_color_override("font_color", Color("ffcc7a"))
		return
	settings = updated
	settings_revision += 1
	_apply_scale()
	var logged: bool = logger.event("SETTINGS_SAVED")
	save_message.text = "Saved locally. Your startup page will apply next time." if logged else "Settings saved, but the local log could not be written. Check user-data permissions."
	if store.lock_release_failed:
		save_message.text += " The save lock could not be cleared; see the recovery instructions."
	save_message.add_theme_color_override("font_color", GREEN if logged and not store.lock_release_failed else Color("ffcc7a"))
