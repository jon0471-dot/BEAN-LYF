extends RefCounted
## M3 official BEAN model-role registry.
## The six role assignments are fixed product policy. Service identifiers and
## routes below are evidence from the accessible BEAN Intelligence repository;
## they do not imply that a deployment, credential, or provider is configured.
const OFFICIAL_ROLES := [
	{
		"id": "RIISHE",
		"task": "chat",
		"service_id": "riishe",
		"documented_route": "/api/riishe/chat",
		"interface": "authenticated BEAN session; JSON or SSE",
		"status": "documented_contract_deployment_unverified"
	},
	{
		"id": "GIFTZ",
		"task": "coding",
		"service_id": "code-giftz",
		"documented_route": "/api/code-giftz/tasks",
		"interface": "authenticated code tasks; sandbox execution needs separate explicit approval",
		"status": "documented_contract_deployment_unverified"
	},
	{
		"id": "LAXII",
		"task": "image",
		"service_id": "laxii",
		"documented_route": "/api/laxii/generate",
		"interface": "authenticated async image job; documented JPEG output; deployment unverified",
		"status": "documented_contract_deployment_unverified"
	},
	{
		"id": "JAZMII",
		"task": "video",
		"service_id": "jazmii",
		"documented_route": "/api/jazmii/generate",
		"interface": "authenticated async jobs; hosted queue in source; live deployment unverified",
		"status": "source_contract_found_deployment_unverified"
	},
	{
		"id": "NIIKI",
		"task": "3d_vfx",
		"service_id": "niiki",
		"documented_route": "",
		"interface": "no implementation or API contract in accessible BEAN Intelligence revision",
		"status": "unavailable_no_verified_runtime"
	},
	{
		"id": "GANGZII",
		"task": "sound",
		"service_id": "gangzii",
		"documented_route": "/api/gangzii/tts",
		"interface":
		"authenticated speech; SFX unverified and music route refuses without a backend",
		"status": "partial_speech_only_sfx_unverified"
	},
]


static func roles() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	for role in OFFICIAL_ROLES:
		result.append(role.duplicate(true))
	return result


static func role_for_task(task: String) -> Dictionary:
	for role in OFFICIAL_ROLES:
		if role.task == task:
			return role.duplicate(true)
	return {}


static func role_for_id(model_id: String) -> Dictionary:
	for role in OFFICIAL_ROLES:
		if role.id == model_id:
			return role.duplicate(true)
	return {}


static func task_is_owned_by(model_id: String, task: String) -> bool:
	var role: Dictionary = role_for_id(model_id)
	return not role.is_empty() and role.task == task


static func validate_snapshot(snapshot: Variant) -> String:
	if typeof(snapshot) != TYPE_ARRAY or snapshot.size() != OFFICIAL_ROLES.size():
		return "Creature project model-role snapshot is incomplete."
	for i in range(OFFICIAL_ROLES.size()):
		if typeof(snapshot[i]) != TYPE_DICTIONARY:
			return "Creature project model-role entry is invalid."
		if (
			snapshot[i].get("id", "") != OFFICIAL_ROLES[i].id
			or snapshot[i].get("task", "") != OFFICIAL_ROLES[i].task
		):
			return "Creature project attempted to change an official model responsibility."
	return ""


static func validate_assignments() -> String:
	if OFFICIAL_ROLES.size() != 6:
		return "Exactly six official BEAN model roles are required."
	var seen_ids := {}
	var seen_tasks := {}
	for role in OFFICIAL_ROLES:
		if seen_ids.has(role.id) or seen_tasks.has(role.task):
			return "Official model identities and task roles must be unique."
		seen_ids[role.id] = true
		seen_tasks[role.task] = true
	var required := {
		"RIISHE": "chat",
		"GIFTZ": "coding",
		"LAXII": "image",
		"JAZMII": "video",
		"NIIKI": "3d_vfx",
		"GANGZII": "sound"
	}
	for identity in required:
		if not seen_ids.has(identity):
			return "Missing official model identity: " + identity
		var actual: Dictionary = role_for_id(identity)
		if actual.task != required[identity]:
			return "Official task assignment changed for " + identity
	return ""
