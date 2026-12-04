extends Node
## Durable Godot client for the authenticated local Python creature-brain RPC.
## Life Core snapshots remain authoritative in Godot; only retryable, sequenced
## cognitive events and a physical-state observation cross the loopback boundary.
signal sync_status(creature_id: String, message: String)

const IDENTITY_CONTRACT := "bean.creature.identity"
const IDENTITY_SCHEMA := 1
const LIFE_PROFILE_SCHEMA := 3
const EVENT_SCHEMA := 1
const ChatClient = preload("res://scripts/ai/riishe_chat_client.gd")
var rpc_client: Node
var _busy: Dictionary = {}

func _ack_trace(stage: String, fields: Dictionary = {}) -> void:
	# Test-only, bounded identity/status metadata. Never log RPC bodies/tokens.
	if OS.get_environment("M523_ACK_TRACE") == "1":
		print("M523 ACK TRACE: " + JSON.stringify({"stage": stage, "fields": fields}))

func _ready() -> void:
	rpc_client = ChatClient.new()
	add_child(rpc_client)

func connect_local() -> Dictionary:
	return rpc_client.load_connection()

func is_connected_local() -> bool:
	return rpc_client.is_connected_local()

func identity_for(profile: Dictionary, revision: int) -> Dictionary:
	if typeof(profile) != TYPE_DICTIONARY or typeof(profile.get("identity")) != TYPE_DICTIONARY:
		return {}
	var identity: Dictionary = profile.identity
	return {"contract": IDENTITY_CONTRACT, "schema_version": IDENTITY_SCHEMA,
		"creature_id": str(profile.get("creature_id", "")), "profile_schema": LIFE_PROFILE_SCHEMA,
		"life_revision": revision, "name": str(identity.get("name", "")),
		"description": str(identity.get("description", ""))}

func physical_for(profile: Dictionary) -> Dictionary:
	var simulation: Dictionary = profile.get("simulation", {})
	var needs: Dictionary = simulation.get("needs", {})
	var development: Dictionary = profile.get("development", {})
	return {"needs": needs.duplicate(true), "development": development.duplicate(true),
		"habitat_id": str(simulation.get("environment_id", "")),
		"simulation": simulation.duplicate(true), "goals": profile.get("goals", []).duplicate(true)}

func queue_snapshot(profile: Dictionary, revision: int, event_id: String = "") -> Dictionary:
	var identity := identity_for(profile, revision)
	if identity.is_empty() or not _valid_uuid(str(identity.get("creature_id", ""))) or typeof(profile.get("simulation")) != TYPE_DICTIONARY:
		return {"status": "error", "error": "Life Core snapshot does not match the versioned creature contract."}
	var queued := _enqueue(str(identity.creature_id), "life.snapshot", {"identity": identity, "physical": physical_for(profile)}, event_id)
	queued.identity = identity
	return queued

func synchronize_snapshot(profile: Dictionary, revision: int) -> Dictionary:
	var queued := queue_snapshot(profile, revision)
	if queued.status != "queued":
		return queued
	var flushed: Dictionary = await flush(str(queued.identity.creature_id))
	return {"status": flushed.status, "identity": queued.identity, "message": flushed.get("message", ""), "error": flushed.get("error", "")}

func record_event(creature_id: String, kind: String, payload: Dictionary) -> Dictionary:
	if not _valid_uuid(creature_id):
		return {"status": "error", "error": "Creature identity is not a canonical UUID."}
	return _enqueue(creature_id, kind, payload)

