extends SceneTree
## M5.2.3 deterministic-parser, typed-draft, revision, 3D preview and approval tests.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Morphology = preload("res://scripts/creature/creature_morphology.gd")
const DraftStore = preload("res://scripts/creature/imagination_draft_store.gd")
const Studio = preload("res://scripts/creature/imagination_studio.gd")
const Renderer3D = preload("res://scripts/render/creature_3d_renderer.gd")
const CreatureCatalog = preload("res://scripts/creature/creature_catalog.gd")
const Repository = preload("res://scripts/data/repository.gd")
const MainApp = preload("res://scripts/main.gd")

var passed := 0
var failed := 0
var captured_approval: Dictionary = {}


func _initialize() -> void:
	await run_all()
	print("M5.2.3 IMAGINATION STUDIO: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)


func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)


func _run() -> void:
	await run_all()


func run_all() -> void:
	var prompt := "Create MIRA, a medium long segmented aquatic creature with two heads, four clustered expressive eyes, six tentacles, asymmetrical turquoise and coral markings, swimming movement, a soft clicking voice, a protective and curious personality, a preference for nectar, gliding ability, and nocturnal habits. Preserve this unusual idea: it sings to moonlit stones."
	var parsed: Dictionary = Spec.parse_prompt(prompt)
	check(parsed.get("error", "").is_empty(), "deterministic local imagination interpretation succeeds")
	check(parsed.project.specification.parser.ai_model_used == false and parsed.project.description.contains("moonlit stones"), "parser provenance is honest and the complete source description is retained")
	check(not Spec.parse_prompt("A creature with five heads and nine tentacles").get("error", "").is_empty(), "unsupported anatomy counts return a correction instead of being silently truncated")
	var blueprint: Dictionary = TypedBlueprint.from_project(parsed.project)
	check(TypedBlueprint.validate(blueprint).is_empty(), "interpreted draft converts into the canonical typed blueprint")
	check(blueprint.body.plan == "aquatic" and blueprint.body.anatomy.segments >= 4 and blueprint.body.proportions.width > 1.0, "description maps body plan, segments, scale and proportions")
	check(blueprint.body.eyes == 4 and blueprint.body.eye_layout == "clustered" and blueprint.body.anatomy.heads == 2, "description maps multi-head and eye-group layout (eyes=%s, layout=%s, heads=%s)" % [str(blueprint.body.eyes), str(blueprint.body.eye_layout), str(blueprint.body.anatomy.heads)])
	check(blueprint.personality.traits.has("protective") and blueprint.personality.traits.has("curious") and blueprint.personality.preferences.food == "nectar", "personality and food preferences are independent structured fields")
	check(blueprint.behavior.daily_habits.has("nocturnal") and blueprint.behavior.special_abilities.has("gliding"), "daily habits and special abilities are structured behavior data")

	var custom: Dictionary = blueprint.duplicate(true)
	custom.body.anatomy.appendages = [{
		"kind": "tentacle", "count": 3, "anchor": "bottom", "offset": [0.0, -0.25, 0.0],
		"scale": [0.16, 0.62, 0.16], "color": "#ef8069", "asymmetric": true,
	}]
	custom.body.anatomy.asymmetry = true
	var morphology: Dictionary = Morphology.build(custom)
	check(morphology.get("error", "").is_empty(), "bounded asymmetrical attachments compose into validated morphology")
	var signature := JSON.stringify(morphology.parts)
	var rebuilt: Dictionary = Morphology.build(custom.duplicate(true))
	check(signature == JSON.stringify(rebuilt.parts), "custom attachments retain deterministic part IDs and transforms")
	var high_count: Dictionary = custom.duplicate(true)
	high_count.body.eyes = 12
	high_count.body.anatomy.fins = 10
	var high_count_result: Dictionary = Morphology.build(high_count)
	check(high_count_result.get("error", "").is_empty() and high_count_result.parts.filter(func(part: Dictionary) -> bool: return str(part.name).begins_with("Eye ")).size() == 12 and high_count_result.parts.filter(func(part: Dictionary) -> bool: return str(part.name).begins_with("Fin ")).size() == 10, "validated anatomy counts above the former renderer clamp remain represented in geometry")
	var invalid_custom: Dictionary = custom.duplicate(true)
	invalid_custom.body.anatomy.appendages[0].anchor = "unsupported-anchor"
	check(not TypedBlueprint.validate(invalid_custom).is_empty(), "unsupported attachment relationships return a correction error instead of disappearing")
	var distinct: Dictionary = custom.duplicate(true)
	distinct.body.plan = "quadrupedal"
	var distinct_morphology: Dictionary = Morphology.build(distinct)
	check(distinct_morphology.get("error", "").is_empty() and signature != JSON.stringify(distinct_morphology.parts), "changing body plan composes distinct geometry instead of recolouring the same form")
	var larger: Dictionary = custom.duplicate(true)
	larger.body.size = "giant"
	var large_morphology: Dictionary = Morphology.build(larger)
	check(large_morphology.get("error", "").is_empty() and large_morphology.parts[0].scale != morphology.parts[0].scale, "structured size changes the generated 3D geometry")

	var draft_path := "user://m5_2_3_drafts_" + Blueprint.uuid()
	var draft_store = DraftStore.new(draft_path)
	var draft_id := Blueprint.uuid()
	var saved_first: Dictionary = draft_store.save_draft(draft_id, custom, prompt, 0)
	check(saved_first.get("error", "").is_empty() and int(saved_first.revision) == 1, "unfinished imagination remains a separate revisioned local draft")
	var changed: Dictionary = custom.duplicate(true)
	changed.personality.temperament = "calm guardian"
	changed.personality.traits = ["calm", "protective", "curious"]
	changed.appearance_version += 1
	var saved_second: Dictionary = draft_store.save_draft(draft_id, changed, prompt, 1)
	check(saved_second.get("error", "").is_empty() and int(saved_second.get("revision", 0)) == 2, "draft revisions preserve iterative personality and appearance edits (%s)" % str(saved_second))
	var recovered: Dictionary = draft_store.load_latest(draft_id)
	check(recovered.get("error", "").is_empty() and recovered.get("snapshot", {}).get("blueprint", {}).get("personality", {}).get("temperament", "") == "calm guardian", "saved draft recovers after store reload (%s)" % str(recovered.get("error", "recovered temperament mismatch")))
	var stale: Dictionary = draft_store.save_draft(draft_id, custom, prompt, 1)
	check(not stale.get("error", "").is_empty(), "draft store rejects stale revision writes")
	var history: Dictionary = draft_store.load_history(draft_id)
	check(history.get("error", "").is_empty() and history.get("history", []).size() == 2, "draft history retains prior accepted blueprints (%s)" % str(history.get("error", "history length=%d" % history.get("history", []).size())))
	var history_rows: Array = history.get("history", [])
	var restore_blueprint: Dictionary = history_rows[0].get("blueprint", custom) if not history_rows.is_empty() else custom
	var restored: Dictionary = draft_store.save_draft(draft_id, restore_blueprint, prompt, int(recovered.get("revision", 0)))
	var restored_latest: Dictionary = draft_store.load_latest(draft_id)
	check(restored.get("error", "").is_empty() and restored_latest.get("error", "").is_empty() and restored_latest.get("snapshot", {}).get("blueprint", {}).get("personality", {}).get("temperament", "") == custom.personality.temperament, "restoring an earlier revision creates a new reversible snapshot (save=%s, load=%s)" % [str(restored.get("error", "")), str(restored_latest.get("error", ""))])

	var renderer := Renderer3D.new()
	root.add_child(renderer.create_canvas())
	await process_frame
	var preview: Dictionary = renderer.render_creature(custom, {})
	await process_frame
	check(preview.get("error", "").is_empty() and renderer.mesh_nodes.size() == preview.mesh_count and preview.mesh_count > 20, "live preview instantiates real 3D mesh nodes for composed anatomy")
	check(renderer.mesh_nodes.all(func(node: MeshInstance3D) -> bool: return node.mesh != null and node.mesh.get_surface_count() > 0), "every custom composition entry is backed by native mesh surfaces")
	renderer.set_wireframe(true)
	var wireframe_count := 0
	for node in renderer.mesh_nodes:
		var overlay := node.get_node_or_null("WireframeEdges") as MeshInstance3D
		if overlay != null and overlay.mesh != null and overlay.mesh.get_surface_count() > 0:
			wireframe_count += 1
	check(wireframe_count == renderer.mesh_nodes.size(), "wireframe mode creates actual triangle-edge geometry")
	_save_visual("imagination-wireframe.png", renderer)
	renderer.set_wireframe(false)
	check(renderer.mesh_nodes[0].get_node_or_null("WireframeEdges") == null, "wireframe helper geometry is removed when shading is restored")
	for plan in ["quadrupedal", "avian", "floating"]:
		var alternative: Dictionary = custom.duplicate(true)
		alternative.body.plan = plan
		var result: Dictionary = renderer.render_creature(alternative, {})
		await process_frame
		check(result.get("error", "").is_empty() and renderer.mesh_nodes.size() == result.mesh_count, "live preview switches to %s anatomy" % plan)
		_save_visual("imagination-plan-%s.png" % plan, renderer)
	var animated: Dictionary = renderer.render_creature(custom, {})
	await process_frame
	renderer.play_action("walk")
	check(animated.get("error", "").is_empty() and renderer.animation_player.current_animation == "walk", "preview supports explicit locomotion animation")
	_save_visual("imagination-animation-walk.png", renderer)

	var studio := Studio.new()
	studio.configure(draft_store, null, Callable(self, "_capture_approval"))
	renderer.container.visible = false
	root.add_child(studio)
	studio.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	await process_frame
	await _save_window_visual("imagination-studio-initial.png")
	studio.prompt_input.text = prompt
	studio._interpret_prompt()
	await process_frame
	await _save_window_visual("imagination-studio-interpreted.png")
	await _save_visual("imagination-studio-anatomy-preview.png", studio.renderer)
	check(studio.blueprint.get("creation", {}).get("model_used", true) == false and not studio.blueprint.is_empty(), "studio creates a labeled deterministic draft without requiring an inference provider")
	var forge_projection: Dictionary = studio.forge_preview.get("blueprint")
	check(forge_projection.get("properties", {}).get("body_plan", "") == "aquatic", "existing Forge 2D projection mirrors the current typed body plan (%s; status=%s)" % [str(forge_projection.get("properties", {})), str(studio.forge_preview_status.text)])
	var original_limb_count := int(studio.blueprint.body.anatomy.limbs)
	studio.count_controls.limbs.value = float(original_limb_count + 1)
	await process_frame
	check(int(studio.blueprint.body.anatomy.limbs) == original_limb_count + 1 and studio.renderer.mesh_nodes.size() > 0, "structured anatomy edit updates canonical draft and live 3D preview")
	studio.updating = true
	studio.temperament_input.text = "careful moon-gazer"
	studio.traits_input.text = "curious, protective, nocturnal"
	studio.material_select.select(1)
	studio.pattern_select.select(3)
	studio.body_color.color = Color("#45b9a9")
	studio.proportion_controls.width.value = minf(2.8, float(studio.blueprint.body.proportions.width) + 0.15)
	studio.updating = false
	studio._structured_change(null, "text")
	await process_frame
	check(studio.blueprint.body.material == "fur" and studio.blueprint.body.pattern == "speckles" and studio.blueprint.personality.temperament == "careful moon-gazer" and studio.blueprint.body.proportions.width > 1.0, "material, markings, personality and proportions update in the reviewed canonical draft")
	await _save_visual("imagination-studio-material-preview.png", studio.renderer)
	studio.renderer.orbit(Vector2(38.0, -16.0))
	studio.renderer.zoom(-0.55)
	await process_frame
	await _save_window_visual("imagination-studio-edit-camera.png")
	studio.renderer.set_wireframe(true)
	await process_frame
	await _save_window_visual("imagination-studio-wireframe.png")
	studio.renderer.set_wireframe(false)
	studio.renderer.zoom(0.55)
	studio.renderer.orbit(Vector2(-38.0, 16.0))
	await process_frame
	var updated_forge_projection: Dictionary = studio.forge_preview.get("blueprint")
	var updated_forge_properties: Dictionary = updated_forge_projection.get("properties", {})
	var forge_anatomy: Dictionary = JSON.parse_string(str(updated_forge_properties.get("anatomy", "{}")))
	check(int(forge_anatomy.get("limbs", -1)) == original_limb_count + 1, "manual anatomy edit synchronizes into the existing Forge blueprint projection")
	var projected_appendages_json := ""
	var projected_appendage_chunks := int(updated_forge_properties.get("anatomy_appendage_chunks", "0"))
	for chunk_index in range(projected_appendage_chunks):
		projected_appendages_json += str(updated_forge_properties.get("anatomy_appendages_%02d" % chunk_index, ""))
	var projected_appendages: Variant = JSON.parse_string(projected_appendages_json)
	if typeof(projected_appendages) == TYPE_ARRAY:
		for projected_appendage in projected_appendages:
			if typeof(projected_appendage) == TYPE_DICTIONARY and typeof(projected_appendage.get("count")) == TYPE_FLOAT and floorf(float(projected_appendage.count)) == float(projected_appendage.count):
				projected_appendage.count = int(projected_appendage.count)
	check(projected_appendages == studio.blueprint.body.anatomy.appendages, "Forge projection retains every structured custom attachment without truncation (actual=%s; expected=%s)" % [JSON.stringify(projected_appendages), JSON.stringify(studio.blueprint.body.anatomy.appendages)])
	studio._undo()
	check(studio.blueprint.personality.temperament != "careful moon-gazer" and int(studio.blueprint.body.anatomy.limbs) == original_limb_count + 1, "studio undo reverses the personality/material edit while retaining the prior anatomy edit")
	await process_frame
	await _save_window_visual("imagination-studio-undo.png")
	studio._undo()
	check(int(studio.blueprint.body.anatomy.limbs) == original_limb_count, "studio undo restores the prior anatomy blueprint")
	studio._redo()
	check(int(studio.blueprint.body.anatomy.limbs) == original_limb_count + 1, "studio redo replays the accepted anatomy edit")
	studio._redo()
	check(studio.blueprint.personality.temperament == "careful moon-gazer", "studio redo restores the reviewed personality revision")
	await process_frame
	await _save_window_visual("imagination-studio-redo.png")
	studio.draft_prompt = prompt
	studio.prompt_input.text = prompt
	studio._save_draft()
	check(studio.draft_revision > 0, "studio save action persists a recoverable draft snapshot")
	var saved_draft_revision := studio.draft_revision
	studio.approval_handler = Callable(self, "_reject_approval")
	studio._approve()
	check(studio.draft_revision == saved_draft_revision and studio.status_label.text.contains("Draft is still available"), "failed explicit approval leaves the private draft revision unchanged")
	_save_visual("imagination-live-studio.png", studio.renderer)
	studio.queue_free()
	await process_frame
	renderer.dispose()
	await process_frame

	# Permanent creation integration uses isolated Forge/Life/Environment stores.
	var data_root := "user://m5_2_3_app_" + Blueprint.uuid()
	# Use the actual full-rect application scene, not a zero-sized Control created
	# directly under SceneTree.root. The latter clips/crops the life viewport in
	# captured frames and can leave UPDATE_WHEN_VISIBLE SubViewports dormant.
	var app_scene: PackedScene = load("res://scenes/main.tscn")
	var app: MainApp = app_scene.instantiate() as MainApp
	app.repo = Repository.new(data_root.path_join("forge"), data_root.path_join("life"), data_root.path_join("habitats"), data_root.path_join("assets"))
	root.add_child(app)
	await process_frame
	await _save_window_visual("app-home.png")
	app._navigate("imagination")
	await process_frame
	await _save_window_visual("app-imagination-studio.png")
	var approved_source: Dictionary = changed.duplicate(true)
	approved_source.creation = {"method": "local_rule_parser_v1", "model_used": false}
	var approved: Dictionary = app._approve_imagination_creature(approved_source, "", "", 0)
	check(approved.get("error", "").is_empty(), "owner approval commits canonical blueprint, Forge projection, Life Core and a habitat")
	if approved.get("error", "").is_empty():
		var stable_id := str(approved.creature_id)
		check(stable_id != str(approved_source.id) and Blueprint.valid_id(stable_id), "owner approval assigns a new permanent stable creature identity")
		var canonical: Dictionary = CreatureCatalog.load_creature(stable_id)
		var life: Dictionary = app.repo.get_life_profile(stable_id)
		var forge: Dictionary = app.repo.load_creature(stable_id)
		var environment: Dictionary = app.repo.environments.load_latest(str(approved.habitat_id))
		check(canonical.get("error", "").is_empty() and canonical.blueprint.id == stable_id, "approved canonical blueprint survives application-style archive reload")
		check(life.get("error", "").is_empty() and life.profile.creature_id == stable_id and life.profile.identity.attributes.get("temperament") == "calm guardian", "approved personality initializes the matching Life Core identity")
		check(forge.get("error", "").is_empty() and forge.blueprint.id == stable_id, "approved identity uses the existing synchronized Forge collection")
		check(environment.get("error", "").is_empty() and environment.environment.placements.any(func(placement: Dictionary) -> bool: return str(placement.creature_id) == stable_id), "approved creature has a persistent initial habitat placement")
		app._navigate("life")
		await process_frame
		await process_frame
		var life_scroll := app.pages["life"].get_parent().get_parent() as ScrollContainer
		life_scroll.ensure_control_visible(app.life_renderer.container)
		for _frame in range(4):
			await process_frame
			# Headless runs have no actual framebuffer/post-draw signal.
			if DisplayServer.get_name().to_lower() != "headless":
				await RenderingServer.frame_post_draw
		_verify_life_projection(app, stable_id, str(approved.habitat_id))
		check(app.size.x >= root.size.x - 1.0 and app.size.y >= root.size.y - 1.0 and app.position.distance_to(Vector2.ZERO) < 1.0, "actual main scene covers the entire captured window rather than a zero-sized or offset Control")
		await _save_window_visual("approved-creature-life-habitat.png")
		if app.life_renderer != null:
			await _save_visual("approved-creature-life-preview.png", app.life_renderer)
		var second_habitat: Dictionary = app.repo.create_environment("Refinement habitat")
		var moved: Dictionary = app._approve_imagination_creature(canonical.blueprint, str(second_habitat.environment.id), stable_id, int(canonical.revision))
		var old_habitat_after_move: Dictionary = app.repo.environments.load_latest(str(approved.habitat_id))
		var new_habitat_after_move: Dictionary = app.repo.environments.load_latest(str(second_habitat.environment.id))
		var life_after_move: Dictionary = app.repo.get_life_profile(stable_id)
		check(moved.get("error", "").is_empty() and old_habitat_after_move.environment.placements.all(func(placement: Dictionary) -> bool: return str(placement.creature_id) != stable_id) and new_habitat_after_move.environment.placements.any(func(placement: Dictionary) -> bool: return str(placement.creature_id) == stable_id) and life_after_move.profile.simulation.environment_id == str(second_habitat.environment.id), "approved habitat move removes the old placement and persists the new Life Core location")
		var canonical_after_move: Dictionary = CreatureCatalog.load_creature(stable_id)
		var revised: Dictionary = canonical_after_move.blueprint.duplicate(true)
		revised.personality.temperament = "quiet explorer"
		revised.personality.traits = ["independent", "curious"]
		revised.appearance_version += 1
		var revision_result: Dictionary = app._approve_imagination_creature(revised, str(second_habitat.environment.id), stable_id, int(canonical_after_move.revision))
		var after_revision: Dictionary = CreatureCatalog.load_creature(stable_id)
		check(revision_result.get("error", "").is_empty() and after_revision.blueprint.id == stable_id and after_revision.blueprint.personality.temperament == "quiet explorer", "approved revision changes personality without recreating creature identity")
		var stale_approval: Dictionary = app._approve_imagination_creature(canonical.blueprint, str(approved.habitat_id), stable_id, int(canonical.revision))
		var after_stale: Dictionary = CreatureCatalog.load_creature(stable_id)
		check(not str(stale_approval.get("error", "")).is_empty() and after_stale.blueprint.personality.temperament == "quiet explorer", "stale approval is rejected without overwriting the permanent creature")

		# Faults are injected only into the UUID-scoped disposable repository
		# and the test user's typed catalog; no owner data or artifacts are touched.
		var retry: Dictionary = app._approve_imagination_creature(after_stale.blueprint, str(second_habitat.environment.id), stable_id, int(after_stale.revision))
		var retry_unchanged: Dictionary = app._approve_imagination_creature(after_stale.blueprint, str(second_habitat.environment.id), stable_id, int(after_stale.revision))
		var retry_typed: Dictionary = CreatureCatalog.load_creature(stable_id)
		var retry_habitat: Dictionary = app.repo.environments.load_latest(str(second_habitat.environment.id))
		check(retry.get("error", "").is_empty() and not retry_unchanged.get("error", "").is_empty() and retry_typed.blueprint.id == stable_id and retry_habitat.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == stable_id).size() == 1, "duplicate approval with stale revision is refused; retry with current revision has one permanent ID and placement")

		var old_habitat_id := str(second_habitat.environment.id)
		var old_lock := ProjectSettings.globalize_path(app.repo.environments.directory.path_join(old_habitat_id).path_join(".save-lock"))
		var old_lock_created := DirAccess.make_dir_absolute(old_lock)
		var move_blocked: Dictionary = app._approve_imagination_creature(retry_typed.blueprint, str(approved.habitat_id), stable_id, int(retry_typed.revision)) if old_lock_created == OK else {"error": "lock setup failed"}
		if old_lock_created == OK:
			DirAccess.remove_absolute(old_lock)
		var old_after_failure: Dictionary = app.repo.environments.load_latest(old_habitat_id)
		var target_after_failure: Dictionary = app.repo.environments.load_latest(str(approved.habitat_id))
		var life_after_detach_failure: Dictionary = app.repo.get_life_profile(stable_id)
		var typed_after_detach_failure: Dictionary = CreatureCatalog.load_creature(stable_id)
		check(old_lock_created == OK and str(move_blocked.get("error", "")).begins_with("Old habitat detach failed") and old_after_failure.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == stable_id).size() == 1 and target_after_failure.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == stable_id).is_empty() and str(life_after_detach_failure.profile.simulation.environment_id) == old_habitat_id and typed_after_detach_failure.blueprint.body == retry_typed.blueprint.body, "injected old-habitat detach failure restores target, old placement, profile and saved anatomy")

		var life_lock := ProjectSettings.globalize_path(app.repo.life.directory.path_join(stable_id).path_join(".save-lock"))
		var life_lock_created := DirAccess.make_dir_absolute(life_lock)
		var life_blocked: Dictionary = app._approve_imagination_creature(typed_after_detach_failure.blueprint, old_habitat_id, stable_id, int(typed_after_detach_failure.revision)) if life_lock_created == OK else {"error": "lock setup failed"}
		if life_lock_created == OK:
			DirAccess.remove_absolute(life_lock)
		var typed_after_life_failure: Dictionary = CreatureCatalog.load_creature(stable_id)
		var life_after_life_failure: Dictionary = app.repo.get_life_profile(stable_id)
		var habitat_after_life_failure: Dictionary = app.repo.environments.load_latest(old_habitat_id)
		check(life_lock_created == OK and str(life_blocked.get("error", "")).begins_with("Life Core state failed") and typed_after_life_failure.blueprint.body == retry_typed.blueprint.body and str(life_after_life_failure.profile.simulation.environment_id) == old_habitat_id and habitat_after_life_failure.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == stable_id).size() == 1, "injected Life Core persistence failure compensates typed/Forge/habitat writes without losing the creature")
		var archive_cleanup := CreatureCatalog.delete_creature(stable_id, true)
		check(archive_cleanup.is_empty(), "test cleanup removes its isolated approved typed archive with owner confirmation")

		# Disposable cross-store compensation fixture: force target habitat save
		# to fail only after Forge and typed-catalog writes have been attempted.
		var failure_habitat: Dictionary = app.repo.create_environment("Injected approval failure habitat")
		var failure_habitat_id := str(failure_habitat.get("environment", {}).get("id", ""))
		var failure_lock_path: String = app.repo.environments.directory.path_join(failure_habitat_id).path_join(".save-lock")
		var failure_lock_absolute: String = ProjectSettings.globalize_path(failure_lock_path)
		var failure_lock_result := DirAccess.make_dir_absolute(failure_lock_absolute)
		var forge_ids_before := PackedStringArray()
		for entry in app.repo.list_creatures():
			forge_ids_before.append(str(entry.get("id", "")))
		var catalog_before: Dictionary = CreatureCatalog.load_catalog()
		var catalog_ids_before := PackedStringArray()
		for entry in catalog_before.get("creatures", []):
			catalog_ids_before.append(str(entry.get("id", "")))
		var failed_approval := app._approve_imagination_creature(approved_source, failure_habitat_id, "", 0)
		var forge_ids_after := PackedStringArray()
		for entry in app.repo.list_creatures():
			forge_ids_after.append(str(entry.get("id", "")))
		var catalog_after: Dictionary = CreatureCatalog.load_catalog()
		var catalog_ids_after := PackedStringArray()
		for entry in catalog_after.get("creatures", []):
			catalog_ids_after.append(str(entry.get("id", "")))
		var failure_habitat_after: Dictionary = app.repo.environments.load_latest(failure_habitat_id)
		check(failure_lock_result == OK and not str(failed_approval.get("error", "")).is_empty() and forge_ids_after == forge_ids_before and catalog_ids_after == catalog_ids_before and failure_habitat_after.get("environment", {}).get("placements", []).is_empty(),
			"injected habitat write failure compensates staged Forge and typed-catalog creation without placement")
		DirAccess.remove_absolute(failure_lock_absolute)

		# The typed catalog snapshot is written before its catalog index. Block
		# only that final index temp path, after Forge save, and check compensation.
		var typed_lock := ProjectSettings.globalize_path(CreatureCatalog.CATALOG + ".tmp")
		var typed_lock_created := DirAccess.make_dir_absolute(typed_lock)
		var forge_before_typed := PackedStringArray()
		for entry in app.repo.list_creatures():
			forge_before_typed.append(str(entry.id))
		var catalog_before_typed: Dictionary = CreatureCatalog.load_catalog()
		var typed_blocked: Dictionary = app._approve_imagination_creature(approved_source, failure_habitat_id, "", 0) if typed_lock_created == OK else {"error": "lock setup failed"}
		if typed_lock_created == OK:
			DirAccess.remove_absolute(typed_lock)
		var forge_after_typed := PackedStringArray()
		for entry in app.repo.list_creatures():
			forge_after_typed.append(str(entry.id))
		var catalog_after_typed: Dictionary = CreatureCatalog.load_catalog()
		var habitat_after_typed: Dictionary = app.repo.environments.load_latest(failure_habitat_id)
		check(typed_lock_created == OK and str(typed_blocked.get("error", "")).begins_with("Canonical blueprint was not saved") and forge_before_typed == forge_after_typed and catalog_before_typed.get("creatures", []) == catalog_after_typed.get("creatures", []) and habitat_after_typed.environment.placements.is_empty(), "injected typed-catalog index failure after Forge save leaves no new collection record or orphan placement")
	app.queue_free()
	await process_frame


