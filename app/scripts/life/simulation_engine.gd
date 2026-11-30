extends RefCounted
## Fixed-step, renderer-independent local creature simulation.
## The caller owns persistence and supplies a validated blueprint/profile/world.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")

const TICK_US := 1000000
const MAX_TICKS_PER_ADVANCE := 120
const SPEEDS := [0.25, 0.5, 1.0, 2.0, 4.0]
const MOVEMENT_PER_TICK := 32.0
const ARRIVAL_DISTANCE := 24.0
const INTERACTION_DISTANCE := 80.0

## Action metadata is deliberately owned by the simulation layer, not renderer.
## New deterministic action handlers can be registered here without UI coupling.
const ACTION_CATALOG := {
	"idle": {"label": "Idle", "goal": "Observe the habitat"},
	"explore": {"label": "Explore", "goal": "Explore nearby space"},
	"rest": {"label": "Rest", "goal": "Restore energy"},
	"seek_resources": {"label": "Seek resources", "goal": "Find a food resource"},
	"interact": {"label": "Interact", "goal": "Interact with a nearby creature"},
	"respond_environment": {"label": "Respond to environment", "goal": "Find a more comfortable place"},
}

var profile: Dictionary = {}
var environment: Dictionary = {}
var error_message := ""
var _rng := RandomNumberGenerator.new()

func bind(value: Dictionary, world: Dictionary = {}) -> String:
	if typeof(value) != TYPE_DICTIONARY or not value.has("simulation") or typeof(value.get("simulation")) != TYPE_DICTIONARY:
		return _fail("Life profile has no valid simulation state.")
	if not value.has("creature_id") or not value.has("instincts") or not value.has("goals") or not value.has("memory"):
		return _fail("Life profile is incomplete.")
	if typeof(value.instincts) != TYPE_DICTIONARY or LifeCore.validate_instincts(value.instincts) != "":
		return _fail("Life profile instincts are invalid.")
	if typeof(value.goals) != TYPE_ARRAY or not LifeCore.validate_goals(value.goals).is_empty() or typeof(value.memory) != TYPE_DICTIONARY or not LifeCore.validate_memory(value.memory).is_empty():
		return _fail("Life profile goals or memory are invalid.")
	var problem := LifeCore.validate_simulation(value.simulation, str(value.get("creature_id", "")))
	if not problem.is_empty():
		return _fail(problem)
	var candidate_world: Dictionary = world.duplicate(true) if not world.is_empty() else EnvironmentData.fresh("Default habitat")
	problem = EnvironmentData.validate(candidate_world)
	if not problem.is_empty():
		return _fail("Environment is invalid: " + problem)
	profile = value
	environment = candidate_world
	error_message = ""
	_initialize_placement()
	return ""

func _fail(message: String) -> String:
	error_message = message
	return message

func _initialize_placement() -> void:
	var state: Dictionary = profile.simulation
	if bool(state.get("initialized", false)):
		state.environment_id = str(environment.id)
		_clamp_position()
		return
	var found := false
	for placement in environment.get("placements", []):
		if str(placement.get("creature_id", "")) == str(profile.creature_id):
			state.position = {"x": float(placement.get("x", environment.width * 0.5)), "y": float(placement.get("y", environment.height * 0.5))}
			found = true
			break
	if not found:
		state.position = {"x": float(environment.width) * 0.5, "y": float(environment.height) * 0.5}
	state.environment_id = str(environment.id)
	state.initialized = true
	state.social_applicable = _has_nearby_creature()
	_clamp_position()

func start() -> String:
	if profile.is_empty():
		return _fail("Bind a valid life profile before starting simulation.")
	var problem := LifeCore.validate_simulation(profile.simulation, str(profile.creature_id))
	if not problem.is_empty():
		return _fail(problem)
	profile.simulation.running = true
	error_message = ""
	return ""

func pause() -> void:
	if not profile.is_empty():
		profile.simulation.running = false

