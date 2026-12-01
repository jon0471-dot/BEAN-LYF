extends SceneTree
## Disposable, multi-process M5.2.3 draft + approval recovery acceptance.
const MainApp = preload("res://scripts/main.gd")
const MainScene = preload("res://scenes/main.tscn")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const CreatureCatalog = preload("res://scripts/creature/creature_catalog.gd")

var failures := 0
var app

func _initialize() -> void:
	await _run_phase(OS.get_environment("M523_RESTART_PHASE"))
	print("M5.2.3 PAIRED PROCESS RESTART %s: %d failure(s)" % [OS.get_environment("M523_RESTART_PHASE"), failures])
	quit(1 if failures > 0 else 0)

func check(condition: bool, label: String) -> void:
	if condition:
		print("PASS: " + label)
	else:
		failures += 1
		push_error("FAIL: " + label)

func _read_manifest() -> Dictionary:
	var path := OS.get_environment("M523_RESTART_MANIFEST")
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"error": "acceptance manifest unavailable"}
	var value: Variant = JSON.parse_string(file.get_as_text())
	file.close()
	return value if typeof(value) == TYPE_DICTIONARY else {"error": "acceptance manifest is malformed"}

func _write_manifest(value: Dictionary) -> bool:
	var file := FileAccess.open(OS.get_environment("M523_RESTART_MANIFEST"), FileAccess.WRITE)
	if file == null:
		return false
	file.store_string(JSON.stringify(value, "  "))
	file.flush()
	var result := file.get_error()
	file.close()
	return result == OK

func _start_app() -> void:
	# Instantiate the same full-rect root scene used by the shipped application;
	# constructing MainApp.new() directly left its Control at 0x0 in GUI evidence.
	app = MainScene.instantiate() as MainApp
	root.add_child(app)
	await process_frame
	await process_frame
	app._navigate("imagination")
	await process_frame

func _client_status() -> Dictionary:
	var connected: Dictionary = await app.creature_brain_client.connect_local()
	if not connected.get("ok", false):
		return {"error": str(connected.get("error", "local Python service connection failed"))}
	var response: Dictionary = await app.creature_brain_client.rpc_client._rpc("riishe.status", {})
	return {"connected": app.creature_brain_client.rpc_client.is_connected_local(), "response": response}

