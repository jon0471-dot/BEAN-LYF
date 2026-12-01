extends RefCounted
## Creature-owned deterministic cognitive cycle. This is not language generation:
## without an actual configured provider, it reports rule-based life reasoning.
const LifeCore = preload("res://scripts/life/life_core.gd")
const Systems = preload("res://scripts/life/creature_life_systems.gd")


static func cycle(profile: Dictionary, observation: Dictionary, query: String = "") -> Dictionary:
	var problem := Systems.validate_profile_data(profile)
	if not problem.is_empty():
		return {"status": "error", "error": problem}
	problem = LifeCore.validate_perception(observation)
	if not problem.is_empty():
		return {"status": "error", "error": "Habitat observation rejected: " + problem}
	var creature_id := str(profile.creature_id)
	var stages: Array[String] = []
	stages.append(
		(
			"PERCEIVE: %d visible object(s), %d nearby entity/entities; conditions validated"
			% [observation.visible_objects.size(), observation.nearby_entities.size()]
		)
	)
	var needs: Dictionary = profile.simulation.needs
	var traits: Array[String] = []
	for trait_name in str(profile.identity.attributes.get("traits", "")).split(","):
		if not trait_name.strip_edges().is_empty():
			traits.append(trait_name.strip_edges())
	stages.append(
		(
			"INTERPRET: hunger %.2f, energy %.2f, mood %.2f; traits=%s"
			% [
				float(needs.hunger),
				float(needs.energy),
				float(profile.development.mood),
				", ".join(PackedStringArray(traits))
			]
		)
	)
	var recalled: Array[Dictionary] = []
	if not query.strip_edges().is_empty():
		recalled = Systems.retrieve_knowledge(profile, query, 3)
	if recalled.is_empty():
		recalled = LifeCore.retrieve_memories(profile.memory, query, 3)
	stages.append("RECALL: %d creature-scoped memory item(s) matched" % recalled.size())
	var skill_names: Array[String] = []
	for skill in profile.skills:
		if float(skill.mastery) > 0.0:
			skill_names.append(str(skill.name))
	stages.append(
		(
			"REASON: deterministic need/goal policy; learned skills=%s"
			% (", ".join(skill_names) if not skill_names.is_empty() else "none yet")
		)
	)
	var action := "idle"
	if float(needs.hunger) > 0.68:
		action = "seek_resources"
	elif float(needs.energy) < 0.28 or float(needs.rest) < 0.22:
		action = "rest"
	elif float(needs.comfort) < 0.3:
		action = "respond_environment"
	elif float(needs.curiosity) > 0.72:
		action = "explore"
	elif float(needs.social) < 0.3:
		action = "interact"
	var priority := "high" if action in ["seek_resources", "rest"] else "normal"
	stages.append("PLAN: one bounded in-app action '%s' (%s priority)" % [action, priority])
	var proposal := Systems.propose_task(
		profile,
		"Autonomous care cycle for " + str(profile.identity.name),
		"Respond to current creature needs",
		action
	)
	if not proposal.error.is_empty():
		return {"status": "error", "error": proposal.error}
	var task_id := str(proposal.task.id)
	stages.append("CHECK PERMISSIONS: capability '%s' allowed by safe in-app catalog" % action)
	var execution := Systems.execute_task(profile, task_id)
	if not execution.error.is_empty():
		return {"status": "error", "error": execution.error, "stages": stages}
	stages.append("ACT: " + str(execution.task.result))
	stages.append("OBSERVE RESULT: updated persistent need/development state")
	stages.append(
		"LEARN: recorded task outcome for owner review; no foundation-model weights changed"
	)
	return {
		"status": "completed",
		"creature_id": creature_id,
		"action": action,
		"task_id": task_id,
		"stages": stages,
		"recalled": recalled,
		"reasoning_mode": "deterministic_life_policy_not_language_model",
		"provider_state": "No language-model output was requested by this life cycle.",
	}