func flush(creature_id: String, on_remote_ack: Callable = Callable()) -> Dictionary:
	if not _valid_uuid(creature_id):
		return {"status": "error", "error": "Creature identity is invalid."}
	if _busy.get(creature_id, false):
		_ack_trace("busy", {"creature_id": creature_id})
		return {"status": "queued", "message": "Creature outbox is already synchronizing."}
	_busy[creature_id] = true
	var connection: Dictionary = await rpc_client.load_connection() if not rpc_client.is_connected_local() else {"ok": true}
	if not connection.get("ok", false):
		_ack_trace("connection_failed", {"creature_id": creature_id,
			"error_sha256": str(connection.get("error", "")).sha256_text()})
		_busy.erase(creature_id)
		sync_status.emit(creature_id, "OFFLINE · local Life Core and durable outbox remain available. " + str(connection.get("error", "")))
		return {"status": "offline", "message": str(connection.get("error", ""))}
	var path := _outbox_path(creature_id)
	var outbox := _read_outbox(path, creature_id)
	if outbox.has("error"):
		_busy.erase(creature_id)
		sync_status.emit(creature_id, "SYNC BLOCKED · " + str(outbox.error))
		return {"status": "error", "error": str(outbox.error)}
	_ack_trace("outbox_loaded", {"creature_id": creature_id, "pending": outbox.events.size(),
		"next_sequence": outbox.next_sequence})
	while not outbox.events.is_empty():
		var event: Dictionary = outbox.events[0]
		_ack_trace("request", {"event_id": event.event_id, "sequence": event.sequence,
			"pending": outbox.events.size()})
		var response: Dictionary = await rpc_client._rpc("creature.sync.apply", {"contract_version": 1, "event": event})
		_ack_trace("response", {"event_id": str(response.get("event_id", "")),
			"sequence": response.get("sequence", null), "status": str(response.get("status", "")),
			"duplicate": response.get("duplicate", null),
			"error_sha256": str(response.get("error", "")).sha256_text(),
			"error_length": str(response.get("error", "")).length()})
		if response.get("status") != "success" or str(response.get("event_id", "")) != str(event.event_id) or int(response.get("sequence", -1)) != int(event.sequence):
			_busy.erase(creature_id)
			var message := str(response.get("error", "The authenticated service did not acknowledge the creature event."))
			sync_status.emit(creature_id, "RETRY PENDING · " + message)
			return {"status": "queued", "message": message}
		var callback_ok := not on_remote_ack.is_valid() or bool(on_remote_ack.call(event))
		_ack_trace("callback", {"event_id": event.event_id, "ok": callback_ok})
		if not callback_ok:
			_busy.erase(creature_id)
			return {"status": "queued", "message": "Remote receipt succeeded but approval acknowledgement was not durably recorded; retained for replay."}
		outbox.events.pop_front()
		var wrote := _write_outbox(path, outbox)
		_ack_trace("outbox_rewrite", {"event_id": event.event_id, "ok": wrote,
			"pending": outbox.events.size()})
		if not wrote:
			_busy.erase(creature_id)
			sync_status.emit(creature_id, "SYNC ACKNOWLEDGED · local outbox cleanup pending; duplicate replay is safe.")
			return {"status": "queued", "message": "Acknowledged event; durable outbox cleanup will retry."}
	_busy.erase(creature_id)
	sync_status.emit(creature_id, "SYNCED · authenticated Python service acknowledged all queued creature events.")
	return {"status": "success", "message": "All queued creature events acknowledged."}

func brain_get(creature_id: String) -> Dictionary:
	return await _rpc_call("creature.brain.get", {"creature_id": creature_id})

func decide(creature_id: String, identity: Dictionary, physical: Dictionary, query: String) -> Dictionary:
	return await _rpc_call("creature.brain.decide", {"creature_id": creature_id, "identity": identity, "physical": physical, "query": query})

func memories(creature_id: String, query: String, limit: int = 10) -> Dictionary:
	return await _rpc_call("creature.memories.search", {"creature_id": creature_id, "query": query, "limit": limit})

func skills(creature_id: String) -> Dictionary:
	return await _rpc_call("creature.skills.list", {"creature_id": creature_id})

func activity(creature_id: String) -> Dictionary:
	return await _rpc_call("creature.activity.list", {"creature_id": creature_id, "limit": 50})

func _rpc_call(method: String, fields: Dictionary) -> Dictionary:
	if not rpc_client.is_connected_local():
		var connection: Dictionary = await rpc_client.load_connection()
		if not connection.get("ok", false):
			return {"status": "offline", "error": str(connection.get("error", "Local creature service unavailable."))}
	var params := {"contract_version": 1}
	params.merge(fields, true)
	return await rpc_client._rpc(method, params)

func _enqueue(creature_id: String, kind: String, payload: Dictionary, stable_event_id: String = "") -> Dictionary:
	if not stable_event_id.is_empty() and not _valid_uuid(stable_event_id):
		return {"status": "error", "error": "Stable event ID is invalid."}
	var path := _outbox_path(creature_id)
	var outbox := _read_outbox(path, creature_id)
	if outbox.has("error"):
		return {"status": "error", "error": str(outbox.error)}
	if not stable_event_id.is_empty():
		for pending in outbox.events:
			if str(pending.event_id) == stable_event_id:
				if str(pending.kind) != kind or JSON.stringify(JSON.parse_string(JSON.stringify(pending.payload))) != JSON.stringify(JSON.parse_string(JSON.stringify(payload))):
					return {"status": "error", "error": "Approval event ID conflicts with another payload."}
				return {"status": "queued", "sequence": int(pending.sequence), "event_id": stable_event_id}
	if outbox.events.size() >= 10000:
		return {"status": "error", "error": "Durable creature outbox reached its 10,000-event safety limit."}
	var sequence := int(outbox.next_sequence)
	var event := {"schema_version": EVENT_SCHEMA, "event_id": stable_event_id if not stable_event_id.is_empty() else _uuid(), "sequence": sequence,
		"creature_id": creature_id, "kind": kind, "payload": payload.duplicate(true)}
	outbox.events.append(event)
	outbox.next_sequence = sequence + 1
	if not _write_outbox(path, outbox):
		return {"status": "error", "error": "Could not durably queue the creature event; no remote write was attempted."}
	return {"status": "queued", "sequence": sequence, "event_id": event.event_id}

