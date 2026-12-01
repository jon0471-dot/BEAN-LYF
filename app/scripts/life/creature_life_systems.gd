extends RefCounted
## Persistent, model-independent care, knowledge, skill-learning and agent records.
## These are bounded local state transitions; none claim to train neural weights.
const LifeCore = preload("res://scripts/life/life_core.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const MAX_KNOWLEDGE_ITEMS := 256
const MAX_SKILLS := 128
const MAX_TRAINING_EXAMPLES := 128
const SAFE_ACTIONS := [
	"rest", "explore", "seek_resources", "respond_environment", "interact", "idle"
]
const CONSEQUENTIAL_ACTIONS := [
	"delete_memory", "send_message", "write_file", "execute_code", "external_request"
]


static func fresh_development() -> Dictionary:
	return {
		"health": 1.0,
		"thirst": 0.2,
		"mood": 0.6,
		"trust": 0.0,
		"bonding": 0.0,
		"experience": 0,
		"growth": 0.0,
		"last_fed_unix": 0,
		"last_interaction_unix": 0,
	}


static func _valid_text(value: Variant, max_chars: int, allow_empty: bool = false) -> bool:
	return (
		typeof(value) == TYPE_STRING
		and value.length() <= max_chars
		and (allow_empty or not value.strip_edges().is_empty())
	)


static func _learning_data_bytes(profile: Dictionary) -> int:
	return (
		JSON
		. stringify(
			{
				"development": profile.development,
				"knowledge": profile.knowledge,
				"skills": profile.skills,
				"agent_tasks": profile.agent_tasks
			}
		)
		. to_utf8_buffer()
		. size()
	)


static func _ensure_learning_capacity(profile: Dictionary, reserve_bytes: int) -> String:
	if _learning_data_bytes(profile) + reserve_bytes > 98304:
		return "Creature learning data would exceed its 96 KiB per-profile limit."
	return ""


static func validate_profile_data(profile: Dictionary) -> String:
	if not profile.has_all(
		[
			"creature_id",
			"identity",
			"simulation",
			"memory",
			"development",
			"knowledge",
			"skills",
			"agent_tasks"
		]
	):
		return "Creature development data is incomplete."
	if not Blueprint.valid_id(profile.creature_id):
		return "Creature development identity is invalid."
	if (
		typeof(profile.identity) != TYPE_DICTIONARY
		or str(profile.identity.get("id", "")) != str(profile.creature_id)
		or typeof(profile.identity.get("attributes", {})) != TYPE_DICTIONARY
	):
		return "Creature identity or attributes are invalid."
	if typeof(profile.simulation) != TYPE_DICTIONARY or typeof(profile.memory) != TYPE_DICTIONARY:
		return "Creature simulation or memory state is invalid."
	if str(profile.memory.get("identity_id", "")) != str(profile.creature_id):
		return "Creature memory identity does not match the profile."
	var simulation_problem := LifeCore.validate_simulation(
		profile.simulation, str(profile.creature_id)
	)
	if not simulation_problem.is_empty():
		return simulation_problem
	var memory_problem := LifeCore.validate_memory(profile.memory)
	if not memory_problem.is_empty():
		return memory_problem
	var development: Variant = profile.development
	if (
		typeof(development) != TYPE_DICTIONARY
		or not development.has_all(
			[
				"health",
				"thirst",
				"mood",
				"trust",
				"bonding",
				"experience",
				"growth",
				"last_fed_unix",
				"last_interaction_unix"
			]
		)
	):
		return "Creature development state is incomplete."
	for key in ["health", "thirst", "mood", "trust", "bonding", "growth"]:
		if not Blueprint.numeric(development[key], 0.0, 1.0):
			return "Creature development value '%s' must be between 0 and 1." % key
	for key in ["experience", "last_fed_unix", "last_interaction_unix"]:
		if typeof(development[key]) != TYPE_INT or int(development[key]) < 0:
			return "Creature development counter '%s' is invalid." % key
	if typeof(profile.knowledge) != TYPE_ARRAY or profile.knowledge.size() > MAX_KNOWLEDGE_ITEMS:
		return "Creature knowledge item count is invalid."
	var knowledge_ids := {}
	for item in profile.knowledge:
		if (
			typeof(item) != TYPE_DICTIONARY
			or not item.has_all(
				["id", "source", "text", "introduced_unix", "consent_scope", "status", "memory_id"]
			)
		):
			return "Creature knowledge item is incomplete."
		if not Blueprint.valid_id(item.id) or knowledge_ids.has(item.id):
			return "Creature knowledge identity is invalid or duplicated."
		knowledge_ids[item.id] = true
		if not _valid_text(item.source, 256) or not _valid_text(item.text, 16384):
			return "Knowledge source or content is invalid."
		if typeof(item.introduced_unix) != TYPE_INT or item.introduced_unix < 0:
			return "Knowledge introduction timestamp is invalid."
		if item.consent_scope != "owner_private" or item.status != "indexed":
			return "Knowledge consent or processing status is invalid."
		if typeof(item.memory_id) != TYPE_STRING or item.memory_id.length() > 64:
			return "Knowledge memory reference is invalid."
	if typeof(profile.skills) != TYPE_ARRAY or profile.skills.size() > MAX_SKILLS:
		return "Creature skill count is invalid."
	var skill_ids := {}
	for skill in profile.skills:
		if (
			typeof(skill) != TYPE_DICTIONARY
			or not skill.has_all(
				[
					"id",
					"name",
					"description",
					"examples",
					"practice_history",
					"successes",
					"errors",
					"feedback",
					"mastery",
					"confidence",
					"last_practiced_unix"
				]
			)
		):
			return "Creature skill record is incomplete."
		if not Blueprint.valid_id(skill.id) or skill_ids.has(skill.id):
			return "Creature skill identity is invalid or duplicated."
		skill_ids[skill.id] = true
		if not _valid_text(skill.name, 80) or not _valid_text(skill.description, 1000, true):
			return "Creature skill text is invalid."
		if (
			typeof(skill.examples) != TYPE_ARRAY
			or skill.examples.size() > MAX_TRAINING_EXAMPLES
			or typeof(skill.practice_history) != TYPE_ARRAY
			or skill.practice_history.size() > 512
		):
			return "Creature skill training history exceeds its limit."
		if (
			typeof(skill.successes) != TYPE_INT
			or typeof(skill.errors) != TYPE_INT
			or skill.successes < 0
			or skill.errors < 0
		):
			return "Creature skill outcome counts are invalid."
		if typeof(skill.feedback) != TYPE_ARRAY or skill.feedback.size() > 128:
			return "Creature skill feedback history is invalid."
		if (
			not Blueprint.numeric(skill.mastery, 0.0, 1.0)
			or not Blueprint.numeric(skill.confidence, 0.0, 1.0)
		):
			return "Creature skill mastery or confidence is invalid."
		if typeof(skill.last_practiced_unix) != TYPE_INT or skill.last_practiced_unix < 0:
			return "Creature skill practice timestamp is invalid."
		for example in skill.examples:
			if typeof(example) != TYPE_DICTIONARY or not example.has_all(["input", "expected", "kind"]):
				return "Creature skill example is invalid."
			if (
				not _valid_text(example.input, 2000)
				or not _valid_text(example.expected, 2000)
				or example.kind not in ["demonstration", "instruction", "correction"]
			):
				return "Creature skill example text or type is invalid."
	if typeof(profile.agent_tasks) != TYPE_ARRAY or profile.agent_tasks.size() > 256:
		return "Creature agent task audit is invalid."
	for task in profile.agent_tasks:
		if (
			typeof(task) != TYPE_DICTIONARY
			or not task.has_all(
				[
					"id",
					"request",
					"objective",
					"plan",
					"capability",
					"permission",
					"status",
					"result",
					"feedback",
					"created_unix"
				]
			)
		):
			return "Creature task audit record is incomplete."
		if (
			not Blueprint.valid_id(task.id)
			or not _valid_text(task.request, 2000)
			or not _valid_text(task.objective, 1000)
			or not _valid_text(task.plan, 1000, true)
			or not _valid_text(task.result, 1000, true)
			or not _valid_text(task.feedback, 1000, true)
			or typeof(task.capability) != TYPE_STRING
			or task.capability.length() > 64
		):
			return "Creature task audit text is invalid."
		if (
			task.permission not in ["allowed_safe_in_app", "awaiting_owner_approval", "denied"]
			or (
				task.status
				not in ["proposed", "awaiting_approval", "running", "completed", "denied", "failed"]
			)
		):
			return "Creature task permission or status is invalid."
		if typeof(task.created_unix) != TYPE_INT or task.created_unix < 0:
			return "Creature task timestamp is invalid."
	if _learning_data_bytes(profile) > 98304:
		return "Creature learning data exceeds its 96 KiB per-profile limit."
	return ""


static func advance_tick(profile: Dictionary) -> String:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return problem
	var d: Dictionary = profile.development
	var needs: Dictionary = profile.simulation.needs
	var rates: Dictionary = {}
	var raw_rates: Variant = profile.identity.attributes.get("needs_profile", {})
	if typeof(raw_rates) == TYPE_DICTIONARY:
		rates = raw_rates
	elif typeof(raw_rates) == TYPE_STRING:
		var parsed_rates: Variant = JSON.parse_string(raw_rates)
		if typeof(parsed_rates) == TYPE_DICTIONARY:
			rates = parsed_rates
	var thirst_rate := float(rates.get("thirst_rate", 0.002))
	if not is_finite(thirst_rate) or thirst_rate < 0.0 or thirst_rate > 0.1:
		thirst_rate = 0.002
	d.thirst = clampf(float(d.thirst) + thirst_rate, 0.0, 1.0)
	if float(needs.hunger) > 0.8 or float(d.thirst) > 0.85:
		d.health = maxf(0.0, float(d.health) - 0.002)
	else:
		d.health = minf(1.0, float(d.health) + 0.0002)
	var need_mood := 0.0
	need_mood += 0.015 if float(needs.energy) > 0.45 else -0.01
	need_mood += 0.01 if float(needs.hunger) < 0.65 else -0.015
	need_mood += 0.008 if float(d.thirst) < 0.7 else -0.02
	d.mood = clampf(float(d.mood) + need_mood, 0.0, 1.0)
	return ""


static func feed(profile: Dictionary, food: String, preference: String = "") -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	if food not in ["berry", "leaf", "nectar", "seed", "mineral"]:
		return {"error": "Choose a listed creature-safe food."}
	var state: Dictionary = profile.simulation.needs
	var development: Dictionary = profile.development
	var liked := preference.is_empty() or food == preference
	var hunger_before := float(state.hunger)
	state.hunger = maxf(0.0, hunger_before - (0.38 if liked else 0.24))
	state.energy = minf(1.0, float(state.energy) + (0.12 if food in ["nectar", "berry"] else 0.05))
	development.mood = clampf(float(development.mood) + (0.10 if liked else -0.04), 0.0, 1.0)
	development.health = clampf(float(development.health) + (0.015 if liked else 0.0), 0.0, 1.0)
	development.trust = clampf(float(development.trust) + 0.025, 0.0, 1.0)
	development.bonding = clampf(float(development.bonding) + 0.02, 0.0, 1.0)
	development.experience += 1
	development.growth = clampf(float(development.growth) + 0.01, 0.0, 1.0)
	development.last_fed_unix = int(Time.get_unix_time_from_system())
	var entry := LifeCore.memory_entry(
		"experience",
		(
			"Owner fed %s %s; response: %s."
			% [str(profile.identity.name), food, "preferred" if liked else "accepted"]
		),
		int(profile.simulation.tick),
		0.7,
		["feeding", food]
	)
	entry["id"] = Blueprint.uuid()
	entry["created_unix"] = development.last_fed_unix
	entry["provenance"] = "owner_interaction"
	problem = LifeCore.append_memory(profile.memory, entry)
	return {
		"error": problem,
		"liked": liked,
		"hunger_before": hunger_before,
		"hunger_after": float(state.hunger)
	}


static func give_water(profile: Dictionary) -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	profile.development.thirst = maxf(0.0, float(profile.development.thirst) - 0.45)
	profile.development.mood = clampf(float(profile.development.mood) + 0.04, 0.0, 1.0)
	profile.development.last_interaction_unix = int(Time.get_unix_time_from_system())
	return {"error": "", "thirst": profile.development.thirst}


static func introduce_knowledge(
	profile: Dictionary, source: String, text: String, owner_confirmed: bool
) -> Dictionary:
	if owner_confirmed != true:
		return {"error": "Owner confirmation is required before introducing knowledge."}
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	if not _valid_text(source, 256) or not _valid_text(text, 16384):
		return {"error": "Enter a source and knowledge text (maximum 16 KiB)."}
	if profile.knowledge.size() >= MAX_KNOWLEDGE_ITEMS:
		return {"error": "Knowledge item limit reached."}
	problem = _ensure_learning_capacity(
		profile, 1024 + source.to_utf8_buffer().size() + text.to_utf8_buffer().size() * 3
	)
	if not problem.is_empty():
		return {"error": problem}
	var item_id := Blueprint.uuid()
	var memory_id := Blueprint.uuid()
	var now := int(Time.get_unix_time_from_system())
	var item := {
		"id": item_id,
		"source": source.strip_edges(),
		"text": text.strip_edges(),
		"introduced_unix": now,
		"consent_scope": "owner_private",
		"status": "indexed",
		"memory_id": memory_id
	}
	profile.knowledge.append(item)
	var memory := LifeCore.memory_entry(
		"semantic",
		text.strip_edges().left(512),
		int(profile.simulation.tick),
		0.9,
		["knowledge", source.strip_edges().to_lower().replace(" ", "_").left(48)]
	)
	memory["id"] = memory_id
	memory["created_unix"] = now
	memory["provenance"] = source.strip_edges()
	memory["knowledge_id"] = item_id
	problem = LifeCore.append_memory(profile.memory, memory)
	if not problem.is_empty():
		profile.knowledge.pop_back()
		return {"error": problem}
	profile.development.experience += 1
	return {"error": "", "knowledge": item.duplicate(true)}


static func retrieve_knowledge(
	profile: Dictionary, query: String, limit: int = 5
) -> Array[Dictionary]:
	var results: Array[Dictionary] = []
	if not validate_profile_data(profile).is_empty() or query.strip_edges().is_empty() or limit < 1:
		return results
	var terms := query.to_lower().split(" ", false)
	var scored: Array[Dictionary] = []
	for item in profile.knowledge:
		var searchable := (str(item.text) + " " + str(item.source)).to_lower()
		var score := 0
		for term in terms:
			if term.length() > 1 and searchable.contains(term):
				score += 1
		if score > 0:
			scored.append({"item": item, "score": score})
	scored.sort_custom(
		func(a: Dictionary, b: Dictionary) -> bool: return int(a.score) > int(b.score)
	)
	for i in range(mini(limit, scored.size())):
		results.append(scored[i].item.duplicate(true))
	return results


static func forget_knowledge(profile: Dictionary, knowledge_id: String) -> String:
	if not validate_profile_data(profile).is_empty():
		return "Creature profile is invalid."
	for i in range(profile.knowledge.size()):
		if str(profile.knowledge[i].id) == knowledge_id:
			var memory_id := str(profile.knowledge[i].memory_id)
			profile.knowledge.remove_at(i)
			for j in range(profile.memory.entries.size() - 1, -1, -1):
				if str(profile.memory.entries[j].get("id", "")) == memory_id:
					profile.memory.entries.remove_at(j)
			return ""
	return "Knowledge item not found."


static func teach_skill(
	profile: Dictionary,
	name: String,
	description: String,
	example_input: String,
	expected_output: String,
	kind: String = "demonstration"
) -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	if (
		not _valid_text(name, 80)
		or not _valid_text(description, 1000, true)
		or not _valid_text(example_input, 2000)
		or not _valid_text(expected_output, 2000)
		or kind not in ["demonstration", "instruction", "correction"]
	):
		return {"error": "Skill lesson fields are invalid."}
	problem = _ensure_learning_capacity(
		profile,
		(
			1024
			+ description.to_utf8_buffer().size()
			+ example_input.to_utf8_buffer().size() * 3
			+ expected_output.to_utf8_buffer().size() * 3
		)
	)
	if not problem.is_empty():
		return {"error": problem}
	var skill: Dictionary = {}
	for existing in profile.skills:
		if str(existing.name).to_lower() == name.strip_edges().to_lower():
			skill = existing
			break
	if skill.is_empty():
		if profile.skills.size() >= MAX_SKILLS:
			return {"error": "Creature skill limit reached."}
		skill = {
			"id": Blueprint.uuid(),
			"name": name.strip_edges(),
			"description": description.strip_edges(),
			"examples": [],
			"practice_history": [],
			"successes": 0,
			"errors": 0,
			"feedback": [],
			"mastery": 0.0,
			"confidence": 0.2,
			"last_practiced_unix": 0
		}
		profile.skills.append(skill)
	if skill.examples.size() >= MAX_TRAINING_EXAMPLES:
		return {"error": "Skill example limit reached."}
	skill.examples.append(
		{
			"input": example_input.strip_edges(),
			"expected": expected_output.strip_edges(),
			"kind": kind
		}
	)
	if kind == "correction":
		skill.feedback.append(
			{
				"text": expected_output.strip_edges(),
				"at_unix": int(Time.get_unix_time_from_system())
			}
		)
	if kind == "demonstration":
		skill.confidence = minf(1.0, float(skill.confidence) + 0.08)
	var memory := LifeCore.memory_entry(
		"procedural",
		"Learned skill: %s — %s" % [skill.name, expected_output.strip_edges()],
		int(profile.simulation.tick),
		0.8,
		["skill", skill.name.to_lower().replace(" ", "_")]
	)
	memory["id"] = Blueprint.uuid()
	memory["created_unix"] = int(Time.get_unix_time_from_system())
	memory["provenance"] = "owner_%s" % kind
	problem = LifeCore.append_memory(profile.memory, memory)
	return {
		"error": problem,
		"skill_id": skill.id,
		"mastery": skill.mastery,
		"confidence": skill.confidence
	}


static func record_practice(
	profile: Dictionary,
	skill_id: String,
	input: String,
	owner_success: bool,
	owner_feedback: String
) -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	if (
		not _valid_text(input, 2000)
		or typeof(owner_success) != TYPE_BOOL
		or not _valid_text(owner_feedback, 1000, true)
	):
		return {"error": "Practice feedback fields are invalid."}
	problem = _ensure_learning_capacity(
		profile,
		2048 + input.to_utf8_buffer().size() * 3 + owner_feedback.to_utf8_buffer().size() * 3
	)
	if not problem.is_empty():
		return {"error": problem}
	for skill in profile.skills:
		if str(skill.id) != skill_id:
			continue
		if skill.practice_history.size() >= 512:
			skill.practice_history.pop_front()
		if (
			not owner_success
			and not owner_feedback.strip_edges().is_empty()
			and skill.feedback.size() >= 128
		):
			skill.feedback.pop_front()
		var now := int(Time.get_unix_time_from_system())
		var history := {
			"input": input.strip_edges(),
			"success": owner_success,
			"feedback": owner_feedback.strip_edges(),
			"at_unix": now
		}
		skill.practice_history.append(history)
		if owner_success:
			skill.successes += 1
			skill.mastery = clampf(
				float(skill.mastery) + (1.0 - float(skill.mastery)) * 0.12, 0.0, 1.0
			)
			skill.confidence = clampf(float(skill.confidence) + 0.08, 0.0, 1.0)
		else:
			skill.errors += 1
			skill.confidence = maxf(0.0, float(skill.confidence) - 0.05)
			if not owner_feedback.strip_edges().is_empty():
				skill.feedback.append({"text": owner_feedback.strip_edges(), "at_unix": now})
		skill.last_practiced_unix = now
		var memory := LifeCore.memory_entry(
			"procedural",
			(
				"Practice %s: %s; owner feedback: %s"
				% [
					skill.name,
					"success" if owner_success else "needs correction",
					owner_feedback.strip_edges()
				]
			),
			int(profile.simulation.tick),
			0.85,
			["skill", "practice", skill.name.to_lower().replace(" ", "_")]
		)
		memory["id"] = Blueprint.uuid()
		memory["created_unix"] = now
		memory["provenance"] = "owner_feedback"
		problem = LifeCore.append_memory(profile.memory, memory)
		return {"error": problem, "mastery": skill.mastery, "confidence": skill.confidence}
	return {"error": "Skill not found."}


static func propose_task(
	profile: Dictionary, request: String, objective: String, action: String
) -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	if (
		not _valid_text(request, 2000)
		or not _valid_text(objective, 1000)
		or typeof(action) != TYPE_STRING
		or action.is_empty()
		or action.length() > 64
	):
		return {"error": "Task request, objective and bounded action name are required."}
	problem = _ensure_learning_capacity(
		profile, 4096 + request.to_utf8_buffer().size() * 3 + objective.to_utf8_buffer().size() * 3
	)
	if not problem.is_empty():
		return {"error": problem}
	var is_safe := action in SAFE_ACTIONS
	var consequential := action in CONSEQUENTIAL_ACTIONS or not is_safe
	var record := {
		"id": Blueprint.uuid(),
		"request": request.strip_edges(),
		"objective": objective.strip_edges(),
		"plan": "",
		"capability": action,
		"permission":
		(
			"allowed_safe_in_app"
			if is_safe
			else "awaiting_owner_approval" if consequential else "denied"
		),
		"status": "proposed" if is_safe else "awaiting_approval",
		"result": "",
		"feedback": "",
		"created_unix": int(Time.get_unix_time_from_system())
	}
	profile.agent_tasks.append(record)
	if profile.agent_tasks.size() > 256:
		profile.agent_tasks.pop_front()
	return {"error": "", "task": record.duplicate(true)}


static func execute_task(
	profile: Dictionary, task_id: String, owner_approved: bool = false
) -> Dictionary:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return {"error": problem}
	for task in profile.agent_tasks:
		if str(task.id) != task_id:
			continue
		if task.status not in ["proposed", "awaiting_approval"]:
			return {"error": "Task is not in an executable proposal state."}
		if task.status == "awaiting_approval" and owner_approved != true:
			task.permission = "awaiting_owner_approval"
			return {"error": "Owner approval is required."}
		var action := str(task.capability)
		if action not in SAFE_ACTIONS:
			task.permission = "denied"
			task.status = "denied"
			return {"error": "This action is not in the safe in-app capability catalog."}
		problem = _ensure_learning_capacity(profile, 2048)
		if not problem.is_empty():
			return {"error": problem}
		task.status = "running"
		task.plan = "Apply one bounded Life Core action: " + action
		match action:
			"rest":
				profile.simulation.needs.energy = minf(
					1.0, float(profile.simulation.needs.energy) + 0.2
				)
				profile.simulation.needs.rest = minf(
					1.0, float(profile.simulation.needs.rest) + 0.2
				)
			"seek_resources":
				profile.simulation.needs.hunger = maxf(
					0.0, float(profile.simulation.needs.hunger) - 0.1
				)
			"interact":
				profile.development.trust = minf(1.0, float(profile.development.trust) + 0.02)
				profile.development.bonding = minf(1.0, float(profile.development.bonding) + 0.02)
			"explore":
				profile.development.experience += 1
				profile.simulation.needs.curiosity = maxf(
					0.0, float(profile.simulation.needs.curiosity) - 0.05
				)
			"respond_environment", "idle":
				profile.development.mood = clampf(float(profile.development.mood) + 0.01, 0.0, 1.0)
		task.status = "completed"
		task.result = "Completed one safe in-app Life Core action: " + action
		var now := int(Time.get_unix_time_from_system())
		var memory := LifeCore.memory_entry(
			"experience", task.result, int(profile.simulation.tick), 0.65, ["agent_action", action]
		)
		memory["id"] = Blueprint.uuid()
		memory["created_unix"] = now
		memory["provenance"] = "agent_task:" + str(task.id)
		problem = LifeCore.append_memory(profile.memory, memory)
		if not problem.is_empty():
			task.status = "failed"
			task.result = "Action completed, but the outcome could not be recorded: " + problem
			return {"error": problem}
		return {"error": "", "task": task.duplicate(true)}
	return {"error": "Task not found."}


static func record_task_feedback(profile: Dictionary, task_id: String, feedback: String) -> String:
	var problem := validate_profile_data(profile)
	if not problem.is_empty():
		return problem
	if not _valid_text(feedback, 1000, true):
		return "Feedback is invalid."
	problem = _ensure_learning_capacity(profile, 2048 + feedback.to_utf8_buffer().size() * 3)
	if not problem.is_empty():
		return problem
	for task in profile.agent_tasks:
		if str(task.id) == task_id and task.status == "completed":
			task.feedback = feedback.strip_edges()
			var memory := LifeCore.memory_entry(
				"experience",
				"Owner feedback on %s: %s" % [str(task.capability), feedback.strip_edges()],
				int(profile.simulation.tick),
				0.8,
				["agent_action", "owner_feedback"]
			)
			memory["id"] = Blueprint.uuid()
			memory["created_unix"] = int(Time.get_unix_time_from_system())
			memory["provenance"] = "owner_task_feedback:" + task_id
			return LifeCore.append_memory(profile.memory, memory)
	return "Completed task not found."