func set_speed(value: float) -> String:
	if not SPEEDS.has(value):
		return _fail("Unsupported simulation speed.")
	if profile.is_empty():
		return _fail("No simulation profile is bound.")
	profile.simulation.speed = value
	error_message = ""
	return ""

func advance(real_delta: float) -> Dictionary:
	if profile.is_empty():
		return {"error": _fail("No simulation profile is bound."), "ticks": 0, "events": []}
	if not is_finite(real_delta) or real_delta < 0.0 or real_delta > 3600.0:
		return {"error": _fail("Frame duration is invalid."), "ticks": 0, "events": []}
	if not profile.simulation.running or real_delta == 0.0:
		return {"error": "", "ticks": 0, "events": []}
	var state: Dictionary = profile.simulation
	state.accumulator_us += int(round(real_delta * float(state.speed) * float(TICK_US)))
	var count := 0
	var events: Array[Dictionary] = []
	while state.accumulator_us >= TICK_US and count < MAX_TICKS_PER_ADVANCE:
		state.accumulator_us -= TICK_US
		var result := step_once()
		if not result.error.is_empty():
			return {"error": result.error, "ticks": count, "events": events}
		count += 1
		for event in result.events:
			events.append(event)
	return {"error": "", "ticks": count, "events": events}

func step_once() -> Dictionary:
	if profile.is_empty():
		return {"error": _fail("No simulation profile is bound."), "events": []}
	var state: Dictionary = profile.simulation
	var problem := LifeCore.validate_simulation(state, str(profile.creature_id))
	if not problem.is_empty():
		return {"error": _fail(problem), "events": []}
	problem = EnvironmentData.validate(environment)
	if not problem.is_empty():
		return {"error": _fail("Environment is invalid: " + problem), "events": []}
	_initialize_placement()
	var previous_action := str(state.current_behaviour.action)
	var previous_goal := str(state.active_goal_id)
	state.tick += 1
	var chosen := select_decision()
	if not chosen.error.is_empty():
		return {"error": chosen.error, "events": []}
	var selected: Dictionary = chosen.decision
	var action := str(selected.action)
	var events: Array[Dictionary] = []
	_update_needs(action)
	var action_result := _execute_action(action, str(selected.get("target_id", "")))
	if not action_result.error.is_empty():
		return {"error": _fail(action_result.error), "events": events}
	if not action_result.get("event", {}).is_empty():
		var action_event: Dictionary = action_result.event
		var event_type := str(action_event.get("type", ""))
		if event_type != "exploration" or previous_action != action or int(state.tick) % 10 == 0:
			events.append(action_event)
	state.current_behaviour = LifeCore.behaviour(action, str(action_result.get("target_id", selected.get("target_id", ""))), int(state.tick))
	state.active_goal_id = str(selected.get("goal_id", ""))
	state.current_goal = {
		"id": str(selected.get("goal_id", "need:" + action)),
		"text": str(selected.get("goal_text", ACTION_CATALOG.get(action, {}).get("goal", "Continue"))),
		"priority": float(selected.get("priority", 0.0)),
		"source": str(selected.get("source", "system")),
		"progress": 0.0,
	}
	if str(selected.get("source", "")) == "user":
		var goal_index := _goal_index(str(selected.goal_id))
		if goal_index >= 0:
			var goal: Dictionary = profile.goals[goal_index]
			goal.progress = _goal_progress(goal, action)
			state.current_goal.progress = float(goal.progress)
			if _goal_complete(goal):
				goal.status = "complete"
				events.append({"type": "goal_complete", "text": "Completed goal: " + str(goal.text), "tick": state.tick, "target_id": str(goal.id)})
	if previous_action != action:
		events.append({"type": "behaviour", "text": "Behaviour changed to " + str(ACTION_CATALOG.get(action, {}).get("label", action)), "tick": state.tick, "target_id": str(action_result.get("target_id", ""))})
	if previous_goal != state.active_goal_id and not state.active_goal_id.is_empty():
		events.append({"type": "goal_selected", "text": "Selected goal: " + str(state.current_goal.text), "tick": state.tick, "target_id": state.active_goal_id})
	for event in events:
		var event_type := str(event.get("type", "experience"))
		var target_id := str(event.get("target_id", ""))
		var tags: Array = [event_type]
		if event_type == "resource":
			tags.append("food")
		if not target_id.is_empty():
			tags.append(target_id)
		var memory_entry := LifeCore.memory_entry("experience", str(event.get("text", "Simulation event")), int(event.get("tick", state.tick)), 0.75, tags)
		if not target_id.is_empty():
			memory_entry["target_id"] = target_id
		problem = LifeCore.append_memory(profile.memory, memory_entry)
		if not problem.is_empty():
			return {"error": _fail("Could not record simulation memory: " + problem), "events": events}
	if action == "explore":
		state.rng_state = _rng.state
	problem = LifeCore.validate_simulation(state, str(profile.creature_id))
	if not problem.is_empty():
		return {"error": _fail(problem), "events": events}
	return {"error": "", "events": events}

