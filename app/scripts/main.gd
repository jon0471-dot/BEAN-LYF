extends Control

const Store = preload("res://scripts/settings_store.gd")
const SessionLogScript = preload("res://scripts/session_log.gd")
const Orbit = preload("res://scripts/orbit_art.gd")
const Forge = preload("res://scripts/forge/forge.gd")
const CreatureStudio = preload("res://scripts/forge/creature_studio.gd")
const ImaginationStudio = preload("res://scripts/creature/imagination_studio.gd")
const ImaginationDraftStore = preload("res://scripts/creature/imagination_draft_store.gd")
const CreatureSpec = preload("res://scripts/forge/creature_spec.gd")
const ForgeBlueprint = preload("res://scripts/forge/blueprint.gd")
const BlueprintStore = preload("res://scripts/forge/blueprint_store.gd")
const Config = preload("res://scripts/core/config.gd")
const AppState = preload("res://scripts/core/app_state.gd")
const AppServices = preload("res://scripts/core/app_services.gd")
const Repository = preload("res://scripts/data/repository.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const CreatureSystems = preload("res://scripts/life/creature_life_systems.gd")
const CreatureBrain = preload("res://scripts/life/creature_brain.gd")
const CreatureReview = preload("res://scripts/creature/creature_review.gd")
const CreatureTypedCatalog = preload("res://scripts/creature/creature_catalog.gd")
const ApprovalJournal = preload("res://scripts/creature/approval_journal.gd")
const ApprovalRecovery = preload("res://scripts/creature/approval_recovery.gd")
const TypedCreatureBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Creature3DRenderer = preload("res://scripts/render/creature_3d_renderer.gd")
const SimulationEngine = preload("res://scripts/life/simulation_engine.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const RiisheChat = preload("res://scripts/ai/riishe_chat.gd")
const CreatureBrainClient = preload("res://scripts/ai/creature_brain_client.gd")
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
var imagination_draft_store = ImaginationDraftStore.new()
var approval_journal = ApprovalJournal.new()
var approval_recovery_error := ""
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
var life_identity_attributes: TextEdit
var life_autonomy: OptionButton
var life_profile: Dictionary = {}
var life_revision := 0
var life_blueprint: Dictionary = {}
var life_blueprint_revision := 0
var life_renderer = null
var life_view_status: Label
var life_appearance_status: Label
var life_appearance_plan: OptionButton
var life_appearance_material: OptionButton
var life_appearance_pattern: OptionButton
var life_appearance_eye_style: OptionButton
var life_appearance_eye_count: SpinBox
var life_appearance_limb_count: SpinBox
var life_appearance_accessory: OptionButton
var life_appearance_color: ColorPickerButton
var life_sleeping := false
var creature_brain_client: Node
var brain_sync_status: Label
var life_engine = null
var life_world: Dictionary = {}
var life_dirty_ticks := 0
var life_run_button: Button
var life_step_button: Button
var life_environment_select: OptionButton
var life_speed_select: OptionButton
var life_goal_select: OptionButton
var life_simulation_status: Label
var life_need_status: Label
var life_behavior_status: Label
var life_goal_status: Label
var life_recent_memory: Label
var care_food_select: OptionButton
var care_status: Label
var life_development_status: Label
var creature_prompt_input: TextEdit
var creature_name_input: LineEdit
var creature_species_input: LineEdit
var creature_description_input: TextEdit
var creature_temperament_input: LineEdit
var creature_traits_input: LineEdit
var creature_color_input: LineEdit
var creature_eyes_input: LineEdit
var creature_draft_status: Label
var creature_draft: Dictionary = {}
var creature_draft_project: Dictionary = {}
var knowledge_source: LineEdit
var knowledge_text: TextEdit
var knowledge_consent: CheckBox
var knowledge_select: OptionButton
var skill_name_input: LineEdit
var skill_description_input: LineEdit
var skill_example_input: LineEdit
var skill_expected_input: LineEdit
var skill_id_select: OptionButton
var practice_success: CheckBox
var practice_feedback: LineEdit
var brain_query: LineEdit
var brain_output: Label
var life_audit_status: Label
var memory_status: Label
var memory_list: ItemList
var asset_list: ItemList
var asset_status: Label
var asset_dialog: FileDialog
var notify_label: Label

func _ready() -> void:
	creature_brain_client = CreatureBrainClient.new()
	add_child(creature_brain_client)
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
	_reconcile_approval_operations()
	if not approval_recovery_error.is_empty():
		start_warning += ("  " if not start_warning.is_empty() else "") + "Approval recovery requires attention: " + approval_recovery_error
	_build_interface()
	_apply_scale()
	_navigate(settings["start_page"])

func _process(delta: float) -> void:
	if life_engine == null or life_profile.is_empty():
		return
	if life_dirty_ticks >= 5:
		_life_persist(false)
	if not bool(life_profile.simulation.get("running", false)):
		return
	var advanced: Dictionary = life_engine.advance(delta)
	if not advanced.error.is_empty():
		life_simulation_status.text = "Simulation stopped: " + str(advanced.error)
		life_run_button.text = "Start simulation  ▶"
		life_step_button.disabled = false
		return
	var tick_count := int(advanced.ticks)
	if tick_count > 0:
		for _tick in range(tick_count):
			var care_problem: String = CreatureSystems.advance_tick(life_profile)
			if not care_problem.is_empty():
				life_simulation_status.text = "Care-state update stopped: " + care_problem
				break
		life_dirty_ticks += tick_count
		_refresh_life_development()
		_refresh_life_simulation()
		if life_renderer != null:
			life_renderer.update_life_state(life_profile)
			life_renderer.set_habitat(life_world, life_profile)
	if life_dirty_ticks >= 5:
		_life_persist(false)

func _exit_tree() -> void:
	if life_dirty_ticks > 0:
		_life_persist(false)
	if life_renderer != null:
		life_renderer.dispose()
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
	for entry in [["home", "01   Overview"], ["collection", "02   Collection"], ["forge", "03   Creature Forge"], ["studio", "04   Creature Studio"], ["environment", "05   Environment"], ["life", "06   Life Core"], ["memory", "07   Memory"], ["assets", "08   Assets"], ["settings", "09   Settings"], ["data", "10   Local data"], ["riishe", "11   RIISHE Chat"], ["imagination", "12   Imagination Studio"]]:
		var button := _button(entry[1])
		button.pressed.connect(_navigate.bind(entry[0]))
		rail_stack.add_child(button)
		nav[entry[0]] = button
	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rail_stack.add_child(spacer)
	rail_stack.add_child(_label("M3  /  PROCEDURAL STUDIO", 10, GREEN))
	rail_stack.add_child(_label("Local construction works offline.\nRIISHE uses a separately started local AI service.", 11, MUTED))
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
	var imagination_studio = ImaginationStudio.new()
	imagination_studio.configure(imagination_draft_store, repo, Callable(self, "_approve_studio_creature").bind(imagination_studio))
	pages["imagination"] = imagination_studio
	pages["environment"] = _environment_page()
	pages["life"] = _life_page()
	pages["memory"] = _memory_page()
	pages["assets"] = _assets_page()
	pages["settings"] = _settings_page()
	pages["data"] = _data_page()
	pages["riishe"] = RiisheChat.new()
	for key in ["home", "collection", "forge", "studio", "imagination", "environment", "life", "memory", "assets", "settings", "data", "riishe"]:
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
	for entry in [["01 / SPACE", "Your collection", "Open Creature Forge to create an editable local draft.", CYAN], ["02 / CONTROL", "Your settings", "Choose your starting page and a comfortable text size.", VIOLET], ["03 / CREATURE", "Life Core", "Each saved creature has persistent needs, memory, care and owner-reviewed learning.", GREEN]]:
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
	v.add_child(_label("Saved creatures are managed here. Select one to open its Forge blueprint; Life Core state and habitat placement are maintained alongside its stable identity.", 15, MUTED))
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
	var selected_items: PackedInt32Array = collection_list.get_selected_items()
	var index: int = selected_items[0] if not selected_items.is_empty() else -1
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
	var selected_items: PackedInt32Array = collection_list.get_selected_items()
	var index: int = selected_items[0] if not selected_items.is_empty() else -1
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
	var selected_items: PackedInt32Array = collection_list.get_selected_items()
	var index: int = selected_items[0] if not selected_items.is_empty() else -1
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
	v.add_child(_label("Habitats are versioned local data. Creature Studio can instantiate a reviewed creature at the habitat center; the deterministic Life Core persists its selected habitat and simulation state.", 15, MUTED))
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
	var creation_card := _card()
	page.add_child(creation_card)
	var creation_column := _stack(10)
	creation_card.add_child(creation_column)
	creation_column.add_child(_label("CREATURE STUDIO  /  REVIEW BEFORE INSTANTIATION", 11, CYAN))
	creation_column.add_child(_label("Imagine a creature. Then make it yours.", 22, WHITE))
	creation_column.add_child(_label("Prompt parsing is a local editable draft, not AI inference. Review and correct every field before the creature is saved to your collection and placed in a persistent habitat.", 12, MUTED))
	creature_prompt_input = TextEdit.new(); creature_prompt_input.placeholder_text = "Describe your creature, its appearance, personality and habitat..."; creature_prompt_input.custom_minimum_size.y = 64
	creation_column.add_child(creature_prompt_input)
	var draft_button := _button("Make local draft for review")
	draft_button.pressed.connect(_life_make_creature_draft)
	creation_column.add_child(draft_button)
	creature_name_input = LineEdit.new(); creature_name_input.placeholder_text = "Name"; creation_column.add_child(creature_name_input)
	creature_species_input = LineEdit.new(); creature_species_input.placeholder_text = "Species"; creation_column.add_child(creature_species_input)
	creature_description_input = TextEdit.new(); creature_description_input.placeholder_text = "Description"; creature_description_input.custom_minimum_size.y = 48; creation_column.add_child(creature_description_input)
	creature_temperament_input = LineEdit.new(); creature_temperament_input.placeholder_text = "Temperament"; creation_column.add_child(creature_temperament_input)
	creature_traits_input = LineEdit.new(); creature_traits_input.placeholder_text = "Traits, comma-separated"; creation_column.add_child(creature_traits_input)
	var review_row := HBoxContainer.new()
	creature_color_input = LineEdit.new(); creature_color_input.placeholder_text = "Primary #RRGGBB"; review_row.add_child(creature_color_input)
	creature_eyes_input = LineEdit.new(); creature_eyes_input.placeholder_text = "Eyes 0-16"; creature_eyes_input.custom_minimum_size.x = 100; review_row.add_child(creature_eyes_input)
	creation_column.add_child(review_row)
	var instantiate_button := _button("Save and instantiate in selected habitat  →", true)
	instantiate_button.pressed.connect(_life_instantiate_creature)
	creation_column.add_child(instantiate_button)
	creature_draft_status = _label("No creature draft yet.", 12, MUTED); creature_draft_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	creation_column.add_child(creature_draft_status)

	var card := _card()
	page.add_child(card)
	var v := _stack(12)
	card.add_child(v)
	v.add_child(_label("LIFE CORE  /  PROFILES", 11, VIOLET))
	v.add_child(_label("Identity and behaviour profiles.", 28, WHITE))
	v.add_child(_label("Edit computational needs, goals and autonomy for a saved creature. The simulation is deterministic and local; these values are not real emotions or consciousness.", 15, MUTED))
	life_select = _option()
	life_select.item_selected.connect(_life_selected)
	v.add_child(life_select)
	life_status = _label("Select a creature to load its life profile.", 12, MUTED)
	v.add_child(life_status)
	var living_card := _card()
	v.add_child(living_card)
	var living_stack := _stack(10)
	living_card.add_child(living_stack)
	living_stack.add_child(_label("LIVING CREATURE  /  CANONICAL 3D PROJECTION", 11, CYAN))
	living_stack.add_child(_label("Meet your creature in its habitat.", 20, WHITE))
	living_stack.add_child(_label("Drag to orbit · scroll to zoom", 11, MUTED))
	var living_row := HBoxContainer.new()
	living_row.add_theme_constant_override("separation", 14)
	living_stack.add_child(living_row)
	life_renderer = Creature3DRenderer.new()
	var living_view: SubViewportContainer = life_renderer.create_canvas()
	living_view.custom_minimum_size = Vector2(560, 420)
	living_view.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	living_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	living_row.add_child(living_view)
	var appearance_column := _stack(8)
	appearance_column.custom_minimum_size.x = 210
	living_row.add_child(appearance_column)
	appearance_column.add_child(_label("MAKE IT YOURS", 10, GREEN))
	life_appearance_plan = _option()
	for item in [["Abstract", "abstract"], ["Bipedal", "bipedal"], ["Quadrupedal", "quadrupedal"], ["Serpentine", "serpentine"], ["Avian", "avian"], ["Aquatic", "aquatic"], ["Floating", "floating"]]:
		life_appearance_plan.add_item(str(item[0]))
		life_appearance_plan.set_item_metadata(life_appearance_plan.item_count - 1, str(item[1]))
	appearance_column.add_child(life_appearance_plan)
	life_appearance_color = ColorPickerButton.new()
	life_appearance_color.custom_minimum_size.y = 38
	life_appearance_color.text = "Body colour"
	appearance_column.add_child(life_appearance_color)
	life_appearance_material = _option()
	for material in ["Smooth skin", "Fur-like", "Scaled", "Feathered", "Translucent"]:
		life_appearance_material.add_item(material)
	appearance_column.add_child(life_appearance_material)
	life_appearance_pattern = _option()
	for pattern in ["solid", "stripes", "dots", "speckles"]:
		life_appearance_pattern.add_item(pattern.capitalize())
	appearance_column.add_child(life_appearance_pattern)
	life_appearance_eye_style = _option()
	for eye_style in ["round", "oval", "slit", "expressive"]:
		life_appearance_eye_style.add_item("Eyes · " + eye_style)
	appearance_column.add_child(life_appearance_eye_style)
	life_appearance_eye_count = SpinBox.new()
	life_appearance_eye_count.min_value = 0
	life_appearance_eye_count.max_value = 16
	life_appearance_eye_count.step = 1
	life_appearance_eye_count.prefix = "Eyes "
	appearance_column.add_child(life_appearance_eye_count)
	life_appearance_limb_count = SpinBox.new()
	life_appearance_limb_count.min_value = 0
	life_appearance_limb_count.max_value = 12
	life_appearance_limb_count.step = 1
	life_appearance_limb_count.prefix = "Limbs "
	appearance_column.add_child(life_appearance_limb_count)
	life_appearance_accessory = _option()
	for accessory in ["None", "Leaf crown", "Necklace", "Ribbon", "Shell"]:
		life_appearance_accessory.add_item(accessory)
	appearance_column.add_child(life_appearance_accessory)
	var save_appearance := _button("Save appearance", true)
	save_appearance.pressed.connect(_life_save_appearance)
	appearance_column.add_child(save_appearance)
	var interact_row := HBoxContainer.new()
	var interact_button := _button("Greet / play")
	interact_button.pressed.connect(_life_interact)
	interact_row.add_child(interact_button)
	var sleep_button := _button("Sleep / wake")
	sleep_button.pressed.connect(_life_toggle_sleep)
	interact_row.add_child(sleep_button)
	appearance_column.add_child(interact_row)
	life_view_status = _label("Select a saved creature to build its persistent 3D form.", 11, MUTED)
	appearance_column.add_child(life_view_status)
	life_appearance_status = _label("Appearance edits are staged until saved.", 11, MUTED)
	appearance_column.add_child(life_appearance_status)
	v.add_child(_label("Identity name and description remain editable in Creature Forge. Add optional local attributes below (key = value).", 12, MUTED))
	life_identity_attributes = TextEdit.new()
	life_identity_attributes.placeholder_text = "habitat = woodland\npreferred_color = teal"
	life_identity_attributes.custom_minimum_size.y = 64
	v.add_child(life_identity_attributes)
	var apply_identity := _button("Apply identity attributes")
	apply_identity.pressed.connect(_life_apply_identity_attributes)
	v.add_child(apply_identity)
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

	var care_card := _card()
	page.add_child(care_card)
	var care_column := _stack(10)
	care_card.add_child(care_column)
	care_column.add_child(_label("CREATURE CARE  /  MEMORY & GROWTH", 11, GREEN))
	care_column.add_child(_label("Care for this creature", 20, WHITE))
	care_column.add_child(_label("Feeding, knowledge, lessons and actions update this creature's private local life profile. Knowledge is stored only after you explicitly confirm consent. Progress is behavioral state, not model-weight training.", 12, MUTED))
	var feed_row := HBoxContainer.new()
	care_food_select = _option()
	for food in ["berry", "leaf", "nectar", "seed", "mineral"]: care_food_select.add_item(food.capitalize())
	care_food_select.select(0)
	feed_row.add_child(care_food_select)
	var feed_button := _button("Feed")
	feed_button.pressed.connect(_life_feed)
	feed_row.add_child(feed_button)
	var water_button := _button("Offer water")
	water_button.pressed.connect(_life_water)
	feed_row.add_child(water_button)
	care_column.add_child(feed_row)
	life_development_status = _label("Health · thirst · mood · trust · bond · growth will appear after selecting a creature.", 12, WHITE)
	care_column.add_child(life_development_status)
	knowledge_source = LineEdit.new()
	knowledge_source.placeholder_text = "Source / provenance (e.g. Owner note, 2026-11-29)"
	care_column.add_child(knowledge_source)
	knowledge_text = TextEdit.new()
	knowledge_text.placeholder_text = "Knowledge to introduce to this creature (owner-controlled, private)"
	knowledge_text.custom_minimum_size.y = 72
	care_column.add_child(knowledge_text)
	knowledge_consent = CheckBox.new()
	knowledge_consent.text = "I approve storing this text as private knowledge for the selected creature"
	care_column.add_child(knowledge_consent)
	var knowledge_button := _button("Introduce approved knowledge")
	knowledge_button.pressed.connect(_life_introduce_knowledge)
	care_column.add_child(knowledge_button)
	var knowledge_row := HBoxContainer.new()
	knowledge_select = _option(); knowledge_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	knowledge_row.add_child(knowledge_select)
	var forget_button := _button("Forget selected item")
	forget_button.pressed.connect(_life_forget_knowledge)
	knowledge_row.add_child(forget_button)
	care_column.add_child(knowledge_row)
	var skill_title := _label("Teach by example · owner-reviewed behavioral learning", 14, WHITE)
	care_column.add_child(skill_title)
	skill_name_input = LineEdit.new(); skill_name_input.placeholder_text = "Skill name (e.g. greet owner)"
	care_column.add_child(skill_name_input)
	skill_description_input = LineEdit.new(); skill_description_input.placeholder_text = "Skill description (optional)"
	care_column.add_child(skill_description_input)
	skill_example_input = LineEdit.new(); skill_example_input.placeholder_text = "Demonstration: situation / input"
	care_column.add_child(skill_example_input)
	skill_expected_input = LineEdit.new(); skill_expected_input.placeholder_text = "Expected behavior / response"
	care_column.add_child(skill_expected_input)
	var teach_row := HBoxContainer.new()
	skill_id_select = _option(); skill_id_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	teach_row.add_child(skill_id_select)
	var teach_button := _button("Save lesson")
	teach_button.pressed.connect(_life_teach_skill)
	teach_row.add_child(teach_button)
	var practice_button := _button("Record practice")
	practice_button.pressed.connect(_life_record_practice)
	teach_row.add_child(practice_button)
	care_column.add_child(teach_row)
	practice_success = CheckBox.new(); practice_success.text = "Owner confirms successful practice"
	care_column.add_child(practice_success)
	practice_feedback = LineEdit.new(); practice_feedback.placeholder_text = "Owner feedback / correction (optional)"
	care_column.add_child(practice_feedback)
	brain_query = LineEdit.new(); brain_query.placeholder_text = "Optional question/topic to recall from this creature's memories"
	care_column.add_child(brain_query)
	var cycle_button := _button("Run one in-app care cycle", true)
	cycle_button.pressed.connect(_life_run_brain)
	care_column.add_child(cycle_button)
	brain_output = _label("No cycle run yet. This uses a deterministic policy, not language-model generation.", 12, MUTED)
	brain_output.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	care_column.add_child(brain_output)
	brain_sync_status = _label("Python creature brain: offline until the authenticated local service connection is configured.", 12, MUTED)
	brain_sync_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	care_column.add_child(brain_sync_status)
	var brain_sync_button := _button("Retry authenticated brain sync")
	brain_sync_button.pressed.connect(_retry_creature_brain_sync)
	care_column.add_child(brain_sync_button)
	life_audit_status = _label("Owner-visible in-app action audit will appear here.", 12, MUTED)
	life_audit_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	care_column.add_child(life_audit_status)
	care_status = _label("Select a creature to begin.", 12, MUTED)
	care_column.add_child(care_status)
	var save_care := _button("Save care, learning and memory changes", true)
	save_care.pressed.connect(_life_save)
	care_column.add_child(save_care)

	var simulation_card := _card()
	page.add_child(simulation_card)
	var simulation_column := _stack(10)
	simulation_card.add_child(simulation_column)
	simulation_column.add_child(_label("LIFE CORE  /  FIXED-STEP SIMULATION", 11, CYAN))
	simulation_column.add_child(_label("Deterministic local habitat simulation", 20, WHITE))
	simulation_column.add_child(_label("State advances on fixed one-second simulation ticks, independent of rendered frames. Paused by default for a new creature; a saved running simulation resumes when its profile is opened.", 12, MUTED))
	var environment_row := HBoxContainer.new()
	environment_row.add_child(_label("Habitat", 12, WHITE))
	life_environment_select = _option()
	life_environment_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	life_environment_select.item_selected.connect(_life_environment_changed)
	environment_row.add_child(life_environment_select)
	simulation_column.add_child(environment_row)
	var speed_row := HBoxContainer.new()
	speed_row.add_child(_label("Speed", 12, WHITE))
	life_speed_select = _option()
	for speed in SimulationEngine.SPEEDS:
		life_speed_select.add_item("%s×" % str(speed))
		life_speed_select.set_item_metadata(life_speed_select.item_count - 1, speed)
	life_speed_select.item_selected.connect(_life_speed_changed)
	speed_row.add_child(life_speed_select)
	life_run_button = _button("Start simulation  ▶", true)
	life_run_button.pressed.connect(_toggle_life_simulation)
	speed_row.add_child(life_run_button)
	life_step_button = _button("Step one tick")
	life_step_button.pressed.connect(_life_step_once)
	speed_row.add_child(life_step_button)
	simulation_column.add_child(speed_row)
	life_simulation_status = _label("Select a creature to inspect its simulation state.", 12, MUTED)
	simulation_column.add_child(life_simulation_status)
	life_need_status = _label("Needs: —", 12, WHITE)
	simulation_column.add_child(life_need_status)
	life_behavior_status = _label("Current behaviour: —", 12, WHITE)
	simulation_column.add_child(life_behavior_status)
	life_goal_status = _label("Current goal: —", 12, WHITE)
	simulation_column.add_child(life_goal_status)
	var cancel_row := HBoxContainer.new()
	life_goal_select = _option()
	life_goal_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cancel_row.add_child(life_goal_select)
	var cancel_goal := _button("Cancel selected goal")
	cancel_goal.pressed.connect(_life_cancel_goal)
	cancel_row.add_child(cancel_goal)
	simulation_column.add_child(cancel_row)
	life_recent_memory = _label("Recent experiences will appear here.", 12, MUTED)
	simulation_column.add_child(life_recent_memory)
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
	if not life_profile.is_empty() and life_dirty_ticks > 0:
		_life_persist(true)
		if life_dirty_ticks > 0:
			life_status.text = "Creature switch stopped because pending Life Core state could not be saved."
			return
	if life_renderer != null:
		life_renderer.clear_creature()
	life_blueprint.clear()
	var creature_id: String = life_select.get_item_metadata(index)
	var loaded: Dictionary = repo.get_life_profile(creature_id)
	if not loaded.error.is_empty():
		life_status.text = loaded.error
		return
	life_profile = loaded.profile
	life_revision = loaded.revision
	life_dirty_ticks = 0
	life_sleeping = bool(life_profile.identity.get("attributes", {}).get("owner_sleep_requested", false))
	var typed_saved: Dictionary = CreatureTypedCatalog.load_creature(creature_id)
	if typed_saved.error.is_empty():
		life_blueprint = typed_saved.blueprint.duplicate(true)
		life_blueprint_revision = int(typed_saved.revision)
	else:
		var forge_saved: Dictionary = repo.load_creature(creature_id)
		life_blueprint = TypedCreatureBlueprint.from_legacy_blueprint(forge_saved.blueprint) if forge_saved.get("error", "").is_empty() else {}
		life_blueprint_revision = 0
	_refresh_living_creature()
	for key in life_instincts:
		life_instincts[key].set_value_no_signal(float(life_profile.instincts[key]))
	var lines: Array[String] = []
	for goal in life_profile.goals:
		if str(goal.get("status", "active")) in ["active", "paused"]:
			lines.append("%s | %s" % [goal.text, goal.priority])
	life_goals_text.text = "\n".join(lines)
	life_autonomy.select(["none", "supervised", "autonomous"].find(life_profile.memory.autonomy))
	var identity_lines: Array[String] = []
	var identity_keys: Array = life_profile.identity.attributes.keys()
	identity_keys.sort()
	for attribute_key in identity_keys:
		identity_lines.append("%s = %s" % [str(attribute_key), str(life_profile.identity.attributes[attribute_key])])
	life_identity_attributes.text = "\n".join(identity_lines)
	life_engine = SimulationEngine.new()
	_refresh_life_skill_options()
	_refresh_life_knowledge_options()
	_refresh_life_development()
	_refresh_life_audit()
	_refresh_life_environments()
	life_status.text = "Loaded life profile (revision %d)." % life_revision
	_refresh_life_simulation()
	var queued_snapshot: Dictionary = creature_brain_client.queue_snapshot(life_profile, life_revision)
	if queued_snapshot.get("status") == "queued":
		call_deferred("_flush_creature_outbox", str(life_profile.creature_id))
	elif brain_sync_status != null:
		brain_sync_status.text = "Python creature brain · " + str(queued_snapshot.get("error", "offline"))

func _refresh_living_creature() -> void:
	if life_blueprint.is_empty():
		if life_view_status != null:
			life_view_status.text = "No valid canonical appearance is available. The saved 2D creature remains untouched."
		return
	var plan_index := 0
	for index in range(life_appearance_plan.item_count):
		if str(life_appearance_plan.get_item_metadata(index)) == str(life_blueprint.body.plan):
			plan_index = index
	life_appearance_plan.select(plan_index)
	life_appearance_color.color = Color.from_string(str(life_blueprint.body.primary_color), Color("39e6d0"))
	life_appearance_material.select(["skin", "fur", "scales", "feathers", "translucent"].find(str(life_blueprint.body.material).to_lower()))
	if life_appearance_material.selected < 0:
		life_appearance_material.select(0)
	life_appearance_pattern.select(["solid", "stripes", "dots", "speckles"].find(str(life_blueprint.body.pattern)))
	life_appearance_eye_style.select(["round", "oval", "slit", "expressive"].find(str(life_blueprint.body.eye_style)))
	life_appearance_eye_count.value = int(life_blueprint.body.eyes)
	life_appearance_limb_count.value = int(life_blueprint.body.anatomy.get("limbs", 0))
	var accessory_names := ["leaf_crown", "necklace", "ribbon", "shell"]
	life_appearance_accessory.select(0)
	if not life_blueprint.body.accessories.is_empty():
		life_appearance_accessory.select(accessory_names.find(str(life_blueprint.body.accessories[0])) + 1)
	var rendered: Dictionary = life_renderer.render_creature(life_blueprint, life_profile)
	if rendered.get("error", "").is_empty():
		life_view_status.text = "%s · %s · %d procedural parts · appearance v%d" % [str(life_blueprint.name), str(life_blueprint.body.plan).capitalize(), int(rendered.mesh_count), int(life_blueprint.appearance_version)]
		life_appearance_status.text = "Canonical appearance is saved with the creature identity. 2D Forge projection and 3D scene share this blueprint."
	else:
		life_view_status.text = "Appearance could not be projected safely: " + str(rendered.get("error", "unknown renderer error"))


func _life_save_appearance() -> void:
	if life_profile.is_empty() or life_blueprint.is_empty():
		life_appearance_status.text = "Select a creature with a valid appearance first."
		return
	var candidate: Dictionary = life_blueprint.duplicate(true)
	candidate.body.plan = str(life_appearance_plan.get_item_metadata(life_appearance_plan.selected))
	candidate.body.primary_color = "#" + life_appearance_color.color.to_html(false).trim_prefix("#")
	candidate.body.material = ["skin", "fur", "scales", "feathers", "translucent"][life_appearance_material.selected]
	candidate.body.pattern = ["solid", "stripes", "dots", "speckles"][life_appearance_pattern.selected]
	candidate.body.eye_style = ["round", "oval", "slit", "expressive"][life_appearance_eye_style.selected]
	candidate.body.eyes = int(life_appearance_eye_count.value)
	candidate.body.anatomy.limbs = int(life_appearance_limb_count.value)
	var accessory_value := int(life_appearance_accessory.selected)
	candidate.body.accessories = [] if accessory_value <= 0 else [["leaf_crown", "necklace", "ribbon", "shell"][accessory_value - 1]]
	candidate.appearance_version = int(candidate.appearance_version) + 1
	var problem: String = TypedCreatureBlueprint.validate(candidate)
	if not problem.is_empty():
		life_appearance_status.text = "Review change not saved: " + problem
		return
	_life_persist(true)
	if life_dirty_ticks > 0:
		life_appearance_status.text = "Appearance save stopped because the current Life Core snapshot did not persist."
		return
	var forge_saved: Dictionary = repo.load_creature(str(candidate.id))
	if not forge_saved.get("error", "").is_empty():
		life_appearance_status.text = "Could not load the matching 2D Forge blueprint: " + str(forge_saved.error)
		return
	var projection: Dictionary = CreatureReview.to_forge_blueprint(candidate, {"legacy_blueprint": forge_saved.blueprint})
	if not projection.get("error", "").is_empty():
		life_appearance_status.text = "Appearance correction rejected: " + str(projection.error)
		return
	var saved_2d: Dictionary = repo.save_creature(projection.blueprint, int(forge_saved.revision))
	if not saved_2d.get("error", "").is_empty():
		life_appearance_status.text = "2D projection was not updated; canonical appearance was not written: " + str(saved_2d.error)
		return
	var saved_typed: Dictionary = CreatureTypedCatalog.save_creature(candidate, life_profile, life_blueprint_revision)
	if not saved_typed.get("error", "").is_empty():
		var rollback: Dictionary = repo.save_creature(forge_saved.blueprint, int(saved_2d.revision))
		life_appearance_status.text = "Appearance archive rejected: %s. 2D projection rollback %s." % [str(saved_typed.error), "succeeded" if rollback.get("error", "").is_empty() else "needs repair: " + str(rollback.get("error", ""))]
		return
	life_blueprint = candidate
	life_blueprint_revision = int(saved_typed.revision)
	var result: Dictionary = life_renderer.render_creature(life_blueprint, life_profile)
	life_appearance_status.text = "Appearance v%d saved. 2D Forge and 3D projection updated; %d parts rebuilt." % [int(candidate.appearance_version), int(result.get("mesh_count", 0))]
	_refresh_collection()


func _life_interact() -> void:
	if life_profile.is_empty():
		return
	if life_sleeping:
		life_appearance_status.text = "Wake your creature before greeting or playing."
		return
	var proposal: Dictionary = CreatureSystems.propose_task(life_profile, "Greet and play with " + str(life_profile.identity.name), "Owner interaction", "interact")
	if not proposal.get("error", "").is_empty():
		life_appearance_status.text = str(proposal.error)
		return
	var result: Dictionary = CreatureSystems.execute_task(life_profile, str(proposal.task.id))
	if not result.get("error", "").is_empty():
		life_appearance_status.text = str(result.error)
		return
	life_dirty_ticks += 1
	life_profile.development.last_interaction_unix = int(Time.get_unix_time_from_system())
	life_renderer.update_life_state(life_profile)
	life_renderer.play_action("interact")
	_life_persist(true)
	_refresh_life_development()
	_refresh_life_simulation()
	life_appearance_status.text = "Owner interaction recorded in Life Core; the creature responded."


func _life_toggle_sleep() -> void:
	if life_profile.is_empty():
		return
	if life_sleeping:
		life_sleeping = false
		life_profile.identity.attributes["owner_sleep_requested"] = false
		life_dirty_ticks += 1
		life_renderer.update_life_state(life_profile)
		life_renderer.wake()
		_life_persist(true)
		life_appearance_status.text = "Wake response saved; Life Core needs remain authoritative."
		return
	var proposal: Dictionary = CreatureSystems.propose_task(life_profile, "Rest for " + str(life_profile.identity.name), "Owner-requested rest", "rest")
	if not proposal.get("error", "").is_empty():
		life_appearance_status.text = str(proposal.error)
		return
	var result: Dictionary = CreatureSystems.execute_task(life_profile, str(proposal.task.id))
	if not result.get("error", "").is_empty():
		life_appearance_status.text = str(result.error)
		return
	life_sleeping = true
	life_profile.identity.attributes["owner_sleep_requested"] = true
	life_dirty_ticks += 1
	life_renderer.request_sleep()
	_life_persist(true)
	_refresh_life_development()
	_refresh_life_simulation()
	life_appearance_status.text = "Life Core recorded a rest action; sleep animation is a visual projection."


func _refresh_life_environments() -> void:
	if life_environment_select == null:
		return
	life_environment_select.clear()
	life_environment_select.add_item("Default habitat")
	life_environment_select.set_item_metadata(0, "")
	var selected := 0
	for entry in repo.list_environments():
		if entry.has("error"):
			continue
		life_environment_select.add_item(str(entry.name))
		var option_index := life_environment_select.item_count - 1
		life_environment_select.set_item_metadata(option_index, str(entry.id))
		if str(entry.id) == str(life_profile.simulation.get("environment_id", "")):
			selected = option_index
	life_environment_select.select(selected)
	_life_load_environment(str(life_environment_select.get_item_metadata(selected)))

func _life_environment_changed(index: int) -> void:
	if index < 0 or life_profile.is_empty():
		return
	_life_load_environment(str(life_environment_select.get_item_metadata(index)))
	if life_engine != null and life_engine.error_message.is_empty():
		life_dirty_ticks += 1
		_life_persist(true)
	_refresh_life_simulation()

func _life_load_environment(environment_id: String) -> void:
	if environment_id.is_empty():
		life_world = EnvironmentData.fresh("Default habitat")
		life_world.id = "00000000-0000-4000-8000-000000000001"
	else:
		var loaded: Dictionary = repo.environments.load_latest(environment_id)
		if not loaded.error.is_empty():
			life_simulation_status.text = "Could not load habitat: " + str(loaded.error)
			return
		life_world = loaded.environment
	if life_engine == null:
		life_engine = SimulationEngine.new()
	var problem: String = life_engine.bind(life_profile, life_world)
	if not problem.is_empty():
		life_simulation_status.text = "Simulation unavailable: " + problem
		return
	if life_speed_select != null:
		for option_index in range(life_speed_select.item_count):
			if is_equal_approx(float(life_speed_select.get_item_metadata(option_index)), float(life_profile.simulation.speed)):
				life_speed_select.select(option_index)
				break
	if life_renderer != null:
		life_renderer.set_habitat(life_world, life_profile)

func _life_speed_changed(index: int) -> void:
	if life_engine == null or index < 0:
		return
	var speed := float(life_speed_select.get_item_metadata(index))
	var problem: String = life_engine.set_speed(speed)
	if not problem.is_empty():
		life_simulation_status.text = problem
	else:
		life_dirty_ticks += 1
		_life_persist(true)
		_refresh_life_simulation()

func _toggle_life_simulation() -> void:
	if life_profile.is_empty() or life_engine == null:
		life_status.text = "Select a saved creature before starting simulation."
		return
	if bool(life_profile.simulation.running):
		life_engine.pause()
		life_run_button.text = "Resume simulation  ▶"
		life_step_button.disabled = false
		life_simulation_status.text = "Paused at tick %d." % int(life_profile.simulation.tick)
	else:
		var problem: String = life_engine.start()
		if not problem.is_empty():
			life_simulation_status.text = "Simulation unavailable: " + problem
			return
		life_run_button.text = "Pause simulation Ⅱ"
		life_step_button.disabled = true
		life_simulation_status.text = "Running at tick %d." % int(life_profile.simulation.tick)
	_life_persist(true)
	_refresh_life_simulation()

func _life_step_once() -> void:
	if life_engine == null or life_profile.is_empty() or bool(life_profile.simulation.running):
		return
	var stepped: Dictionary = life_engine.step_once()
	if not stepped.error.is_empty():
		life_simulation_status.text = "Step failed: " + str(stepped.error)
		return
	var care_problem: String = CreatureSystems.advance_tick(life_profile)
	if not care_problem.is_empty():
		life_simulation_status.text = "Care-state step failed: " + care_problem
		return
	life_dirty_ticks += 1
	_refresh_life_development()
	_refresh_life_simulation()
	_life_persist(true)

func _life_cancel_goal() -> void:
	if life_engine == null or life_goal_select.selected < 0:
		return
	var goal_id := str(life_goal_select.get_item_metadata(life_goal_select.selected))
	var problem: String = life_engine.cancel_goal(goal_id)
	if not problem.is_empty():
		life_simulation_status.text = problem
		return
	life_dirty_ticks += 1
	_life_persist(true)
	_refresh_life_simulation()

func _queue_cognitive_event(kind: String, payload: Dictionary) -> Dictionary:
	var snapshot: Dictionary = await _sync_current_snapshot()
	if snapshot.get("status") == "error":
		return snapshot
	var queued: Dictionary = creature_brain_client.record_event(str(life_profile.creature_id), kind, payload)
	if queued.get("status") != "queued":
		return queued
	var flushed: Dictionary = await creature_brain_client.flush(str(life_profile.creature_id))
	if brain_sync_status != null:
		brain_sync_status.text = "Python creature brain · " + str(flushed.get("message", flushed.get("error", flushed.get("status", "queued"))))
	return flushed

func _sync_current_snapshot() -> Dictionary:
	if life_profile.is_empty() or creature_brain_client == null:
		return {"status": "offline", "error": "Select a creature first."}
	if life_dirty_ticks > 0:
		_life_persist(true)
	if life_dirty_ticks > 0:
		return {"status": "error", "error": "Life Core save failed; Python synchronization was not attempted."}
	var result: Dictionary = await creature_brain_client.synchronize_snapshot(life_profile, life_revision)
	if brain_sync_status != null:
		brain_sync_status.text = "Python creature brain · " + str(result.get("message", result.get("error", result.get("status", "unknown"))))
	return result

func _retry_creature_brain_sync() -> void:
	await _sync_current_snapshot()

func _flush_creature_outbox(creature_id: String) -> void:
	var result: Dictionary = await creature_brain_client.flush(creature_id)
	if brain_sync_status != null and not life_profile.is_empty() and str(life_profile.creature_id) == creature_id:
		brain_sync_status.text = "Python creature brain · " + str(result.get("message", result.get("error", result.get("status", "queued"))))

func _life_persist(force: bool) -> void:
	if life_profile.is_empty() or (not force and life_dirty_ticks <= 0):
		return
	var result: Dictionary = repo.save_life_profile(life_profile, life_revision)
	if result.error.is_empty():
		life_revision = int(result.revision)
		var archive_ok := true
		life_status.text = "Life and simulation state saved (revision %d)." % life_revision
		if not life_blueprint.is_empty():
			var typed_saved: Dictionary = CreatureTypedCatalog.save_creature(life_blueprint, life_profile, life_blueprint_revision)
			if typed_saved.get("error", "").is_empty():
				life_blueprint_revision = int(typed_saved.revision)
			else:
				archive_ok = false
				life_status.text += " · appearance archive needs retry: " + str(typed_saved.error)
		life_dirty_ticks = 0 if archive_ok else maxi(1, life_dirty_ticks)
	else:
		life_status.text = "Save failed; previous snapshot retained: " + str(result.error)
		life_simulation_status.text = "Checkpoint pending: " + str(result.error)

func _reconcile_approval_operations() -> void:
	var recovery = ApprovalRecovery.new(self, approval_journal)
	for entry in approval_journal.list_pending():
		if not entry.get("error", "").is_empty():
			approval_recovery_error += str(entry.get("key", "unknown")) + ": " + str(entry.error) + "; "
			continue
		var result: Dictionary = recovery.resume(entry)
		if not result.get("error", "").is_empty():
			approval_recovery_error += str(result.error) + "; "


func _approval_ack_trace(stage: String, entry: Dictionary, extra: Dictionary = {}) -> void:
	if OS.get_environment("M523_ACK_TRACE") == "1":
		print("M523 APPROVAL ACK TRACE: " + JSON.stringify({"stage": stage,
			"operation_id": str(entry.get("operation_id", "")),
			"event_id": str(entry.get("outbox_event_id", "")), "state": str(entry.get("state", "")),
			"delivery": str(entry.get("delivery_state", "")), "extra": extra}))

func _record_approval_remote_ack(event: Dictionary, draft_id: String, draft_revision: int, stable_event_id: String) -> bool:
	if str(event.get("event_id", "")) != stable_event_id:
		return true # unrelated earlier events retain their own outbox receipts
	var entry: Dictionary = approval_journal.load_intent(draft_id, draft_revision)
	_approval_ack_trace("callback_enter", entry, {"sequence": event.get("sequence", null),
		"matching_event": str(event.get("event_id", "")) == stable_event_id})
	if not entry.get("error", "").is_empty():
		return false
	var received: Dictionary = approval_journal.mark_delivery(entry, "REMOTE_ACK_RECEIVED")
	_approval_ack_trace("remote_ack_write", received, {"ok": str(received.get("error", "")).is_empty()})
	if not received.get("error", "").is_empty():
		return false
	var pending: Dictionary = approval_journal.mark_delivery(received, "ACK_PERSIST_PENDING")
	_approval_ack_trace("ack_pending_write", pending, {"ok": str(pending.get("error", "")).is_empty()})
	return pending.get("error", "").is_empty()


func _flush_approval_outbox(draft_id: String, draft_revision: int) -> void:
	var entry: Dictionary = approval_journal.load_intent(draft_id, draft_revision)
	if not entry.get("error", "").is_empty() or str(entry.get("state", "")) == "COMPLETED":
		return
	if not approval_journal.claim(draft_id, draft_revision).is_empty():
		return # another owner is still responsible for acknowledgement
	entry = approval_journal.mark_delivery(entry, "DELIVERY_IN_FLIGHT")
	_approval_ack_trace("inflight_write", entry, {"ok": str(entry.get("error", "")).is_empty()})
	if not entry.get("error", "").is_empty():
		return
	var result: Dictionary = await creature_brain_client.flush(str(entry.creature_id), Callable(self, "_record_approval_remote_ack").bind(draft_id, draft_revision, str(entry.outbox_event_id)))
	_approval_ack_trace("flush_return", entry, {"status": str(result.get("status", "")),
		"message_sha256": str(result.get("message", "")).sha256_text()})
	entry = approval_journal.load_intent(draft_id, draft_revision)
	if not entry.get("error", "").is_empty():
		return
	if result.get("status") != "success":
		var attempted: Dictionary = approval_journal.mark_delivery(entry, "DELIVERY_PENDING" if result.get("status") == "offline" else "DELIVERY_ATTEMPTED")
		_approval_ack_trace("retry_write", attempted, {"ok": str(attempted.get("error", "")).is_empty()})
		return # durable outbox and intent remain available for a later retry
	entry = approval_journal.mark_delivery(entry, "ACKNOWLEDGED")
	_approval_ack_trace("acknowledged_write", entry, {"ok": str(entry.get("error", "")).is_empty()})
	if not entry.get("error", "").is_empty():
		return
	if entry.get("error", "").is_empty() and entry.steps.has("studio_draft_link"):
		if int(entry.plan.get("typed_revision", 0)) > 0:
			var release_error: String = approval_journal.release_creature_claim(str(entry.creature_id))
			if not release_error.is_empty():
				approval_recovery_error += "Creature claim release requires review: " + release_error + "; "
				return
		approval_journal.mark(entry, "outbox_acknowledged", "COMPLETED")


func _approve_studio_creature(raw_blueprint: Dictionary, requested_habitat_id: String, existing_id: String, expected_typed_revision: int, studio: Control) -> Dictionary:
	var draft_id: String = str(studio.draft_id)
	var draft_revision: int = int(studio.draft_revision)
	var current: Dictionary = imagination_draft_store.load_latest(draft_id)
	var entry: Dictionary = approval_journal.load_intent(draft_id, draft_revision)
	if entry.get("error", "") != "Approval intent not found.":
		if not entry.get("error", "").is_empty():
			return {"error": "Approval intent requires manual repair: " + str(entry.error)}
		if not current.get("error", "").is_empty() or int(current.revision) not in [draft_revision, draft_revision + 1]:
			return {"error": "Draft revision changed; refusing stale approval retry."}
		if str(entry.get("state", "")) == "COMPLETED":
			return {"error": "", "creature_id": str(entry.creature_id), "operation_id": str(entry.operation_id), "blueprint_revision": int(entry.plan.typed_revision) + 1, "pending_sync": false}
		return ApprovalRecovery.new(self, approval_journal).resume(entry)
	if not current.get("error", "").is_empty() or int(current.revision) != draft_revision or str(current.snapshot.get("approved_creature_id", "")) not in ["", existing_id]:
		return {"error": "Draft revision changed or is already approved; reload before approval."}
	if not existing_id.is_empty() and (int(current.snapshot.get("base_creature_revision", -1)) != expected_typed_revision or expected_typed_revision < 1):
		return {"error": "Draft base creature revision is missing or differs from the selected revision; resolve explicitly with a new draft."}
	if not existing_id.is_empty():
		var current_typed: Dictionary = CreatureTypedCatalog.load_creature(existing_id)
		if current_typed.get("error", "").is_empty() and int(current_typed.revision) != expected_typed_revision:
			var conflict: Dictionary = approval_journal.record_revision_conflict(draft_id, draft_revision, existing_id, raw_blueprint, expected_typed_revision, int(current_typed.revision))
			return {"error": "REPAIR_REQUIRED: Creature revision advanced; preserve the draft and explicitly create a new draft from the latest creature. " + str(conflict.get("error", ""))}
	return _approve_imagination_creature(raw_blueprint, requested_habitat_id, existing_id, expected_typed_revision,
		{"draft_id": draft_id, "draft_revision": draft_revision, "draft_prompt": str(studio.draft_prompt)})


func _approve_imagination_creature(raw_blueprint: Dictionary, requested_habitat_id: String, existing_id: String, expected_typed_revision: int, draft_context: Dictionary = {}) -> Dictionary:
	var candidate := raw_blueprint.duplicate(true)
	var editing_existing := not existing_id.is_empty()
	var old_forge: Dictionary = {}
	var old_typed: Dictionary = {}
	var old_life: Dictionary = {}
	var typed_revision := 0
	var forge_revision := 0
	var life_revision_before := 0
	var profile: Dictionary = {}
	if editing_existing:
		candidate.id = existing_id
		old_forge = repo.load_creature(existing_id)
		if not str(old_forge.get("error", "")).is_empty():
			return {"error": "Existing Forge identity could not be loaded: " + str(old_forge.error)}
		forge_revision = int(old_forge.revision)
		old_typed = CreatureTypedCatalog.load_creature(existing_id)
		if old_typed.get("error", "").is_empty():
			typed_revision = int(old_typed.revision)
			if typed_revision != expected_typed_revision:
				return {"error": "Canonical creature revision changed; reload it before approval."}
		else:
			old_typed = {"error": "No canonical archive", "blueprint": TypedCreatureBlueprint.from_legacy_blueprint(old_forge.blueprint), "revision": 0}
			if expected_typed_revision != 0:
				return {"error": "Canonical appearance archive is unreadable; refusing to overwrite it."}
		var loaded_life: Dictionary = repo.get_life_profile(existing_id)
		if not str(loaded_life.get("error", "")).is_empty():
			return {"error": "Existing Life Core profile could not be loaded: " + str(loaded_life.error)}
		old_life = loaded_life.duplicate(true)
		life_revision_before = int(loaded_life.revision)
		profile = loaded_life.profile.duplicate(true)
	else:
		candidate.id = ForgeBlueprint.uuid()
		if not repo.load_creature(str(candidate.id)).get("error", "").is_empty():
			candidate.id = ForgeBlueprint.uuid()
		var created_profile: Dictionary = CreatureTypedCatalog.create_life_profile(candidate)
		if not str(created_profile.get("error", "")).is_empty():
			return {"error": "Life Core initialization failed: " + str(created_profile.error)}
		profile = created_profile.life_profile
	candidate.creation.method = str(candidate.creation.get("method", "manual_structured"))
	candidate.creation.model_used = bool(candidate.creation.get("model_used", false))
	candidate.creation.owner_approved = true
	candidate.creation.approved_at_unix = int(Time.get_unix_time_from_system())
	if not editing_existing:
		candidate.creation.created_at_unix = candidate.creation.approved_at_unix
	candidate.creation.approval_source = "owner_imagination_studio"
	var typed_problem: String = TypedCreatureBlueprint.validate(candidate)
	if not typed_problem.is_empty():
		return {"error": "Blueprint validation failed: " + typed_problem}
	var morphology: Dictionary = preload("res://scripts/creature/creature_morphology.gd").build(candidate)
	if not str(morphology.get("error", "")).is_empty():
		return {"error": "Anatomy is not representable: " + str(morphology.error)}
	var base_project: Dictionary
	if editing_existing:
		base_project = {"legacy_blueprint": old_forge.blueprint}
	else:
		var prompt := str(candidate.description).strip_edges()
		if prompt.is_empty():
			prompt = "A small original life form named " + str(candidate.name)
		var parsed_project: Dictionary = CreatureSpec.parse_prompt(prompt)
		if not str(parsed_project.get("error", "")).is_empty():
			return {"error": "2D Forge compatibility projection could not parse the preserved description: " + str(parsed_project.error)}
		base_project = parsed_project.project
	var projection: Dictionary = CreatureReview.to_forge_blueprint(candidate, base_project)
	if not str(projection.get("error", "")).is_empty():
		return {"error": "Forge projection rejected the reviewed blueprint: " + str(projection.error)}
	var profile_attributes: Dictionary = profile.identity.get("attributes", {}).duplicate(true)
	profile.identity.name = str(candidate.name)
	profile.identity.description = str(candidate.description)
	profile_attributes["species"] = str(candidate.species)
	profile_attributes["traits"] = ", ".join(PackedStringArray(candidate.personality.traits)).left(256)
	profile_attributes["temperament"] = str(candidate.personality.temperament)
	profile_attributes["movement_style"] = str(candidate.body.movement).left(256)
	profile_attributes["communication_style"] = str(candidate.behavior.communication).left(256)
	profile_attributes["daily_habits"] = ", ".join(PackedStringArray(candidate.behavior.daily_habits)).left(256)
	profile_attributes["special_abilities"] = ", ".join(PackedStringArray(candidate.behavior.special_abilities)).left(256)
	profile_attributes["preference_food"] = str(candidate.personality.preferences.get("food", "berry")).left(256)
	profile_attributes["habitat"] = str(candidate.body.habitat).left(256)
	profile_attributes["needs_profile"] = JSON.stringify(candidate.needs_profile).left(256)
	if profile_attributes.size() > 32:
		return {"error": "Life Core identity already uses its 32-attribute limit; remove unused attributes before approving this revision."}
	profile.identity.attributes = profile_attributes
	var trait_set: Array = candidate.personality.traits
	profile.instincts.curiosity = 0.8 if trait_set.has("curious") or trait_set.has("adventurous") else float(profile.instincts.curiosity)
	profile.instincts.sociability = 0.78 if trait_set.has("social") or trait_set.has("affectionate") or trait_set.has("playful") else 0.32 if trait_set.has("shy") or trait_set.has("independent") else float(profile.instincts.sociability)
	var habitat_id := requested_habitat_id
	if habitat_id.is_empty() and editing_existing:
		habitat_id = str(profile.simulation.get("environment_id", ""))
	var environment: Dictionary = {}
	var environment_revision := 0
	if habitat_id.is_empty():
		environment = EnvironmentData.fresh(str(candidate.name) + " Habitat")
		habitat_id = str(environment.id)
	else:
		var loaded_environment: Dictionary = repo.environments.load_latest(habitat_id)
		if not str(loaded_environment.get("error", "")).is_empty():
			return {"error": "Selected habitat could not be loaded: " + str(loaded_environment.error)}
		environment = loaded_environment.environment
		environment_revision = int(loaded_environment.revision)
	var old_environment_id := str(profile.simulation.get("environment_id", ""))
	var environment_before := environment.duplicate(true)
	var moving_existing := editing_existing and not old_environment_id.is_empty() and old_environment_id != habitat_id
	var previous_environment: Dictionary = {}
	var previous_environment_before: Dictionary = {}
	var previous_environment_revision := 0
	if moving_existing:
		var loaded_previous_environment: Dictionary = repo.environments.load_latest(old_environment_id)
		if not str(loaded_previous_environment.get("error", "")).is_empty():
			return {"error": "Current habitat could not be loaded; refusing to detach the creature: " + str(loaded_previous_environment.error)}
		previous_environment = loaded_previous_environment.environment
		previous_environment_before = previous_environment.duplicate(true)
		previous_environment_revision = int(loaded_previous_environment.revision)
		for previous_index in range(previous_environment.placements.size() - 1, -1, -1):
			if str(previous_environment.placements[previous_index].get("creature_id", "")) == str(candidate.id):
				previous_environment.placements.remove_at(previous_index)
	var old_position: Dictionary = profile.simulation.get("position", {"x": float(environment.width) * 0.5, "y": float(environment.height) * 0.5})
	var x := float(old_position.get("x", float(environment.width) * 0.5))
	var y := float(old_position.get("y", float(environment.height) * 0.5))
	if not editing_existing or old_environment_id != habitat_id:
		x = float(environment.width) * 0.5
		y = float(environment.height) * 0.5
	for index in range(environment.placements.size() - 1, -1, -1):
		if str(environment.placements[index].get("creature_id", "")) == str(candidate.id):
			environment.placements.remove_at(index)
	environment.placements.append(EnvironmentData.placement(str(candidate.id), x, y))
	profile.simulation.environment_id = habitat_id
	profile.simulation.position = {"x": x, "y": y}
	if not draft_context.is_empty():
		for pending in approval_journal.list_pending():
			if pending.get("error", "").is_empty() and str(pending.get("state", "")) == "REPAIR_REQUIRED" and str(pending.get("plan", {}).get("conflict", "")) == "stale_creature_revision":
				continue # explicitly preserve the losing draft while a fresh base may proceed
			if pending.get("error", "").is_empty() and str(pending.get("state", "")) == "REPAIR_REQUIRED" and str(pending.get("creature_id", "")) == str(candidate.id) and pending.get("steps", []).is_empty() and typed_revision > int(pending.get("plan", {}).get("typed_revision", typed_revision)) and forge_revision == typed_revision and old_typed.get("error", "") == "" and JSON.stringify(old_typed.blueprint) != JSON.stringify(pending.blueprint):
				continue # losing operation never reached a marked write; canonical winner is different
			if pending.get("error", "").is_empty() and str(pending.creature_id) == str(candidate.id):
				var conflict: Dictionary = approval_journal.record_revision_conflict(str(draft_context.draft_id), int(draft_context.draft_revision), str(candidate.id), candidate, typed_revision, typed_revision)
				return {"error": "REPAIR_REQUIRED: Another approval for this creature requires reconciliation: " + str(pending.operation_id) + " (state=" + str(pending.get("state", "")) + ", plan=" + str(pending.get("plan", {}).get("conflict", "")) + "); " + str(conflict.get("error", ""))}
		var immutable_plan := {
			"forge_blueprint": projection.blueprint.duplicate(true),
			"profile": profile.duplicate(true),
			"target_environment": environment.duplicate(true),
			"target_revision": environment_revision,
			"old_environment": previous_environment.duplicate(true) if moving_existing else {},
			"old_revision": previous_environment_revision,
			"forge_revision": forge_revision if editing_existing else 0,
			"typed_revision": typed_revision if editing_existing else 0,
			"life_revision": life_revision_before,
			"draft_prompt": str(draft_context.get("draft_prompt", "")),
		}
		var intent: Dictionary = approval_journal.prepare(str(draft_context.draft_id), int(draft_context.draft_revision), str(candidate.id), candidate, immutable_plan)
		if not intent.get("error", "").is_empty():
			return {"error": "Approval intent was not durably saved; no creature side effect was attempted: " + str(intent.error)}
		return ApprovalRecovery.new(self, approval_journal).resume(intent)
	var saved_forge: Dictionary = repo.save_creature(projection.blueprint, forge_revision if editing_existing else 0)
	if not str(saved_forge.get("error", "")).is_empty():
		return {"error": "Forge record was not saved: " + str(saved_forge.error)}
	var saved_typed: Dictionary = CreatureTypedCatalog.save_creature(candidate, profile, typed_revision if editing_existing else 0)
	if not str(saved_typed.get("error", "")).is_empty():
		if editing_existing:
			repo.save_creature(old_forge.blueprint, int(saved_forge.revision))
		else:
			repo.trash_creature(str(candidate.id))
		return {"error": "Canonical blueprint was not saved: " + str(saved_typed.error) + ". Forge rollback was attempted."}
	var saved_environment: Dictionary = repo.environments.save(environment, environment_revision)
	if not str(saved_environment.get("error", "")).is_empty():
		if editing_existing:
			CreatureTypedCatalog.save_creature(old_typed.blueprint, old_life.profile, int(saved_typed.revision))
			repo.save_creature(old_forge.blueprint, int(saved_forge.revision))
		else:
			pass # Retain canonical archive for owner repair; rollback must not create a permanent deletion tombstone.
			repo.trash_creature(str(candidate.id))
		return {"error": "Habitat placement failed: " + str(saved_environment.error) + ". Best-effort Forge rollback was attempted; new canonical archive was retained for owner repair."}
	var saved_previous_environment: Dictionary = {}
	if moving_existing:
		saved_previous_environment = repo.environments.save(previous_environment, previous_environment_revision)
		if not str(saved_previous_environment.get("error", "")).is_empty():
			var target_restore_after_detach: Dictionary = repo.environments.save(environment_before, int(saved_environment.revision))
			if editing_existing:
				CreatureTypedCatalog.save_creature(old_typed.blueprint, old_life.profile, int(saved_typed.revision))
				repo.save_creature(old_forge.blueprint, int(saved_forge.revision))
			return {"error": "Old habitat detach failed: " + str(saved_previous_environment.error) + ". Target rollback: " + str(target_restore_after_detach.get("error", "restored")) + ". Creature rollback was attempted."}
	var saved_life: Dictionary = repo.save_life_profile(profile, life_revision_before)
	if not str(saved_life.get("error", "")).is_empty():
		var target_restore_after_life_failure: Dictionary = repo.environments.save(environment_before, int(saved_environment.revision))
		var old_habitat_restore := {"error": "not required"}
		if moving_existing:
			old_habitat_restore = repo.environments.save(previous_environment_before, int(saved_previous_environment.revision))
		if editing_existing:
			CreatureTypedCatalog.save_creature(old_typed.blueprint, old_life.profile, int(saved_typed.revision))
			repo.save_creature(old_forge.blueprint, int(saved_forge.revision))
		else:
			pass # Retain canonical archive for owner repair; rollback must not create a permanent deletion tombstone.
			repo.trash_creature(str(candidate.id))
		return {"error": "Life Core state failed to persist: " + str(saved_life.error) + ". Habitat rollback: " + str(target_restore_after_life_failure.get("error", "restored")) + "; previous habitat rollback: " + str(old_habitat_restore.get("error", "restored")) + ". Existing canonical/Forge rollback was attempted; a new canonical archive is retained for owner repair."}
	if creature_brain_client != null:
		var queued: Dictionary = creature_brain_client.queue_snapshot(profile, int(saved_life.revision))
		if queued.get("status") == "queued":
			call_deferred("_flush_creature_outbox", str(candidate.id))
	if not str(candidate.id).is_empty():
		_refresh_collection()
	return {"error": "", "creature_id": str(candidate.id), "blueprint_revision": int(saved_typed.revision), "life_revision": int(saved_life.revision), "habitat_id": habitat_id, "habitat_revision": int(saved_environment.revision), "mesh_count": morphology.parts.size()}


func _life_make_creature_draft() -> void:
	var result: Dictionary = CreatureReview.draft_from_prompt(creature_prompt_input.text)
	if not result.error.is_empty(): creature_draft_status.text = result.error; return
	creature_draft = result.blueprint
	creature_draft_project = result.project
	creature_name_input.text = str(creature_draft.name)
	creature_species_input.text = str(creature_draft.species)
	creature_description_input.text = str(creature_draft.description)
	creature_temperament_input.text = str(creature_draft.personality.temperament)
	creature_traits_input.text = ", ".join(PackedStringArray(creature_draft.personality.traits))
	creature_color_input.text = str(creature_draft.body.primary_color)
	creature_eyes_input.text = str(creature_draft.body.eyes)
	creature_draft_status.text = str(result.provider_state) + "\nReview and correct the fields, choose a habitat below, then instantiate."

func _life_instantiate_creature() -> void:
	if creature_draft.is_empty() or creature_draft_project.is_empty(): creature_draft_status.text = "Make a local draft first."; return
	var candidate: Dictionary = creature_draft.duplicate(true)
	var corrections: Array = [["name", creature_name_input.text], ["species", creature_species_input.text], ["description", creature_description_input.text], ["personality.temperament", creature_temperament_input.text], ["body.primary_color", creature_color_input.text]]
	for correction in corrections:
		var changed: Dictionary = CreatureReview.correct_field(candidate, str(correction[0]), correction[1])
		if not changed.error.is_empty(): creature_draft_status.text = "Review correction: " + changed.error; return
		candidate = changed.blueprint
	var traits: Array[String] = []
	for token in creature_traits_input.text.split(","):
		var value := token.strip_edges()
		if not value.is_empty(): traits.append(value)
	var changed_traits: Dictionary = CreatureReview.correct_field(candidate, "personality.traits", traits)
	if not changed_traits.error.is_empty(): creature_draft_status.text = "Review correction: " + changed_traits.error; return
	candidate = changed_traits.blueprint
	if not creature_eyes_input.text.is_valid_int(): creature_draft_status.text = "Eye count must be an integer from 0 to 16."; return
	var changed_eyes: Dictionary = CreatureReview.correct_field(candidate, "body.eyes", int(creature_eyes_input.text))
	if not changed_eyes.error.is_empty(): creature_draft_status.text = "Review correction: " + changed_eyes.error; return
	candidate = changed_eyes.blueprint
	var typed_validation: String = TypedCreatureBlueprint.validate(candidate)
	if not typed_validation.is_empty(): creature_draft_status.text = typed_validation; return
	var compatible: Dictionary = CreatureReview.to_forge_blueprint(candidate, creature_draft_project)
	if not compatible.error.is_empty(): creature_draft_status.text = compatible.error; return
	var saved_creature: Dictionary = repo.save_creature(compatible.blueprint, 0)
	if not saved_creature.error.is_empty(): creature_draft_status.text = "Could not instantiate creature: " + str(saved_creature.error); return
	var habitat_id := ""
	if life_environment_select != null and life_environment_select.selected >= 0:
		habitat_id = str(life_environment_select.get_item_metadata(life_environment_select.selected))
	var habitat: Dictionary
	var habitat_revision := 0
	if habitat_id.is_empty():
		var created_habitat: Dictionary = repo.create_environment(str(candidate.name) + " Habitat")
		if not created_habitat.error.is_empty(): creature_draft_status.text = "Creature saved, but habitat creation failed: " + str(created_habitat.error); return
		habitat = created_habitat.environment
		habitat_id = str(habitat.id)
		habitat_revision = int(created_habitat.revision)
	else:
		var loaded_habitat: Dictionary = repo.environments.load_latest(habitat_id)
		if not loaded_habitat.error.is_empty(): creature_draft_status.text = "Creature saved, but selected habitat could not be loaded: " + str(loaded_habitat.error); return
		habitat = loaded_habitat.environment
		habitat_revision = int(loaded_habitat.revision)
	var x := float(habitat.width) * 0.5
	var y := float(habitat.height) * 0.5
	var already_placed := false
	for placement in habitat.placements:
		if str(placement.creature_id) == str(candidate.id): already_placed = true
	if not already_placed: habitat.placements.append(EnvironmentData.placement(str(candidate.id), x, y))
	var initial: Dictionary = repo.get_life_profile(str(candidate.id))
	if not initial.error.is_empty(): creature_draft_status.text = "Creature saved, but Life Core setup failed: " + str(initial.error); return
	var profile: Dictionary = initial.profile
	profile.identity.attributes = {"species": str(candidate.species), "traits": ", ".join(PackedStringArray(candidate.personality.traits)), "habitat": str(candidate.body.habitat), "preference_food": str(candidate.personality.preferences.get("food", "berry")), "needs_profile": JSON.stringify(candidate.needs_profile)}
	profile.simulation.environment_id = habitat_id
	profile.simulation.position = {"x": x, "y": y}
	var saved_profile: Dictionary = repo.save_life_profile(profile, int(initial.revision))
	if not saved_profile.error.is_empty(): creature_draft_status.text = "Creature saved, but life profile setup failed: " + str(saved_profile.error); return
	if not already_placed:
		var placed: Dictionary = repo.environments.save(habitat, habitat_revision)
		if not placed.error.is_empty(): creature_draft_status.text = "Creature and life saved, but habitat placement failed: " + str(placed.error); return
	# Preserve the complete typed review record alongside the compatibility
	# projection used by the existing 2D Forge/collection interfaces.
	var catalog_save: Dictionary = CreatureTypedCatalog.save_creature(candidate, profile, 0)
	if not catalog_save.error.is_empty(): creature_draft_status.text = "Creature instantiated and placed, but typed blueprint archive failed: " + str(catalog_save.error); return
	creature_draft = candidate
	creature_draft_status.text = "%s was saved to your collection and instantiated at (%.0f, %.0f) in %s. Life Core profile, typed blueprint and habitat placement are persistent. The scene renderer is the existing 2D Forge; no 3D rig or language-model generation is claimed." % [str(candidate.name), x, y, str(habitat.name)]
	_notify("Creature instantiated in its habitat.")
	_refresh_life()
	for option_index in range(life_select.item_count):
		if str(life_select.get_item_metadata(option_index)) == str(candidate.id): life_select.select(option_index); _life_selected(option_index); break
	_refresh_collection()

func _refresh_life_development() -> void:
	if life_profile.is_empty() or not life_profile.has("development") or life_development_status == null: return
	var d: Dictionary = life_profile.development
	life_development_status.text = "Computational care state · health %.0f%% · thirst %.0f%% · mood %.0f%% · trust %.0f%% · bond %.0f%% · growth %s (XP %d)" % [float(d.health) * 100.0, float(d.thirst) * 100.0, float(d.mood) * 100.0, float(d.trust) * 100.0, float(d.bonding) * 100.0, "%.0f%%" % (float(d.growth) * 100.0), int(d.experience)]

func _refresh_life_audit() -> void:
	if life_audit_status == null or life_profile.is_empty(): return
	var lines: Array[String] = []
	var first := maxi(0, life_profile.agent_tasks.size() - 5)
	for index in range(first, life_profile.agent_tasks.size()):
		var task: Dictionary = life_profile.agent_tasks[index]
		lines.append("%s · %s · %s · %s" % [str(task.id).left(8), str(task.capability), str(task.status), str(task.result)])
	life_audit_status.text = "Owner-visible action audit (newest 5):\n" + ("\n".join(lines) if not lines.is_empty() else "No in-app agent actions recorded.")

func _refresh_life_knowledge_options() -> void:
	if knowledge_select == null or life_profile.is_empty(): return
	knowledge_select.clear()
	for item in life_profile.knowledge:
		knowledge_select.add_item("%s · %s" % [str(item.source), str(item.text).left(48)])
		knowledge_select.set_item_metadata(knowledge_select.item_count - 1, str(item.id))
	if knowledge_select.item_count > 0: knowledge_select.select(0)

func _life_forget_knowledge() -> void:
	if life_profile.is_empty() or knowledge_select.selected < 0: care_status.text = "Select a creature and knowledge item first."; return
	var item_id := str(knowledge_select.get_item_metadata(knowledge_select.selected))
	var error: String = CreatureSystems.forget_knowledge(life_profile, item_id)
	if not error.is_empty(): care_status.text = error; return
	life_dirty_ticks += 1; _refresh_life_knowledge_options()
	_life_persist(true)
	var sync: Dictionary = await _queue_cognitive_event("knowledge.forget", {"item_id": item_id, "owner_confirmed": true})
	care_status.text = "Knowledge and linked memory removed locally. Python sync: %s" % str(sync.get("status", "queued"))

func _refresh_life_skill_options() -> void:
	if skill_id_select == null or life_profile.is_empty(): return
	skill_id_select.clear()
	for skill in life_profile.skills:
		skill_id_select.add_item("%s · mastery %.0f%% · confidence %.0f%%" % [str(skill.name), float(skill.mastery) * 100.0, float(skill.confidence) * 100.0])
		skill_id_select.set_item_metadata(skill_id_select.item_count - 1, str(skill.id))
	if skill_id_select.item_count > 0: skill_id_select.select(0)

func _life_feed() -> void:
	if life_profile.is_empty(): care_status.text = "Select a creature first."; return
	if life_sleeping:
		life_sleeping = false
		life_profile.identity.attributes["owner_sleep_requested"] = false
		life_renderer.update_life_state(life_profile)
		life_renderer.wake()
	var result: Dictionary = CreatureSystems.feed(life_profile, care_food_select.get_item_text(care_food_select.selected).to_lower(), str(life_profile.identity.attributes.get("preference_food", "")))
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	_life_persist(true)
	care_status.text = "%s accepted its food; hunger %.2f → %.2f." % [str(life_profile.identity.name), float(result.hunger_before), float(result.hunger_after)]
	_refresh_life_development(); _refresh_life_simulation()
	if life_renderer != null:
		life_renderer.update_life_state(life_profile)
		life_renderer.play_action("feed")
	var sync: Dictionary = await _sync_current_snapshot()
	care_status.text += " Python sync: %s" % str(sync.get("status", "queued"))

func _life_water() -> void:
	if life_profile.is_empty(): care_status.text = "Select a creature first."; return
	if life_sleeping:
		life_sleeping = false
		life_profile.identity.attributes["owner_sleep_requested"] = false
		life_renderer.update_life_state(life_profile)
		life_renderer.wake()
	var result: Dictionary = CreatureSystems.give_water(life_profile)
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	_life_persist(true)
	care_status.text = "Offered water; thirst is now %.2f." % float(result.thirst)
	_refresh_life_development()
	if life_renderer != null:
		life_renderer.update_life_state(life_profile)
		life_renderer.play_action("drink")
	var sync: Dictionary = await _sync_current_snapshot()
	care_status.text += " Python sync: %s" % str(sync.get("status", "queued"))

func _life_introduce_knowledge() -> void:
	if life_profile.is_empty(): care_status.text = "Select a creature first."; return
	var result: Dictionary = CreatureSystems.introduce_knowledge(life_profile, knowledge_source.text, knowledge_text.text, knowledge_consent.button_pressed)
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	knowledge_consent.button_pressed = false; knowledge_text.clear()
	_refresh_life_knowledge_options()
	_life_persist(true)
	var sync: Dictionary = await _queue_cognitive_event("knowledge.add", {
		"item_id": str(result.knowledge.id), "source": str(result.knowledge.source),
		"text": str(result.knowledge.text), "owner_confirmed": true,
	})
	care_status.text = "Knowledge added privately for %s with provenance '%s'. Python sync: %s" % [str(life_profile.identity.name), str(result.knowledge.source), str(sync.get("status", "queued"))]
	_refresh_life_simulation()

func _life_teach_skill() -> void:
	if life_profile.is_empty(): care_status.text = "Select a creature first."; return
	var result: Dictionary = CreatureSystems.teach_skill(life_profile, skill_name_input.text, skill_description_input.text, skill_example_input.text, skill_expected_input.text)
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	_refresh_life_skill_options()
	_life_persist(true)
	var skill_id := str(result.skill_id)
	var sync: Dictionary = await _queue_cognitive_event("skill.lesson", {
		"skill_id": skill_id, "name": str(skill_name_input.text), "description": str(skill_description_input.text),
		"input": str(skill_example_input.text), "expected": str(skill_expected_input.text), "kind": "demonstration",
	})
	care_status.text = "Owner-provided demonstration saved locally; this changes records, not model weights. Python sync: %s" % str(sync.get("status", "queued"))

func _life_record_practice() -> void:
	if life_profile.is_empty() or skill_id_select.selected < 0: care_status.text = "Select a creature and a taught skill first."; return
	var skill_id := str(skill_id_select.get_item_metadata(skill_id_select.selected))
	var result: Dictionary = CreatureSystems.record_practice(life_profile, skill_id, skill_example_input.text, practice_success.button_pressed, practice_feedback.text)
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	_refresh_life_skill_options()
	_life_persist(true)
	var sync: Dictionary = await _queue_cognitive_event("skill.practice", {
		"skill_id": skill_id, "input": str(skill_example_input.text),
		"owner_success": practice_success.button_pressed, "feedback": str(practice_feedback.text),
	})
	care_status.text = "Owner-rated practice recorded; mastery %.0f%% and confidence %.0f%%. Python sync: %s" % [float(result.mastery) * 100.0, float(result.confidence) * 100.0, str(sync.get("status", "queued"))]

func _life_run_brain() -> void:
	if life_profile.is_empty(): care_status.text = "Select a creature first."; return
	var snapshot_sync: Dictionary = await _sync_current_snapshot()
	var python_decision: Dictionary = {"status": "offline", "error": "Offline; local deterministic Life Core remains active."}
	if snapshot_sync.get("status") == "success":
		python_decision = await creature_brain_client.decide(str(life_profile.creature_id),
			creature_brain_client.identity_for(life_profile, life_revision),
			creature_brain_client.physical_for(life_profile), brain_query.text)
	var observation := LifeCore.perception()
	if not life_world.is_empty():
		observation.visible_objects = life_world.get("objects", []).duplicate(true)
		observation.conditions = life_world.get("conditions", observation.conditions).duplicate(true)
		for placement in life_world.get("placements", []):
			if str(placement.get("creature_id", "")) != str(life_profile.creature_id):
				observation.nearby_entities.append(placement.duplicate(true))
	var result: Dictionary = CreatureBrain.cycle(life_profile, observation, brain_query.text)
	if not result.error.is_empty(): care_status.text = result.error; return
	life_dirty_ticks += 1
	if life_renderer != null:
		life_renderer.update_life_state(life_profile)
		match str(result.action):
			"rest":
				life_sleeping = true
				life_renderer.request_sleep()
			"explore": life_renderer.play_action("walk")
			"interact": life_renderer.play_action("interact")
	if python_decision.get("status") == "success":
		brain_output.text = "Authenticated Python brain · deterministic (no language model) · %s\n%s\n\nGodot-authorized Life Core action · %s\n%s" % [str(python_decision.action), "\n".join(python_decision.stages), str(result.action), "\n".join(result.stages)]
	else:
		brain_output.text = "Python creature brain offline; local Life Core remains functional.\n%s\n\nOffline deterministic local cycle · %s\n%s" % [str(python_decision.get("error", "No service acknowledgement.")), str(result.action), "\n".join(result.stages)]
	_life_persist(true)
	var task_id := str(result.task_id)
	var proposal: Dictionary = creature_brain_client.record_event(str(life_profile.creature_id), "task.propose", {
		"task_id": task_id, "request": "Autonomous care cycle for " + str(life_profile.identity.name),
		"objective": "Respond to current creature needs", "action": str(result.action), "owner_approved": false,
	})
	if proposal.get("status") == "queued":
		var task_result: Dictionary = creature_brain_client.record_event(str(life_profile.creature_id), "task.result", {
			"task_id": task_id, "result": str(result.get("result", "Completed bounded local Life Core action: " + str(result.action))), "success": true,
		})
		if task_result.get("status") == "queued":
			var activity_sync: Dictionary = await creature_brain_client.flush(str(life_profile.creature_id))
			if brain_sync_status != null:
				brain_sync_status.text = "Python creature brain · " + str(activity_sync.get("message", activity_sync.get("status", "queued")))
	else:
		brain_sync_status.text = "Action completed locally; Python action audit remains queued/unavailable: " + str(proposal.get("error", ""))
	care_status.text = "One safe in-app care cycle completed for %s. Python brain status: %s" % [str(life_profile.identity.name), str(python_decision.get("status", "offline"))]
	_refresh_life_development(); _refresh_life_audit(); _refresh_life_simulation()

func _refresh_life_simulation() -> void:
	if life_profile.is_empty() or not life_profile.has("simulation"):
		return
	var state: Dictionary = life_profile.simulation
	var running := bool(state.get("running", false))
	if life_run_button != null:
		life_run_button.text = "Pause simulation Ⅱ" if running else "Resume simulation  ▶" if int(state.get("tick", 0)) > 0 else "Start simulation  ▶"
	if life_step_button != null:
		life_step_button.disabled = running
	if life_simulation_status != null:
		life_simulation_status.text = "%s · tick %d · seed %d · %s×" % ["Running" if running else "Paused", int(state.tick), int(state.seed), str(state.speed)]
	var needs: Dictionary = state.needs
	var social := "n/a" if not bool(state.get("social_applicable", false)) else "%.2f" % float(needs.social)
	if life_need_status != null:
		life_need_status.text = "Needs (computational): energy %.2f · hunger %.2f · rest %.2f · curiosity %.2f · comfort %.2f · social %s" % [float(needs.energy), float(needs.hunger), float(needs.rest), float(needs.curiosity), float(needs.comfort), social]
	if life_behavior_status != null:
		var behaviour: Dictionary = state.current_behaviour
		var action_info: Dictionary = SimulationEngine.ACTION_CATALOG.get(str(behaviour.action), {})
		life_behavior_status.text = "Current behaviour: %s%s" % [str(action_info.get("label", behaviour.action)), " · target " + str(behaviour.target_id) if not str(behaviour.target_id).is_empty() else ""]
	if life_goal_status != null:
		var goal: Dictionary = state.current_goal
		life_goal_status.text = "Current goal: %s · priority %.2f · progress %.0f%%" % [str(goal.get("text", "—")), float(goal.get("priority", 0.0)), float(goal.get("progress", 0.0)) * 100.0]
	if life_goal_select != null:
		var previous_id := str(life_goal_select.get_item_metadata(life_goal_select.selected)) if life_goal_select.selected >= 0 else ""
		life_goal_select.clear()
		for item in life_profile.goals:
			life_goal_select.add_item("%s · %s · %.0f%%" % [str(item.text), str(item.status), float(item.get("progress", 0.0)) * 100.0])
			life_goal_select.set_item_metadata(life_goal_select.item_count - 1, str(item.id))
			if str(item.id) == previous_id:
				life_goal_select.select(life_goal_select.item_count - 1)
		if life_goal_select.item_count > 0 and life_goal_select.selected < 0:
			life_goal_select.select(0)
		life_goal_select.disabled = life_goal_select.item_count == 0
	if life_recent_memory != null:
		var recent := LifeCore.retrieve_memories(life_profile.memory, "", 5)
		var lines: Array[String] = []
		for entry in recent:
			lines.append("• tick %d · %s" % [int(entry.tick), str(entry.text)])
		life_recent_memory.text = "Recent experiences:\n" + ("\n".join(lines) if not lines.is_empty() else "No recorded experiences yet.")

func _life_apply_identity_attributes() -> void:
	if life_profile.is_empty():
		life_status.text = "Select a creature first."
		return
	var attributes: Dictionary = {}
	for line in life_identity_attributes.text.split("\n"):
		if line.strip_edges().is_empty():
			continue
		var separator := line.find("=")
		if separator <= 0:
			life_status.text = "Identity attributes must use 'key = value' per line."
			return
		var key := line.substr(0, separator).strip_edges()
		var value := line.substr(separator + 1).strip_edges()
		if not key.is_valid_identifier() or key.length() > 64 or value.length() > 256 or attributes.has(key):
			life_status.text = "Identity attribute keys must be unique identifiers and values at most 256 characters."
			return
		attributes[key] = value
	var candidate: Dictionary = life_profile.duplicate(true)
	candidate.identity.attributes = attributes
	var problem: String = repo.life.validate(candidate)
	if not problem.is_empty():
		life_status.text = problem
		return
	life_profile.identity.attributes = attributes
	life_status.text = "Identity attributes staged. Save the life profile to persist."

func _life_instinct_changed(value: float, key: String) -> void:
	if life_profile.is_empty():
		return
	life_profile.instincts[key] = value

func _life_apply_goals() -> void:
	if life_profile.is_empty():
		return
	var goals: Array = []
	var seen_ids: Dictionary = {}
	for existing in life_profile.goals:
		if str(existing.get("status", "active")) in ["complete", "cancelled"]:
			goals.append(existing.duplicate(true))
			seen_ids[str(existing.id)] = true
	for line in life_goals_text.text.split("\n"):
		if line.strip_edges().is_empty():
			continue
		var parts := line.split("|")
		if parts.size() != 2 or not parts[1].strip_edges().is_valid_float():
			life_status.text = "Goals must be 'text | priority' per line."
			return
		var text := parts[0].strip_edges()
		var priority := float(parts[1].strip_edges())
		if text.is_empty() or priority < 0.0 or priority > 1.0:
			life_status.text = "Goal priority must be 0-1 with non-empty text."
			return
		var goal_id := "g%d" % goals.size()
		while seen_ids.has(goal_id):
			goal_id += "x"
		seen_ids[goal_id] = true
		goals.append(LifeCore.goal(goal_id, text, priority))
	var problem: String = LifeCore.validate_goals(goals)
	if not problem.is_empty():
		life_status.text = problem
		return
	life_profile.goals = goals
	life_status.text = "Goals staged. Save the profile to persist."
	_refresh_life_simulation()

func _life_autonomy_changed(index: int) -> void:
	if life_profile.is_empty():
		return
	life_profile.memory.autonomy = ["none", "supervised", "autonomous"][index]

func _life_save() -> void:
	if life_profile.is_empty():
		life_status.text = "Select a creature first."
		return
	life_dirty_ticks = maxi(1, life_dirty_ticks)
	_life_persist(true)
	if life_dirty_ticks == 0:
		_notify("Life profile and canonical creature archive saved.")
	_refresh_life_development(); _refresh_life_audit(); _refresh_life_simulation()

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
	elif id == "imagination":
		pages["imagination"].refresh_lists()
	elif id == "memory":
		_refresh_memory()
	elif id == "assets":
		_refresh_assets()
	var titles := {"home": ["YOUR WORKSPACE  /  01", "Overview"], "collection": ["YOUR WORKSPACE  /  02", "Collection"], "forge": ["YOUR WORKSPACE  /  03", "Creature Forge"], "studio": ["YOUR WORKSPACE  /  04", "Creature Studio"], "environment": ["YOUR WORKSPACE  /  05", "Environment Studio"], "life": ["YOUR WORKSPACE  /  06", "Life Core"], "memory": ["YOUR WORKSPACE  /  07", "Memory & Learning"], "assets": ["YOUR WORKSPACE  /  08", "Asset Library"], "settings": ["YOUR WORKSPACE  /  09", "Settings"], "data": ["YOUR WORKSPACE  /  10", "Local data"], "riishe": ["LOCAL INTELLIGENCE  /  11", "RIISHE Chat"], "imagination": ["YOUR WORKSPACE  /  12", "Imagination Studio"]}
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
