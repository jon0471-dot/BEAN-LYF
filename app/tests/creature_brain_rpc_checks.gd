extends SceneTree
## Production Godot CreatureBrainClient against a live authenticated Python service.
const BrainClient = preload("res://scripts/ai/creature_brain_client.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
var passed := 0
var failed := 0

func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2:
		push_error("Expected authenticated loopback URL and bearer token")
		quit(2)
		return
	var directory := ProjectSettings.globalize_path("user://ai")
	check(DirAccess.make_dir_recursive_absolute(directory) == OK, "isolated Godot user-data AI folder created")
	var file := FileAccess.open("user://ai/connection.json", FileAccess.WRITE)
	check(file != null, "connection file opened in isolated user data")
	if file == null:
		quit(2)
		return
	file.store_string(JSON.stringify({"schema": 1, "url": args[0], "token": args[1]}))
	file.close()
	call_deferred("_run")

func _run() -> void:
	var client := BrainClient.new()
	root.add_child(client)
	await process_frame
	check((await client.connect_local()).get("ok", false), "production authenticated loopback client connects")
	var creature_id := Blueprint.uuid()
	var profile := {
		"creature_id": creature_id,
		"identity": {"name": "Fern", "description": "Godot client integration fixture"},
		"simulation": {"needs": {"hunger": 0.9, "energy": 0.8, "rest": 0.8, "curiosity": 0.5, "comfort": 0.8, "social": 0.8},
			"environment_id": "integration-habitat", "tick": 4},
		"development": {"health": 1.0, "thirst": 0.2, "mood": 0.6}, "goals": [],
	}
	var snapshot: Dictionary = await client.synchronize_snapshot(profile, 1)
	print("CREATURE_SNAPSHOT_RESULT=" + JSON.stringify(snapshot))
	check(snapshot.get("status") == "success", "Godot snapshot is authenticated, versioned and acknowledged by Python")
	var brain: Dictionary = await client.brain_get(creature_id)
	check(brain.get("status") == "success" and brain.get("identity", {}).get("creature_id") == creature_id,
		"Godot retrieves the exact canonical creature identity over RPC: " + JSON.stringify(brain))
	var knowledge_id := Blueprint.uuid()
	var queued: Dictionary = client.record_event(creature_id, "knowledge.add", {
		"item_id": knowledge_id, "source": "Godot owner note", "text": "Fern recognizes moonflowers", "owner_confirmed": true,
	})
	check(queued.get("status") == "queued", "Godot writes stable consented knowledge event into its durable outbox")
	var outbox_path := "user://ai/creature-outbox".path_join(creature_id + ".json")
	var outbox_file := FileAccess.open(outbox_path, FileAccess.READ)
	var outbox = JSON.parse_string(outbox_file.get_as_text()) if outbox_file != null else {}
	var original_event: Dictionary = outbox.get("events", [])[0] if typeof(outbox) == TYPE_DICTIONARY and not outbox.get("events", []).is_empty() else {}
	var sent: Dictionary = await client.flush(creature_id)
	check(sent.get("status") == "success", "Godot flushes sequenced cognitive event to the authenticated production service")
	var duplicate: Dictionary = await client.rpc_client._rpc("creature.sync.apply", {"contract_version": 1, "event": original_event})
	check(duplicate.get("status") == "success" and duplicate.get("duplicate", false),
		"Godot replays the exact acknowledged event ID without duplicate application")
	var decision: Dictionary = await client.decide(creature_id, client.identity_for(profile, 1), client.physical_for(profile), "moonflowers")
	check(decision.get("status") == "success" and decision.get("action") == "seek_resources" and decision.get("recalled", []).size() == 1,
		"Godot sends actual Life Core context and receives a deterministic, creature-scoped decision/recollection")
	var bad_profile := profile.duplicate(true)
	bad_profile.creature_id = Blueprint.uuid()
	var missing: Dictionary = await client.brain_get(str(bad_profile.creature_id))
	check(missing.get("status") == "error", "different creature ID cannot read the first creature's cognitive data")

	# Force a real transport-unavailable window without modifying Life Core.
	var connection_file := FileAccess.open("user://ai/connection.json", FileAccess.READ)
	var saved_connection := connection_file.get_as_text() if connection_file != null else ""
	client.rpc_client.disconnect_local()
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://ai/connection.json"))
	var offline_event: Dictionary = client.record_event(creature_id, "knowledge.add", {
		"item_id": Blueprint.uuid(), "source": "queued offline", "text": "This event waits for recovery", "owner_confirmed": true,
	})
	var offline: Dictionary = await client.flush(creature_id)
	check(offline.get("status") == "offline" and offline_event.get("status") == "queued",
		"offline service keeps the cognitive event durable without blocking local state")
	var restore := FileAccess.open("user://ai/connection.json", FileAccess.WRITE)
	if restore != null:
		restore.store_string(saved_connection)
		restore.close()
	var recovered: Dictionary = await client.flush(creature_id)
	check(recovered.get("status") == "success", "restored authenticated service recovers the queued event")
	print("CREATURE GODOT RPC CHECKS: %d passed, %d failed" % [passed, failed])
	client.queue_free()
	quit(1 if failed > 0 else 0)