func _decision_candidates() -> Array[Dictionary]:
	var state: Dictionary = profile.simulation
	var needs: Dictionary = state.needs
	var instincts: Dictionary = profile.instincts
	var social := _has_nearby_creature()
	state.social_applicable = social
	var scores := LifeCore.need_scores(needs, instincts, social, state.rules)
	var food := _nearest_available_object("food")
	var shelter := _nearest_available_object("shelter")
	var other := _nearest_other_creature()
	var candidates: Array[Dictionary] = []
	candidates.append(_system_candidate("seek_resources", float(scores.hunger) * (1.35 if not food.is_empty() else 0.2), str(food.get("id", ""))))
	candidates.append(_system_candidate("rest", maxf(float(scores.energy), float(scores.rest)) * 1.25))
	candidates.append(_system_candidate("respond_environment", float(scores.comfort) * (1.25 if not shelter.is_empty() else 0.75), str(shelter.get("id", ""))))
	candidates.append(_system_candidate("interact", float(scores.social) * 1.2, str(other.get("creature_id", ""))))
	candidates.append(_system_candidate("explore", float(scores.curiosity) * 0.8 + 0.04))
	candidates.append(_system_candidate("idle", 0.05))
	for goal in profile.goals:
		if str(goal.get("status", "active")) != "active":
			continue
		var kind := str(goal.get("kind", LifeCore.infer_goal_kind(str(goal.get("text", "")))))
		var action := kind if ACTION_CATALOG.has(kind) else "explore"
		var need_score := float(scores.get(action_to_need(action), 0.25))
		var score := float(goal.get("priority", 0.0)) * 1.35 + need_score * 0.25 + 0.05
		var target := ""
		if action == "seek_resources":
			target = str(food.get("id", ""))
		elif action == "interact":
			target = str(other.get("creature_id", ""))
		elif action in ["respond_environment", "rest"]:
			target = str(shelter.get("id", "")) if action == "respond_environment" else ""
		candidates.append({"action": action, "score": score, "goal_id": str(goal.id), "goal_text": str(goal.text), "priority": float(goal.priority), "source": "user", "target_id": target})
	# Deterministic tie-breaks make decisions independent of Dictionary iteration.
	candidates.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if not is_equal_approx(float(a.score), float(b.score)):
			return float(a.score) > float(b.score)
		if str(a.action) != str(b.action):
			return str(a.action) < str(b.action)
		return str(a.get("goal_id", "")) < str(b.get("goal_id", ""))
	)
	return candidates

func _system_candidate(action: String, score: float, target_id: String = "") -> Dictionary:
	return {"action": action, "score": score, "goal_id": "", "goal_text": str(ACTION_CATALOG.get(action, {}).get("goal", action)), "priority": 0.0, "source": "system", "target_id": target_id}

func action_to_need(action: String) -> String:
	match action:
		"rest": return "energy"
		"seek_resources": return "hunger"
		"respond_environment": return "comfort"
		"interact": return "social"
		"explore": return "curiosity"
		_: return "curiosity"