func _verify_restart_life_visual(creature_id: String, habitat_id: String, archived_blueprint: Dictionary, phase_label: String) -> void:
	app._navigate("life")
	for _frame in range(3):
		await process_frame
	var scroll := app.pages["life"].get_parent().get_parent() as ScrollContainer
	scroll.ensure_control_visible(app.life_renderer.container)
	for _frame in range(5):
		await process_frame
		await RenderingServer.frame_post_draw
	var renderer = app.life_renderer
	var typed: Dictionary = CreatureCatalog.load_creature(creature_id)
	var profile: Dictionary = app.repo.get_life_profile(creature_id)
	var habitat: Dictionary = app.repo.environments.load_latest(habitat_id)
	var selected_id := str(app.life_select.get_item_metadata(app.life_select.selected)) if app.life_select.selected >= 0 else ""
	var generated := renderer.scene_root.get_node_or_null("OrbitPivot/GeneratedCreature") as Node3D
	var placement_count: int = habitat.get("environment", {}).get("placements", []).filter(func(row: Dictionary) -> bool: return str(row.creature_id) == creature_id).size() if habitat.get("error", "").is_empty() else 0
	var surfaces := 0
	var meshes_active: bool = not renderer.mesh_nodes.is_empty()
	var meshes_visible: bool = not renderer.mesh_nodes.is_empty()
	var layers_visible: bool = not renderer.mesh_nodes.is_empty()
	var fits_camera: bool = not renderer.mesh_nodes.is_empty()
	for mesh_node in renderer.mesh_nodes:
		meshes_active = meshes_active and is_instance_valid(mesh_node) and mesh_node.is_inside_tree() and mesh_node.mesh != null and mesh_node.mesh.get_surface_count() > 0
		if not is_instance_valid(mesh_node) or mesh_node.mesh == null:
			meshes_visible = false
			layers_visible = false
			fits_camera = false
			continue
		meshes_visible = meshes_visible and mesh_node.is_visible_in_tree()
		layers_visible = layers_visible and (mesh_node.layers & renderer.camera.cull_mask) != 0
		surfaces += mesh_node.mesh.get_surface_count()
		var aabb: AABB = mesh_node.get_aabb()
		for corner_index in range(8):
			var local_point := aabb.position + Vector3(
				aabb.size.x if (corner_index & 1) != 0 else 0.0,
				aabb.size.y if (corner_index & 2) != 0 else 0.0,
				aabb.size.z if (corner_index & 4) != 0 else 0.0
			)
			var world_point: Vector3 = mesh_node.global_transform * local_point
			var projected: Vector2 = renderer.camera.unproject_position(world_point)
			if renderer.camera.is_position_behind(world_point) or not Rect2(Vector2.ZERO, Vector2(renderer.viewport.size)).has_point(projected):
				fits_camera = false
	var body_node: MeshInstance3D
	for mesh_node in renderer.mesh_nodes:
		if str(mesh_node.get_meta("component_name", "")) == "Body":
			body_node = mesh_node
	var texture_image: Image = renderer.viewport.get_texture().get_image()
	var body_pixel_lit := false
	var body_center := Vector2.ZERO
	if is_instance_valid(body_node) and not texture_image.is_empty():
		body_center = renderer.camera.unproject_position(body_node.global_position)
		var sample := texture_image.get_pixel(clampi(roundi(body_center.x), 0, texture_image.get_width() - 1), clampi(roundi(body_center.y), 0, texture_image.get_height() - 1))
		body_pixel_lit = maxf(sample.r, maxf(sample.g, sample.b)) > 0.14
	var trace := {
		"creature_id": creature_id, "selected_id": selected_id,
		"typed_id": str(typed.get("blueprint", {}).get("id", "")),
		"profile_id": str(profile.get("profile", {}).get("creature_id", "")),
		"appearance_version": int(app.life_blueprint.get("appearance_version", -1)),
		"plan": str(app.life_blueprint.get("body", {}).get("plan", "")),
		"material": str(app.life_blueprint.get("body", {}).get("material", "")),
		"parts": renderer.mesh_nodes.size(), "surfaces": surfaces,
		"meshes_active": meshes_active, "meshes_visible": meshes_visible,
		"layers_visible": layers_visible, "fits_camera": fits_camera,
		"camera_current": renderer.camera.current,
		"camera_position": renderer.camera.global_position,
		"container_visible": renderer.container.is_visible_in_tree(),
		"container_size": renderer.container.size,
		"viewport_size": renderer.viewport.size,
		"body_center": body_center, "body_pixel_lit": body_pixel_lit,
		"placement_count": placement_count, "renderer_habitat_id": renderer._habitat_id,
	}
	print("M5.2.3 RESTART LIFE RENDER TRACE: " + JSON.stringify(trace))
	check(selected_id == creature_id and str(typed.get("blueprint", {}).get("id", "")) == creature_id and str(profile.get("profile", {}).get("creature_id", "")) == creature_id and str(app.life_blueprint.get("id", "")) == creature_id, "restarted Life Core selects and loads the same typed creature, profile and identity")
	check(app.life_blueprint.get("body", {}) == archived_blueprint.get("body", {}) and app.life_blueprint.get("personality", {}) == archived_blueprint.get("personality", {}) and app.life_blueprint.get("behavior", {}) == archived_blueprint.get("behavior", {}), "active Life Core renderer receives the byte-verified canonical appearance after process restart")
	check(placement_count == 1 and renderer._habitat_id == habitat_id, "restarted 3D habitat matches the permanent placement ID exactly once")
	check(generated != null and str(generated.get_meta("creature_id", "")) == creature_id and meshes_active and meshes_visible and layers_visible and surfaces >= renderer.mesh_nodes.size(), "restarted scene attaches real visible mesh surfaces on camera-visible layers")
	check(renderer.camera.current and fits_camera and renderer.container.is_visible_in_tree() and renderer.container.size.x > 0 and renderer.container.size.y > 0 and renderer.viewport.size.x > 0 and renderer.viewport.size.y > 0, "restarted viewport is visible and the habitat camera fits every mesh bound")
	check(body_pixel_lit, "restarted SubViewport framebuffer has lit pixels at the saved creature body")
	var evidence_dir := OS.get_environment("M523_RESTART_EVIDENCE_DIR")
	var window_image: Image = root.get_texture().get_image()
	var preview_image: Image = renderer.viewport.get_texture().get_image()
	var window_path := evidence_dir.path_join("approved-creature-life-habitat-%s.png" % phase_label)
	var preview_path := evidence_dir.path_join("approved-creature-life-preview-%s.png" % phase_label)
	check(window_image.get_width() == root.get_viewport().size.x and window_image.get_height() == root.get_viewport().size.y, "restart screenshot captures the complete application viewport without cropping")
	check(window_image.save_png(window_path) == OK and preview_image.save_png(preview_path) == OK, "full-window and native SubViewport restart screenshots are saved")


