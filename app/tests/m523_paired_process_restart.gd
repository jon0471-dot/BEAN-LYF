extends SceneTree
## Disposable, multi-process M5.2.3 draft + approval recovery acceptance.
const MainApp = preload("res://scripts/main.gd")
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
	app = MainApp.new()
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
		manifest["approved_draft_revision"] = int(studio.draft_revision)
		var approved_history: Dictionary = app.imagination_draft_store.load_history(draft_id)
		manifest["approved_draft_history_count"] = approved_history.get("history", []).size()
		check(_write_manifest(manifest), "permanent identity and habitat reference persisted for next process boundary")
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
	manifest["final_verified"] = true
	manifest["final_identity"] = creature_id
	check(_write_manifest(manifest), "final restart verification recorded")