func _update_needs(action: String) -> void:
	var rules: Dictionary = profile.simulation.rules
	for key in LifeCore.NEED_KEYS:
		var rule: Dictionary = rules[key]
		_adjust_need(key, float(rule.drift))
		_adjust_need(key, float(rule.actions.get(action, 0.0)))
	# Comfort slowly tracks measured environment suitability; no subjective claim.
	var conditions: Dictionary = environment.get("conditions", {})
	var temperature_fit := 1.0 - absf(float(conditions.get("temperature", 0.5)) - 0.5) * 1.5
	var light_fit := 1.0 - absf(float(conditions.get("light", 0.5)) - 0.55) * 0.8
	var humidity_fit := 1.0 - absf(float(conditions.get("humidity", 0.5)) - 0.5) * 0.8
	var target_comfort := clampf((temperature_fit + light_fit + humidity_fit) / 3.0, 0.0, 1.0)
	var comfort_rule: Dictionary = rules.comfort
	var target_value := lerpf(float(comfort_rule.min), float(comfort_rule.max), target_comfort)
	var current := float(profile.simulation.needs.comfort)
	profile.simulation.needs.comfort = clampf(lerpf(current, target_value, 0.08), float(comfort_rule.min), float(comfort_rule.max))

func _adjust_need(key: String, amount: float) -> void:
	var rule: Dictionary = profile.simulation.rules[key]
	var current := float(profile.simulation.needs[key])
	profile.simulation.needs[key] = clampf(current + amount, float(rule.min), float(rule.max))

func configure_need_rule(key: String, minimum: float, maximum: float, drift: float, action_updates: Dictionary = {}) -> String:
	if profile.is_empty() or key not in LifeCore.NEED_KEYS:
		return _fail("Unknown need rule.")
	var candidate := {"min": minimum, "max": maximum, "drift": drift, "actions": action_updates.duplicate(true)}
	var rules: Dictionary = profile.simulation.rules.duplicate(true)
	rules[key] = candidate
	var problem := LifeCore.validate_need_rules(rules)
	if not problem.is_empty():
		return _fail(problem)
	profile.simulation.rules = rules
	var value := float(profile.simulation.needs[key])
	profile.simulation.needs[key] = clampf(value, minimum, maximum)
	error_message = ""
	return ""

func _execute_action(action: String, target_id: String) -> Dictionary:
	match action:
		"idle":
			return {"error": "", "target_id": "", "event": {}}
		"rest":
			return {"error": "", "target_id": target_id, "event": {}}
		"explore":
			var state: Dictionary = profile.simulation
			_rng.state = int(state.rng_state) if int(state.rng_state) != 0 else int(state.seed)
			var dx := _rng.randf_range(-1.0, 1.0)
			var dy := _rng.randf_range(-1.0, 1.0)
			var direction := Vector2(dx, dy).normalized()
			if direction.length_squared() == 0.0:
				direction = Vector2.RIGHT
			state.position.x = float(state.position.x) + direction.x * MOVEMENT_PER_TICK
			state.position.y = float(state.position.y) + direction.y * MOVEMENT_PER_TICK
			_clamp_position()
			return {"error": "", "target_id": "", "event": {"type": "exploration", "text": "Explored the habitat near %.1f, %.1f" % [state.position.x, state.position.y], "tick": state.tick, "target_id": ""}}
		"seek_resources":
			return _seek_object("food", target_id)
		"respond_environment":
			return _seek_object("shelter", target_id)
		"interact":
			if target_id.is_empty():
				return {"error": "", "target_id": "", "event": {}}
			var other := _nearest_other_creature()
			if other.is_empty():
				return {"error": "", "target_id": "", "event": {}}
			if _distance_to(other) > INTERACTION_DISTANCE:
				var current := Vector2(float(profile.simulation.position.x), float(profile.simulation.position.y))
				var destination := Vector2(float(other.x), float(other.y))
				var next := current.move_toward(destination, MOVEMENT_PER_TICK)
				profile.simulation.position = {"x": next.x, "y": next.y}
				_clamp_position()
				return {"error": "", "target_id": target_id, "event": {}}
			_adjust_need("social", 0.08)
			return {"error": "", "target_id": target_id, "event": {"type": "interaction", "text": "Interacted with nearby creature " + target_id, "tick": profile.simulation.tick, "target_id": target_id}}
		_:
			return {"error": _fail("Unregistered action: " + action), "events": []}