func _run_phase(phase: String) -> void:
	if phase not in ["prepare", "recover-and-approve", "verify-after-second-restart"]:
		check(false, "known restart phase requested")
		return
	await _start_app()
	var studio = app.pages["imagination"]
	var service_status: Dictionary = await _client_status()
	check(service_status.get("connected", false) and service_status.get("response", {}).has("available"), "Godot GUI process authenticates to and queries the live Python service")
	if phase == "prepare":
		var prompt := "MIRA is a medium aquatic segmented creature with two heads, four clustered expressive eyes, six tentacles, turquoise and coral speckled markings, a curious and protective personality, nocturnal habits, and a preference for nectar."
		studio.prompt_input.text = prompt
		studio._interpret_prompt()
		studio.updating = true
		studio.count_controls.fins.value = 3.0
		studio.count_controls.limbs.value = 4.0
		studio.temperament_input.text = "deliberate caretaker"
		studio.traits_input.text = "curious, protective"
		studio.material_select.select(2)
		studio.pattern_select.select(3)
		studio.body_color.color = Color("#3eb9a7")
		studio.updating = false
		studio._structured_change(null, "text")
		studio._save_draft()
		await process_frame
		var history: Dictionary = app.imagination_draft_store.load_history(studio.draft_id)
		check(studio.draft_revision >= 2 and history.get("history", []).size() >= 2, "unfinished draft and anatomy revision are durably saved with history")
		check(studio.blueprint.body.plan == "aquatic" and int(studio.blueprint.body.anatomy.heads) == 2 and int(studio.blueprint.body.anatomy.fins) == 3 and studio.blueprint.personality.temperament == "deliberate caretaker", "prepared draft retains distinctive anatomy and personality")
		var manifest := {
			"draft_id": studio.draft_id,
			"draft_revision": studio.draft_revision,
			"draft_history_count": history.get("history", []).size(),
			"blueprint_id": str(studio.blueprint.id),
			"expected_heads": int(studio.blueprint.body.anatomy.heads),
			"expected_fins": int(studio.blueprint.body.anatomy.fins),
			"expected_limbs": int(studio.blueprint.body.anatomy.limbs),
			"expected_temperament": str(studio.blueprint.personality.temperament),
			"expected_pattern": str(studio.blueprint.body.pattern),
		}
		check(_write_manifest(manifest), "restart identity manifest persisted outside the repository")
		return

	var manifest: Dictionary = _read_manifest()
	check(not manifest.has("error"), "manifest from the prior Godot process is readable")
	if manifest.has("error"):
		return
	var draft_id := str(manifest.draft_id)
	var expected_draft_revision := int(manifest.draft_revision)
	var expected_history_count := int(manifest.draft_history_count)
	var expected_blueprint_id := str(manifest.blueprint_id)
	if phase == "verify-after-second-restart":
		expected_draft_revision = int(manifest.approved_draft_revision)
		expected_history_count = int(manifest.approved_draft_history_count)
		expected_blueprint_id = str(manifest.creature_id)
	var loaded: Dictionary = app.imagination_draft_store.load_latest(draft_id)
	check(loaded.get("error", "").is_empty(), "same private draft ID recovers after a full Godot process restart")
	if not loaded.get("error", "").is_empty():
		return
	var snapshot: Dictionary = loaded.snapshot
	var recovered_blueprint: Dictionary = snapshot.blueprint
	var history: Dictionary = app.imagination_draft_store.load_history(draft_id)
	check(int(snapshot.revision) == expected_draft_revision and history.get("history", []).size() == expected_history_count, "draft revision and history survive process restart without duplication")
	check(str(recovered_blueprint.id) == expected_blueprint_id and int(recovered_blueprint.body.anatomy.heads) == int(manifest.expected_heads) and int(recovered_blueprint.body.anatomy.fins) == int(manifest.expected_fins) and int(recovered_blueprint.body.anatomy.limbs) == int(manifest.expected_limbs), "blueprint identity and anatomy recover exactly")
	check(str(recovered_blueprint.personality.temperament) == str(manifest.expected_temperament) and str(recovered_blueprint.body.pattern) == str(manifest.expected_pattern), "personality and markings recover exactly")
	studio._refresh_saved_lists()
	var draft_option := -1
	for index in range(studio.draft_select.item_count):
		if str(studio.draft_select.get_item_metadata(index)) == draft_id:
			draft_option = index
			break
	check(draft_option > 0, "restarted Studio lists the recovered draft identity")
	if draft_option > 0:
		studio._load_draft_selected(draft_option)
		await process_frame
		check(studio.draft_id == draft_id and studio.blueprint.body.plan == "aquatic" and studio.renderer.mesh_nodes.size() > 0, "Studio reopens the same saved draft and rebuilds its 3D preview")
	var creature_id := ""
	var typed: Dictionary = {}
	var life: Dictionary = {}
	var habitat_id := ""
	var habitat: Dictionary = {}
	if phase == "recover-and-approve":
		studio._approve()
		await process_frame
		creature_id = str(studio.target_creature_id)
		check(Blueprint.valid_id(creature_id), "owner approval produces a permanent creature identity")
		if not Blueprint.valid_id(creature_id):
			return
		typed = CreatureCatalog.load_creature(creature_id)
		life = app.repo.get_life_profile(creature_id)
		habitat_id = str(life.get("profile", {}).get("simulation", {}).get("environment_id", ""))
		habitat = app.repo.environments.load_latest(habitat_id)
		check(typed.get("error", "").is_empty() and typed.blueprint.id == creature_id and int(typed.blueprint.body.anatomy.fins) == int(manifest.expected_fins), "approved typed blueprint preserves the draft anatomy")
		check(life.get("error", "").is_empty() and life.profile.identity.attributes.get("temperament", "") == str(manifest.expected_temperament), "approved Life Core profile retains reviewed personality")
		check(habitat.get("error", "").is_empty() and habitat.environment.placements.filter(func(row: Dictionary) -> bool: return str(row.creature_id) == creature_id).size() == 1, "approval creates exactly one persistent habitat placement")
		var brain: Dictionary = {}
		for attempt in range(16):
			brain = await app.creature_brain_client.brain_get(creature_id)
			if brain.get("status") == "success":
				break
			await create_timer(0.25).timeout
		check(brain.get("status") == "success" and brain.get("identity", {}).get("creature_id") == creature_id and int(brain.get("last_sequence", -1)) == 1, "approval outbox synchronizes exactly one durable snapshot to Python")
		manifest["creature_id"] = creature_id
		manifest["habitat_id"] = habitat_id
		manifest["approved_blueprint_revision"] = int(typed.revision)
		manifest["approved_life_revision"] = int(life.revision)
		# The canonical archive bytes are the authority: JSON manifest roundtrips
		# can normalize nested int/float values independently of typed migration.
		manifest["approved_archive_sha256"] = FileAccess.get_sha256(CreatureCatalog.ROOT.path_join(creature_id + ".json"))
		manifest["approved_draft_revision"] = int(studio.draft_revision)
		var approved_history: Dictionary = app.imagination_draft_store.load_history(draft_id)
		manifest["approved_draft_history_count"] = approved_history.get("history", []).size()
		check(_write_manifest(manifest), "permanent identity and habitat reference persisted for next process boundary")
		await _verify_restart_life_visual(creature_id, habitat_id, typed.blueprint, "before-restart")
		return

	creature_id = str(manifest.get("creature_id", ""))
	check(Blueprint.valid_id(creature_id), "approved creature identity survives both process shutdowns")
	if not Blueprint.valid_id(creature_id):
		return
	var canonical: Dictionary = CreatureCatalog.load_creature(creature_id)
	var life_profile: Dictionary = app.repo.get_life_profile(creature_id)
	habitat_id = str(manifest.get("habitat_id", ""))
	var habitat_after_restart: Dictionary = app.repo.environments.load_latest(habitat_id)
	var linked_draft: Dictionary = app.imagination_draft_store.find_by_creature_id(creature_id)
	check(canonical.get("error", "").is_empty() and canonical.blueprint.id == creature_id and int(canonical.revision) == int(manifest.approved_blueprint_revision), "approved canonical blueprint and revision persist across second restart")
	var archive_hash := FileAccess.get_sha256(CreatureCatalog.ROOT.path_join(creature_id + ".json"))
	check(canonical.get("error", "").is_empty() and not archive_hash.is_empty() and archive_hash == str(manifest.get("approved_archive_sha256", "")), "approved anatomy, materials, markings, personality and behavior survive byte-identical canonical archive reload")
	check(life_profile.get("error", "").is_empty() and life_profile.profile.creature_id == creature_id and str(life_profile.profile.identity.attributes.get("temperament", "")) == str(manifest.expected_temperament), "approved Life Core profile and personality persist across second restart")
	var placements: Array = habitat_after_restart.get("environment", {}).get("placements", []).filter(func(row: Dictionary) -> bool: return str(row.creature_id) == creature_id) if habitat_after_restart.get("error", "").is_empty() else []
	check(placements.size() == 1, "exactly one habitat placement survives the second restart")
	check(linked_draft.get("error", "").is_empty() and linked_draft.snapshot.draft_id == draft_id and int(linked_draft.snapshot.revision) == int(manifest.approved_draft_revision), "approved creature remains linked to the same draft and revision")
	var approved_history_final: Dictionary = app.imagination_draft_store.load_history(draft_id)
	var revisions: Array[int] = []
	var unique_revisions: Dictionary = {}
	for row in approved_history_final.get("history", []):
		var revision := int(row.revision)
		revisions.append(revision)
		unique_revisions[revision] = true
	check(revisions.size() == int(manifest.approved_draft_history_count) and revisions.size() == unique_revisions.size(), "approved draft history has no missing or duplicate revisions")
	var remote: Dictionary = await app.creature_brain_client.brain_get(creature_id)
	check(remote.get("status") == "success" and remote.get("identity", {}).get("creature_id") == creature_id and int(remote.get("last_sequence", -1)) == 1, "restarted Python service restores the same synchronized creature brain and sequence")
	await _verify_restart_life_visual(creature_id, habitat_id, canonical.get("blueprint", {}), "after-restart")
	manifest["final_verified"] = true
	manifest["final_identity"] = creature_id
	check(_write_manifest(manifest), "final restart verification recorded")
