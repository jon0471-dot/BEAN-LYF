extends SceneTree
## Headless runtime regression for the persistent 3D Life Core projection.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Morphology = preload("res://scripts/creature/creature_morphology.gd")
const CreatureReview = preload("res://scripts/creature/creature_review.gd")
const CreatureCatalog = preload("res://scripts/creature/creature_catalog.gd")
const CreatureSystems = preload("res://scripts/life/creature_life_systems.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const Renderer3D = preload("res://scripts/render/creature_3d_renderer.gd")
const MainApp = preload("res://scripts/main.gd")

var passed := 0
var failed := 0

func _initialize() -> void:
	await run_all()
	print("M5.2.2 LIVING CREATURES: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)

func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func run_all() -> void:
	var old_blueprint: Dictionary = TypedBlueprint.fresh("Migrating Fern")
	var stable_id := str(old_blueprint.id)
	old_blueprint.schema = TypedBlueprint.LEGACY_SCHEMA
	old_blueprint.erase("appearance_schema")
	old_blueprint.erase("appearance_version")
	for key in ["plan", "markings", "accessories", "eye_style", "eye_color", "mouth", "anatomy"]:
		old_blueprint.body.erase(key)
	var migrated: Dictionary = TypedBlueprint.migrate(old_blueprint)
	check(migrated.id == stable_id and migrated.schema == TypedBlueprint.SCHEMA, "schema-1 migration preserves stable creature identity")
	check(TypedBlueprint.validate(migrated).is_empty(), "schema-1 profile receives validated appearance defaults")

	var parsed: Dictionary = Spec.parse_prompt("Create MIRA, a curious bipedal turquoise creature with four expressive eyes, soft fur and dotted markings.")
	check(parsed.get("error", "").is_empty(), "local creature description builds without inference")
	var blueprint: Dictionary = TypedBlueprint.from_project(parsed.project)
	check(TypedBlueprint.validate(blueprint).is_empty(), "reviewed blueprint includes the versioned appearance contract")
	check(blueprint.body.plan == "bipedal" and blueprint.body.material == "fur", "parser maps reviewed plan and surface material")
	check(blueprint.body.proportions.width == 1.25 and blueprint.body.proportions.height == 1.48, "legacy parser dimension aliases map into canonical 3D proportions")
	check(blueprint.body.anatomy.limbs == 2, "bipedal plan receives reviewed default limb anatomy")
	var first_projection: Dictionary = Morphology.build(blueprint)
	var second_projection: Dictionary = Morphology.build(blueprint.duplicate(true))
	check(first_projection.get("error", "").is_empty() and JSON.stringify(first_projection.parts) == JSON.stringify(second_projection.parts), "same UUID and appearance regenerate byte-stable procedural part data")
	check(first_projection.creature_id == blueprint.id, "3D morphology retains the canonical creature UUID")

	var plan_signatures: Dictionary = {}
	for plan in ["bipedal", "quadrupedal", "serpentine", "avian", "aquatic", "floating", "abstract"]:
		var variant: Dictionary = blueprint.duplicate(true)
		variant.body.plan = plan
		variant.body.anatomy.limbs = 4 if plan == "quadrupedal" else 2 if plan in ["bipedal", "avian"] else 0
		variant.body.anatomy.wings = 2 if plan == "avian" else 0
		variant.body.anatomy.fins = 4 if plan == "aquatic" else 0
		variant.body.anatomy.tails = 1 if plan in ["aquatic", "quadrupedal"] else 0
		var result: Dictionary = Morphology.build(variant)
		check(result.get("error", "").is_empty(), "%s body plan builds within mesh budget" % plan)
		plan_signatures[plan] = result.parts.size()
	check(plan_signatures.values().size() == 7 and plan_signatures.bipedal != plan_signatures.serpentine, "distinct body plans produce visibly different modular anatomy counts")
	var excessive: Dictionary = blueprint.duplicate(true)
	excessive.body.anatomy.horns = 12
	excessive.body.anatomy.ears = 12
	excessive.body.anatomy.spikes = 12
	excessive.body.anatomy.limbs = 12
	excessive.body.anatomy.wings = 8
	excessive.body.anatomy.fins = 12
	excessive.body.eyes = 16
	excessive.body.pattern = "speckles"
	check(not Morphology.build(excessive).get("error", "").is_empty(), "excessive valid anatomy fails closed at the 72-part geometry budget")

	var life_result: Dictionary = CreatureCatalog.create_life_profile(blueprint)
	check(life_result.get("error", "").is_empty(), "appearance blueprint binds to same-ID schema-3 Life Core profile")
	var profile: Dictionary = life_result.life_profile
	profile.simulation.needs.hunger = 0.9
	profile.development.thirst = 0.2
	var renderer := Renderer3D.new()
	root.add_child(renderer.create_canvas())
	await process_frame
	var rendered: Dictionary = renderer.render_creature(blueprint, profile)
	check(rendered.get("error", "").is_empty() and rendered.creature_id == blueprint.id, "actual SubViewport renderer reconstructs canonical creature in 3D")
	check(renderer.mesh_nodes.size() == rendered.mesh_count and rendered.mesh_count >= 12, "generated morphology is real MeshInstance3D geometry")
	var generated_root: Node3D = renderer.orbit_pivot.get_child(0) as Node3D
	var parts_are_root_space := true
	for mesh_node in renderer.mesh_nodes:
		parts_are_root_space = parts_are_root_space and mesh_node.get_parent() == generated_root
	check(parts_are_root_space, "typed body parts retain absolute root-space proportions rather than inheriting body scale")
	var surfaces := 0
	for mesh_node in renderer.mesh_nodes:
		if mesh_node.mesh != null and mesh_node.mesh.get_surface_count() > 0:
			surfaces += 1
	check(surfaces == renderer.mesh_nodes.size(), "all projected creature parts contain native mesh surfaces")
	check(renderer.animation_player.current_animation == "hungry", "high hunger projects to the hungry state rather than happiness")
	var camera_distance := renderer.camera.position.z
	var zoom_event := InputEventMouseButton.new()
	zoom_event.button_index = MOUSE_BUTTON_WHEEL_UP
	zoom_event.pressed = true
	renderer._on_canvas_input(zoom_event)
	var drag_start := InputEventMouseButton.new()
	drag_start.button_index = MOUSE_BUTTON_LEFT
	drag_start.pressed = true
	renderer._on_canvas_input(drag_start)
	var drag_event := InputEventMouseMotion.new()
	drag_event.relative = Vector2(24.0, 12.0)
	renderer._on_canvas_input(drag_event)
	var drag_end := InputEventMouseButton.new()
	drag_end.button_index = MOUSE_BUTTON_LEFT
	drag_end.pressed = false
	renderer._on_canvas_input(drag_end)
	check(renderer.camera.position.z < camera_distance and absf(renderer.orbit_pivot.rotation.y) > 0.0, "real viewport input supports zoom and drag orbit")
	var energy_before_visual := float(profile.simulation.needs.energy)
	renderer.play_action("feed")
	check(renderer.animation_player.current_animation == "feed", "accepted feeding maps to a one-shot feeding animation")
	check(is_equal_approx(float(profile.simulation.needs.energy), energy_before_visual), "visual animation does not mutate authoritative Life Core energy")
	var feed_result: Dictionary = CreatureSystems.feed(profile, "berry", "berry")
	renderer.update_life_state(profile)
	check(feed_result.get("error", "").is_empty() and float(profile.simulation.needs.hunger) < 0.9, "feeding changes only Life Core through its validated care action")
	renderer.request_sleep()
	check(renderer.animation_player.current_animation == "sleep", "owner-requested rest enters a non-conflicting sleep loop")
	renderer.wake()
	check(renderer.animation_player.current_animation == "wake", "wake transition returns through a dedicated animation")

	var environment: Dictionary = EnvironmentData.fresh("Blue pond")
	environment.surfaces.append(EnvironmentData.surface("water", 250.0, 300.0, 240.0, 180.0))
	environment.obstacles.append(EnvironmentData.obstacle(500.0, 400.0, 80.0, 60.0))
	environment.objects.append(EnvironmentData.world_object("food", 350.0, 320.0))
	profile.simulation.position = {"x": 400.0, "y": 300.0}
	renderer.set_habitat(environment, profile)
	check(renderer.habitat_props.get_child_count() == 3, "persistent water, obstacle and food context are projected as reusable 3D habitat props")
	check(is_equal_approx(renderer.orbit_pivot.position.x, 0.0) and is_equal_approx(renderer.orbit_pivot.position.z, 0.0), "creature presentation uses its saved habitat placement")

	profile.identity.attributes["owner_sleep_requested"] = true
	renderer.update_life_state(profile)
	check(renderer.animation_player.current_animation == "sleep", "persisted owner rest request reconstructs sleep projection")
	var saved: Dictionary = CreatureCatalog.save_creature(blueprint, profile, 0)
	var reloaded: Dictionary = CreatureCatalog.load_creature(str(blueprint.id))
	check(saved.get("error", "").is_empty() and reloaded.get("error", "").is_empty(), "appearance and current Life Core archive survive local save/reload")
	check(reloaded.blueprint.id == blueprint.id and reloaded.blueprint.appearance_version == blueprint.appearance_version, "reopen reconstructs the same identity and appearance version")
	check(bool(reloaded.life_profile.identity.attributes.get("owner_sleep_requested", false)), "rest presentation preference survives the canonical Life Core archive")
	var stale_save: Dictionary = CreatureCatalog.save_creature(blueprint, reloaded.life_profile, 0)
	check(not stale_save.get("error", "").is_empty(), "typed creature archive rejects a stale revision")
	var reopened_view: Dictionary = renderer.render_creature(reloaded.blueprint, reloaded.life_profile)
	renderer.set_habitat(environment, reloaded.life_profile)
	check(reopened_view.get("error", "").is_empty() and renderer.animation_player.current_animation == "sleep", "reloaded identity reconstructs its saved care presentation")
	check(renderer.habitat_props.get_child_count() == 3 and is_equal_approx(renderer.orbit_pivot.position.x, 0.0), "reopened habitat and persistent creature placement reconstruct")

	var corrected: Dictionary = reloaded.blueprint.duplicate(true)
	corrected.body.plan = "aquatic"
	corrected.body.primary_color = "#2277cc"
	corrected.body.eyes = 3
	corrected.appearance_version += 1
	var forge_projection: Dictionary = CreatureReview.to_forge_blueprint(corrected, parsed.project)
	check(forge_projection.get("error", "").is_empty(), "reviewed appearance projects through the existing 2D Forge contract")
	if forge_projection.get("error", "").is_empty():
		var projected_eyes := 0
		for component in forge_projection.blueprint.components:
			if component.kind == "eye": projected_eyes += 1
		check(projected_eyes == 3 and forge_projection.blueprint.components[0].color == "#2277cc", "2D Forge preserves canonical eye count and surface colour")
		var projected_legs := 0
		for component in forge_projection.blueprint.components:
			if component.kind == "leg": projected_legs += 1
		check(projected_legs == int(corrected.body.anatomy.limbs), "2D Forge anatomy projection follows reviewed limb count")
		check(forge_projection.blueprint.properties.get("body_plan") == "aquatic", "2D projection carries canonical body-plan metadata")
		check(forge_projection.blueprint.properties.get("appearance_version") == str(corrected.appearance_version), "Forge metadata remains within the legacy string-only property contract")

	var replacement: Dictionary = blueprint.duplicate(true)
	replacement.id = Blueprint.uuid()
	replacement.name = "Switching Friend"
	replacement.body.plan = "serpentine"
	var switched: Dictionary = renderer.render_creature(replacement, profile)
	var root_node: Node3D = renderer.orbit_pivot.get_child(0) as Node3D
	check(switched.get("error", "").is_empty() and root_node.get_meta("creature_id") == replacement.id, "switching creature rebuilds a fresh identity-scoped scene")
	renderer.clear_creature()
	check(renderer.mesh_nodes.is_empty() and renderer.orbit_pivot.get_child_count() == 0, "safe creature cleanup frees prior geometry and animation targets")
	renderer.dispose()
	await process_frame

	# Exercise the real application page/lifecycle as well as the renderer API.
	var app := MainApp.new()
	root.add_child(app)
	await process_frame
	check(app.life_renderer != null and app.life_appearance_plan != null, "real Life Core page constructs its 3D view and owner correction controls")
	var app_profile_result: Dictionary = CreatureCatalog.create_life_profile(blueprint)
	var app_profile: Dictionary = app_profile_result.life_profile
	app_profile.simulation.needs.hunger = 0.9
	app_profile.identity.attributes["owner_sleep_requested"] = false
	var app_forge_saved: Dictionary = app.repo.save_creature(parsed.project.legacy_blueprint, 0)
	var app_life_saved: Dictionary = app.repo.save_life_profile(app_profile, 0)
	var app_archive_saved: Dictionary = CreatureCatalog.save_creature(blueprint, app_profile, int(reloaded.revision))
	check(app_forge_saved.get("error", "").is_empty() and app_life_saved.get("error", "").is_empty() and app_archive_saved.get("error", "").is_empty(), "real app repositories accept a shared-ID Forge, Life Core and typed profile")
	app._refresh_life()
	check(app.life_profile.get("creature_id", "") == blueprint.id and app.life_renderer.mesh_nodes.size() > 0, "real Life Core selector opens the saved creature in its viewport")
	for option_index in range(app.life_appearance_plan.item_count):
		if str(app.life_appearance_plan.get_item_metadata(option_index)) == "aquatic":
			app.life_appearance_plan.select(option_index)
	app.life_appearance_color.color = Color("#2277cc")
	app.life_appearance_eye_count.value = 3
	app.life_appearance_limb_count.value = int(blueprint.body.anatomy.limbs)
	app._life_save_appearance()
	var app_typed_reload: Dictionary = CreatureCatalog.load_creature(str(blueprint.id))
	var app_forge_reload: Dictionary = app.repo.load_creature(str(blueprint.id))
	check(app_typed_reload.get("error", "").is_empty() and app_typed_reload.blueprint.body.plan == "aquatic" and app_typed_reload.blueprint.body.eyes == 3, "real appearance UI persists canonical owner corrections: " + str(app.life_appearance_status.text))
	check(app_forge_reload.get("error", "").is_empty() and app_forge_reload.blueprint.properties.get("body_plan") == "aquatic", "real appearance save synchronizes the existing 2D Forge record: " + str(app.life_appearance_status.text))
	await app._life_feed()
	await app._life_water()
	check(float(app.life_profile.simulation.needs.hunger) < 0.9 and float(app.life_profile.development.thirst) < 0.5, "real care controls invoke bounded Life Core feed and drink actions")
	app._life_toggle_sleep()
	check(app.life_sleeping and bool(app.life_profile.identity.attributes.get("owner_sleep_requested", false)), "real rest control persists owner-requested sleep presentation")
	app._life_toggle_sleep()
	check(not app.life_sleeping and not bool(app.life_profile.identity.attributes.get("owner_sleep_requested", true)), "real wake control clears and persists sleep presentation")
	app._life_selected(0)
	check(app.life_blueprint.body.plan == "aquatic" and float(app.life_profile.simulation.needs.hunger) < 0.9, "real Life Core page reloads saved appearance and care state")
	var disposed_renderer = app.life_renderer
	app.queue_free()
	await process_frame
	check(disposed_renderer.container == null, "leaving the real page disposes its viewport cleanly")