func _verify_life_projection(app: MainApp, expected_id: String, expected_habitat_id: String) -> void:
	var renderer: RefCounted = app.life_renderer
	var typed: Dictionary = CreatureCatalog.load_creature(expected_id)
	var life: Dictionary = app.repo.get_life_profile(expected_id)
	var habitat: Dictionary = app.repo.environments.load_latest(expected_habitat_id)
	var selected_id := str(app.life_select.get_item_metadata(app.life_select.selected)) if app.life_select.selected >= 0 else ""
	var generated := renderer.scene_root.get_node_or_null("OrbitPivot/GeneratedCreature") as Node3D if renderer.scene_root != null else null
	var node_surfaces := 0
	var all_meshes_active: bool = not renderer.mesh_nodes.is_empty()
	var all_meshes_visible: bool = not renderer.mesh_nodes.is_empty()
	var all_layers_visible: bool = not renderer.mesh_nodes.is_empty()
	var fits_camera: bool = not renderer.mesh_nodes.is_empty()
	var body_node: MeshInstance3D
	for node in renderer.mesh_nodes:
		if not is_instance_valid(node):
			all_meshes_active = false
			all_meshes_visible = false
			continue
		all_meshes_active = all_meshes_active and node.is_inside_tree() and node.mesh != null and node.mesh.get_surface_count() > 0
		all_meshes_visible = all_meshes_visible and node.is_visible_in_tree()
		all_layers_visible = all_layers_visible and (node.layers & renderer.camera.cull_mask) != 0
		node_surfaces += node.mesh.get_surface_count() if node.mesh != null else 0
		if str(node.get_meta("component_name", "")) == "Body":
			body_node = node
		if node.mesh == null or renderer.camera == null or not node.is_inside_tree():
			fits_camera = false
			continue
		var bounds: AABB = node.get_aabb()
		for corner_index in range(8):
			var local_point := bounds.position + Vector3(
				bounds.size.x if (corner_index & 1) != 0 else 0.0,
				bounds.size.y if (corner_index & 2) != 0 else 0.0,
				bounds.size.z if (corner_index & 4) != 0 else 0.0
			)
			var world_point: Vector3 = node.global_transform * local_point
			var projected: Vector2 = renderer.camera.unproject_position(world_point)
			var viewport_rect := Rect2(Vector2.ZERO, Vector2(renderer.viewport.size))
			if renderer.camera.is_position_behind(world_point) or not viewport_rect.has_point(projected):
				fits_camera = false
	var image: Image = renderer.viewport.get_texture().get_image() if renderer.viewport != null and DisplayServer.get_name().to_lower() != "headless" else null
	var body_pixel_lit := false
	var body_center := Vector2.ZERO
	if image != null and not image.is_empty() and is_instance_valid(body_node):
		body_center = renderer.camera.unproject_position(body_node.global_position)
		var sx := clampi(roundi(body_center.x), 0, image.get_width() - 1)
		var sy := clampi(roundi(body_center.y), 0, image.get_height() - 1)
		var sample := image.get_pixel(sx, sy)
		body_pixel_lit = maxf(sample.r, maxf(sample.g, sample.b)) > 0.14
	var placement_count := 0
	if habitat.get("error", "").is_empty():
		placement_count = habitat.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == expected_id).size()
	var diagnostics := {
		"expected_id": expected_id, "selected_id": selected_id,
		"typed_id": str(typed.get("blueprint", {}).get("id", "")),
		"profile_id": str(life.get("profile", {}).get("creature_id", "")),
		"life_blueprint_id": str(app.life_blueprint.get("id", "")),
		"habitat_id": expected_habitat_id, "renderer_habitat_id": renderer._habitat_id,
		"placement_count": placement_count, "parts": renderer.mesh_nodes.size(),
		"surfaces": node_surfaces, "all_meshes_active": all_meshes_active,
		"all_meshes_visible": all_meshes_visible, "all_layers_visible": all_layers_visible,
		"camera_current": renderer.camera.current if renderer.camera != null else false,
		"camera_position": renderer.camera.global_position if renderer.camera != null else Vector3.ZERO,
		"viewport_size": renderer.viewport.size if renderer.viewport != null else Vector2i.ZERO,
		"container_size": renderer.container.size if renderer.container != null else Vector2.ZERO,
		"container_visible": renderer.container.is_visible_in_tree() if renderer.container != null else false,
		"viewport_update_mode": renderer.viewport.render_target_update_mode if renderer.viewport != null else -1,
		"fits_camera": fits_camera, "body_center": body_center,
		"body_pixel_lit": body_pixel_lit,
		"image_size": image.get_size() if image != null else Vector2i.ZERO,
	}
	print("M5.2.3 LIFE RENDER TRACE: " + JSON.stringify(diagnostics))
	check(selected_id == expected_id and str(typed.get("blueprint", {}).get("id", "")) == expected_id and str(life.get("profile", {}).get("creature_id", "")) == expected_id and str(app.life_blueprint.get("id", "")) == expected_id, "Life Core selector, profile, typed archive and active blueprint all use the approved creature ID")
	check(placement_count == 1 and renderer._habitat_id == expected_habitat_id, "Life Core habitat loads the matching single persistent placement")
	check(generated != null and str(generated.get_meta("creature_id", "")) == expected_id, "active 3D scene contains the generated creature for the approved identity")
	check(all_meshes_active and all_meshes_visible and all_layers_visible and node_surfaces >= renderer.mesh_nodes.size(), "all approved anatomy meshes have surfaces, are attached/visible, and intersect the active camera cull mask")
	check(renderer.viewport != null and renderer.viewport.size.x > 0 and renderer.viewport.size.y > 0 and renderer.viewport.render_target_update_mode != SubViewport.UPDATE_DISABLED and renderer.container.is_visible_in_tree() and renderer.container.size.x > 0 and renderer.container.size.y > 0, "visible Life Core SubViewport has valid dimensions and an enabled update mode (container stretch may select ALWAYS)")
	check(renderer.camera != null and renderer.camera.current and fits_camera, "active habitat camera frames every mesh bound without clipping")
	if DisplayServer.get_name().to_lower() != "headless":
		check(body_pixel_lit, "SubViewport framebuffer contains lit pixels at the actual creature body position")