func _seek_object(kind: String, preferred_id: String) -> Dictionary:
	var target: Dictionary = {}
	for object in environment.get("objects", []):
		if str(object.get("kind", "")) != kind:
			continue
		if kind == "food" and int(profile.simulation.resource_cooldowns.get(str(object.id), 0)) > int(profile.simulation.tick):
			continue
		if not preferred_id.is_empty() and str(object.get("id", "")) == preferred_id:
			target = object
			break
		if target.is_empty() or _distance_to(object) < _distance_to(target):
			target = object
	if target.is_empty():
		if kind == "food":
			return {"error": "", "target_id": "", "event": {}}
		# No shelter: stay put while comfort slowly adapts to local conditions.
		return {"error": "", "target_id": "", "event": {}}
	var distance := _distance_to(target)
	var event: Dictionary = {}
	if distance <= ARRIVAL_DISTANCE:
		if kind == "food":
			_adjust_need("hunger", -0.42)
			profile.simulation.resource_cooldowns[str(target.id)] = int(profile.simulation.tick) + 8
			event = {"type": "resource", "text": "Found food resource " + str(target.id), "tick": profile.simulation.tick, "target_id": str(target.id)}
		else:
			_adjust_need("comfort", 0.15)
			event = {"type": "shelter", "text": "Reached shelter " + str(target.id), "tick": profile.simulation.tick, "target_id": str(target.id)}
	else:
		var destination := Vector2(float(target.x), float(target.y))
		var current := Vector2(float(profile.simulation.position.x), float(profile.simulation.position.y))
		var next := current.move_toward(destination, MOVEMENT_PER_TICK)
		profile.simulation.position = {"x": next.x, "y": next.y}
		_clamp_position()
	return {"error": "", "target_id": str(target.id), "event": event}

func _distance_to(value: Dictionary) -> float:
	var current := Vector2(float(profile.simulation.position.x), float(profile.simulation.position.y))
	return current.distance_to(Vector2(float(value.get("x", 0.0)), float(value.get("y", 0.0))))

func _nearest_available_object(kind: String) -> Dictionary:
	if kind == "food":
		for memory in LifeCore.retrieve_memories(profile.memory, "food resource", 8):
			if "food" not in memory.get("tags", []):
				continue
			var remembered_id := str(memory.get("target_id", ""))
			for object in environment.get("objects", []):
				if str(object.get("id", "")) == remembered_id and str(object.get("kind", "")) == "food" and int(profile.simulation.resource_cooldowns.get(remembered_id, 0)) <= int(profile.simulation.tick):
					return object
	var nearest: Dictionary = {}
	for object in environment.get("objects", []):
		if str(object.get("kind", "")) != kind:
			continue
		if kind == "food" and int(profile.simulation.resource_cooldowns.get(str(object.get("id", "")), 0)) > int(profile.simulation.tick):
			continue
		if nearest.is_empty() or _distance_to(object) < _distance_to(nearest):
			nearest = object
	return nearest

func _nearest_other_creature() -> Dictionary:
	var nearest: Dictionary = {}
	for placement in environment.get("placements", []):
		var creature_id := str(placement.get("creature_id", ""))
		if creature_id.is_empty() or creature_id == str(profile.creature_id):
			continue
		if nearest.is_empty() or _distance_to(placement) < _distance_to(nearest):
			nearest = placement
	return nearest

func _has_nearby_creature() -> bool:
	return not _nearest_other_creature().is_empty()