func _read_outbox(path: String, creature_id: String) -> Dictionary:
	var backup := path + ".bak"
	if not FileAccess.file_exists(path) and FileAccess.file_exists(backup):
		if DirAccess.rename_absolute(ProjectSettings.globalize_path(backup), ProjectSettings.globalize_path(path)) != OK:
			return {"error": "Main outbox is missing and recovery backup could not be restored."}
	if not FileAccess.file_exists(path):
		return {"creature_id": creature_id, "next_sequence": 1, "events": []}
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null or file.get_length() > 16 * 1024 * 1024:
		return {"error": "Creature outbox cannot be read or exceeds its 16 MiB safety bound."}
	var value = JSON.parse_string(file.get_as_text())
	if typeof(value) != TYPE_DICTIONARY or value.get("schema") != 1 or value.get("creature_id") != creature_id or typeof(value.get("events")) != TYPE_ARRAY:
		return {"error": "Creature outbox is malformed; preserved for recovery and not overwritten."}
	value.next_sequence = _integer(value.get("next_sequence", null))
	if value.next_sequence == null:
		return {"error": "Creature outbox next sequence is malformed; preserved for recovery."}
	for event in value.events:
		if typeof(event) != TYPE_DICTIONARY:
			return {"error": "Creature outbox sequence is corrupt; preserved for manual recovery."}
		event["schema_version"] = _integer(event.get("schema_version", null))
		event["sequence"] = _integer(event.get("sequence", null))
	var expected := int(value.events[0].get("sequence", -1)) if not value.events.is_empty() else int(value.next_sequence)
	for event in value.events:
		if event.get("schema_version") == null or event.get("sequence") == null or not event.has_all(["schema_version", "event_id", "sequence", "creature_id", "kind", "payload"]) or int(event.sequence) != expected or str(event.creature_id) != creature_id:
			return {"error": "Creature outbox sequence is corrupt; preserved for manual recovery."}
		expected += 1
	if int(value.next_sequence) != expected:
		return {"error": "Creature outbox next sequence is inconsistent; preserved for recovery."}
	return value

static func _integer(value: Variant) -> Variant:
	if typeof(value) == TYPE_INT:
		return value
	if typeof(value) == TYPE_FLOAT and is_finite(float(value)) and floorf(float(value)) == float(value):
		return int(value)
	return null

func _write_outbox(path: String, outbox: Dictionary) -> bool:
	var temporary := path + ".tmp"
	var backup := path + ".bak"
	var file := FileAccess.open(temporary, FileAccess.WRITE)
	if file == null:
		_ack_trace("outbox_write_failed", {"boundary": "open_temp"})
		return false
	file.store_string(JSON.stringify({"schema": 1, "creature_id": outbox.creature_id,
		"next_sequence": outbox.next_sequence, "events": outbox.events}))
	file.flush()
	file.close()
	var absolute_tmp := ProjectSettings.globalize_path(temporary)
	var absolute_path := ProjectSettings.globalize_path(path)
	var absolute_backup := ProjectSettings.globalize_path(backup)
	if FileAccess.file_exists(path):
		if FileAccess.file_exists(backup) and DirAccess.remove_absolute(absolute_backup) != OK:
			_ack_trace("outbox_write_failed", {"boundary": "old_backup"})
			return false
		if DirAccess.rename_absolute(absolute_path, absolute_backup) != OK:
			_ack_trace("outbox_write_failed", {"boundary": "backup_rename"})
			return false
	if DirAccess.rename_absolute(absolute_tmp, absolute_path) != OK:
		var restored := false
		if FileAccess.file_exists(backup):
			restored = DirAccess.rename_absolute(absolute_backup, absolute_path) == OK
		_ack_trace("outbox_write_failed", {"boundary": "promote", "backup_restored": restored})
		return false
	if FileAccess.file_exists(backup):
		var removed := DirAccess.remove_absolute(absolute_backup) == OK
		_ack_trace("outbox_backup_cleanup", {"ok": removed})
	return true

func _outbox_path(creature_id: String) -> String:
	var directory := "user://ai/creature-outbox"
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory))
	return directory.path_join(creature_id + ".json")

static func _uuid() -> String:
	var bytes := Crypto.new().generate_random_bytes(16)
	bytes[6] = (bytes[6] & 15) | 64
	bytes[8] = (bytes[8] & 63) | 128
	var hex := bytes.hex_encode()
	return "%s-%s-%s-%s-%s" % [hex.substr(0, 8), hex.substr(8, 4), hex.substr(12, 4), hex.substr(16, 4), hex.substr(20, 12)]

static func _valid_uuid(value: String) -> bool:
	if value.length() != 36:
		return false
	for index in range(36):
		var character := value.substr(index, 1)
		if index in [8, 13, 18, 23]:
			if character != "-": return false
		elif not "0123456789abcdef".contains(character): return false
	return true