func _capture_approval(candidate: Dictionary, _habitat_id: String, existing_id: String, _revision: int) -> Dictionary:
	captured_approval = candidate.duplicate(true)
	return {"error": "", "creature_id": existing_id if not existing_id.is_empty() else Blueprint.uuid(), "blueprint_revision": 1}


func _reject_approval(_candidate: Dictionary, _habitat_id: String, _existing_id: String, _revision: int) -> Dictionary:
	return {"error": "injected approval failure"}


func _save_window_visual(filename: String) -> void:
	var output_dir := OS.get_environment("BEAN_VISUAL_EVIDENCE_DIR")
	if output_dir.is_empty():
		return
	if DisplayServer.get_name().to_lower() == "headless":
		print("WINDOW VISUAL EVIDENCE SKIPPED: headless display for %s." % filename)
		return
	DirAccess.make_dir_recursive_absolute(output_dir)
	await RenderingServer.frame_post_draw
	var image: Image = root.get_texture().get_image()
	if image == null or image.is_empty():
		check(false, "graphical root viewport image captured for " + filename)
		return
	var path := output_dir.path_join(filename)
	var error := image.save_png(path)
	check(error == OK and FileAccess.get_file_as_bytes(path).size() > 1024, "non-empty actual Godot application frame saved: " + filename)
	print("WINDOW VISUAL EVIDENCE: %s · %dx%d · %d bytes" % [filename, image.get_width(), image.get_height(), FileAccess.get_file_as_bytes(path).size()])


func _save_visual(filename: String, renderer: RefCounted) -> void:
	var output_dir := OS.get_environment("BEAN_VISUAL_EVIDENCE_DIR")
	if output_dir.is_empty() or renderer == null or renderer.viewport == null:
		return
	DirAccess.make_dir_recursive_absolute(output_dir)
	if DisplayServer.get_name().to_lower() == "headless":
		print("VISUAL EVIDENCE SKIPPED: the official headless renderer exposes no engine-rendered framebuffer for %s." % filename)
		return
	var viewport_texture: ViewportTexture = renderer.viewport.get_texture()
	if viewport_texture == null:
		print("VISUAL EVIDENCE SKIPPED: viewport texture unavailable for %s." % filename)
		return
	var image: Image = viewport_texture.get_image()
	if image != null and not image.is_empty():
		image.save_png(output_dir.path_join(filename))