func _clamp_position() -> void:
	if profile.is_empty() or environment.is_empty():
		return
	var state: Dictionary = profile.simulation
	state.position.x = clampf(float(state.position.get("x", 0.0)), 0.0, float(environment.width))
	state.position.y = clampf(float(state.position.get("y", 0.0)), 0.0, float(environment.height))

func _goal_index(goal_id: String) -> int:
	for index in range(profile.goals.size()):
		if str(profile.goals[index].get("id", "")) == goal_id:
			return index
	return -1

func _goal_progress(goal: Dictionary, action: String) -> float:
	var kind := str(goal.get("kind", LifeCore.infer_goal_kind(str(goal.get("text", "")))))
	var progress := float(goal.get("progress", 0.0))
	if kind == action:
		progress += 0.25 if kind in ["explore", "custom"] else 0.2
	return clampf(progress, 0.0, 1.0)

func _goal_complete(goal: Dictionary) -> bool:
	var kind := str(goal.get("kind", LifeCore.infer_goal_kind(str(goal.get("text", "")))))
	if kind == "seek_resources":
		return float(profile.simulation.needs.hunger) <= 0.15
	if kind == "rest":
		return float(profile.simulation.needs.energy) >= 0.9 and float(profile.simulation.needs.rest) >= 0.9
	if kind == "interact":
		return float(profile.simulation.needs.social) >= 0.8
	if kind == "respond_environment":
		return float(profile.simulation.needs.comfort) >= 0.85
	return float(goal.get("progress", 0.0)) >= 1.0

func cancel_goal(goal_id: String) -> String:
	var index := _goal_index(goal_id)
	if index < 0:
		return _fail("Goal was not found.")
	var goal: Dictionary = profile.goals[index]
	if str(goal.status) in ["complete", "cancelled"]:
		return _fail("Goal is already terminal.")
	goal.status = "cancelled"
	if str(profile.simulation.active_goal_id) == goal_id:
		profile.simulation.active_goal_id = ""
		profile.simulation.current_behaviour = LifeCore.behaviour("idle", "", int(profile.simulation.tick))
		profile.simulation.current_goal = {"id": "need:idle", "text": "Observe the habitat", "priority": 0.0, "source": "system", "progress": 0.0}
	var result := LifeCore.append_memory(profile.memory, LifeCore.memory_entry("experience", "Cancelled goal: " + str(goal.text), int(profile.simulation.tick), 0.8, ["goal_cancelled", goal_id]))
	if not result.is_empty():
		return _fail(result)
	error_message = ""
	return ""

func select_decision() -> Dictionary:
	if profile.is_empty():
		return {"error": _fail("No simulation profile is bound.")}
	var candidates := _decision_candidates()
	if candidates.is_empty():
		return {"error": _fail("No valid deterministic action is available.")}
	# Prior experience is queried before selection. A remembered resource gets
	# deterministic tie preference only if that same resource still exists.
	var relevant := LifeCore.retrieve_memories(profile.memory, "food resource", 8)
	for memory in relevant:
		if "food" in memory.get("tags", []):
			var remembered_id := str(memory.get("target_id", ""))
			if not remembered_id.is_empty():
				for index in range(candidates.size()):
					if candidates[index].action == "seek_resources" and candidates[index].target_id == remembered_id:
						candidates[index].score = float(candidates[index].score) + 0.001
						candidates.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
							if not is_equal_approx(float(a.score), float(b.score)):
								return float(a.score) > float(b.score)
							return str(a.action) < str(b.action)
						)
						break
			break
	return {"error": "", "decision": candidates[0].duplicate(true), "memories_consulted": relevant.size()}

func observe_state() -> Dictionary:
	if profile.is_empty():
		return {"error": _fail("No simulation profile is bound.")}
	return {
		"error": "",
		"tick": int(profile.simulation.tick),
		"position": profile.simulation.position.duplicate(true),
		"needs": profile.simulation.needs.duplicate(true),
		"environment": {"id": environment.id, "name": environment.name, "conditions": environment.conditions.duplicate(true)},
		"visible_objects": environment.objects.duplicate(true),
		"nearby_entities": environment.placements.duplicate(true),
	}
