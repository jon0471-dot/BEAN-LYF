extends SceneTree
## M4 fixed-step simulation regression suite. All persistence uses the test
## runner's isolated user-data directory; no live user files are touched.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const SimulationEngine = preload("res://scripts/life/simulation_engine.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const LifeStore = preload("res://scripts/data/life_store.gd")
const Repository = preload("res://scripts/data/repository.gd")
const CreatureSystems = preload("res://scripts/life/creature_life_systems.gd")
const CreatureBrain = preload("res://scripts/life/creature_brain.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const CreatureReview = preload("res://scripts/creature/creature_review.gd")
const CreatureTypedCatalog = preload("res://scripts/creature/creature_catalog.gd")

var passed := 0
var failed := 0

func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var test_root := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var user_path := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if test_root.is_empty() or not user_path.begins_with(test_root + "/"):
		push_error("Unsafe M4 test user-data directory")
		quit(2)
		return
	var base := "user://m4_life_core_checks"
	var repository := Repository.new(base.path_join("creatures"), base.path_join("life"), base.path_join("environments"), base.path_join("assets"))
	var creature := Blueprint.fresh()
	creature.name = "M4 Test Creature"
	creature.description = "A deterministic simulation fixture."
	creature.components.append(Blueprint.component("body"))
	var saved_creature: Dictionary = repository.save_creature(creature, 0)
	check(saved_creature.get("error", "") == "", "test creature saves through existing repository")
	var loaded_profile: Dictionary = repository.get_life_profile(creature.id)
	check(loaded_profile.get("error", "") == "", "profile is created for saved creature")
	var profile: Dictionary = loaded_profile.profile
	check(profile.identity.id == creature.id and profile.identity.name == creature.name, "life identity follows stable blueprint identity")
	check(profile.simulation.creature_id == creature.id, "simulation state pins the stable creature ID")
	check(LifeCore.validate_simulation(profile.simulation, creature.id).is_empty(), "fresh simulation state validates")
	var signed_rng_profile: Dictionary = profile.simulation.duplicate(true)
	signed_rng_profile.rng_state = -1
	check(LifeCore.validate_simulation(signed_rng_profile, creature.id).is_empty(), "signed deterministic RNG state validates")
	var legacy_blueprint := Blueprint.fresh()
	legacy_blueprint.schema = Blueprint.LEGACY_VERSION
	legacy_blueprint.components.append(Blueprint.component("body"))
	legacy_blueprint.components[0].erase("parent_id")
	legacy_blueprint.components[0].erase("rotation")
	legacy_blueprint.erase("animations")
	var migrated_blueprint: Dictionary = Blueprint.migrate(legacy_blueprint)
	check(Blueprint.validate(migrated_blueprint).is_empty(), "M4 accepts migrated blueprint v1 through existing migration")
	check(migrated_blueprint.id == legacy_blueprint.id and migrated_blueprint.components[0].id == legacy_blueprint.components[0].id, "blueprint migration preserves stable identity and component IDs")
	check(legacy_blueprint.schema == Blueprint.LEGACY_VERSION, "blueprint migration does not mutate legacy source data")

	# Need update and deterministic goal selection.
	profile.simulation.needs = {"energy": 1.0, "hunger": 0.98, "rest": 1.0, "curiosity": 0.0, "comfort": 1.0, "social": 1.0}
	var world := EnvironmentData.fresh("Need test habitat")
	world.objects.append(EnvironmentData.world_object("food", world.width * 0.5, world.height * 0.5))
	var engine := SimulationEngine.new()
	check(engine.bind(profile, world) == "", "engine binds valid profile and environment")
	var initial_hunger := float(profile.simulation.needs.hunger)
	var one_step: Dictionary = engine.step_once()
	check(one_step.error.is_empty() and int(profile.simulation.tick) == 1, "one fixed step advances exactly one tick")
	check(float(profile.simulation.needs.hunger) < initial_hunger, "available food satisfies hunger need")
	check(profile.simulation.current_behaviour.action == "seek_resources", "high hunger selects resource-seeking behaviour")
	check(not profile.memory.entries.is_empty(), "resource event is recorded as memory")
	check(LifeCore.retrieve_memories(profile.memory, "food resource", 4).size() > 0, "decision memory can be retrieved by relevant query")
	var remembered: Dictionary = engine.select_decision()
	check(remembered.error.is_empty() and int(remembered.memories_consulted) > 0, "decision selection consults previous experiences")

	# Goal priority, progress, completion and cancellation.
	var goal_profile: Dictionary = repository.get_life_profile(creature.id).profile
	goal_profile.simulation.needs = {"energy": 1.0, "hunger": 0.0, "rest": 1.0, "curiosity": 0.0, "comfort": 1.0, "social": 1.0}
	goal_profile.goals = [LifeCore.goal("goal-explore", "Explore the habitat", 1.0)]
	var goal_engine := SimulationEngine.new()
	check(goal_engine.bind(goal_profile, EnvironmentData.fresh("Goal habitat")) == "", "goal engine binds")
	var decision: Dictionary = goal_engine.select_decision()
	check(decision.error.is_empty() and decision.decision.goal_id == "goal-explore", "highest-priority active goal wins deterministic selection")
	for _tick in range(4):
		var goal_step: Dictionary = goal_engine.step_once()
		check(goal_step.error.is_empty(), "high-priority explore goal step completes")
	check(goal_profile.goals[0].status == "complete" and is_equal_approx(float(goal_profile.goals[0].progress), 1.0), "goal progress reaches completion state")
	goal_profile.goals.append(LifeCore.goal("goal-cancel", "Find food", 0.3))
	check(goal_engine.cancel_goal("goal-cancel") == "" and goal_profile.goals[1].status == "cancelled", "goal cancellation is explicit and persisted in profile")

	# Behaviour rules: rest, explore, interaction and environmental response.
	var behaviour_profile: Dictionary = repository.get_life_profile(creature.id).profile
	var behaviour_world := EnvironmentData.fresh("Behaviour habitat")
	behaviour_profile.simulation.needs = {"energy": 0.0, "hunger": 0.0, "rest": 0.0, "curiosity": 0.0, "comfort": 1.0, "social": 1.0}
	var rest_engine := SimulationEngine.new()
	check(rest_engine.bind(behaviour_profile, behaviour_world) == "", "rest engine binds")
	check(rest_engine.step_once().error.is_empty() and behaviour_profile.simulation.current_behaviour.action == "rest", "low energy selects rest")

	var explore_profile: Dictionary = repository.get_life_profile(creature.id).profile
	explore_profile.simulation.needs = {"energy": 1.0, "hunger": 0.0, "rest": 1.0, "curiosity": 1.0, "comfort": 1.0, "social": 1.0}
	var explore_engine := SimulationEngine.new()
	check(explore_engine.bind(explore_profile, EnvironmentData.fresh("Explore habitat")) == "", "explore engine binds")
	var old_position: Dictionary = explore_profile.simulation.position.duplicate(true)
	check(explore_engine.step_once().error.is_empty() and explore_profile.simulation.current_behaviour.action == "explore", "high curiosity selects explore")
	check(explore_profile.simulation.position != old_position, "exploration changes position with seeded movement")

	var social_profile: Dictionary = repository.get_life_profile(creature.id).profile
	social_profile.simulation.needs = {"energy": 1.0, "hunger": 0.0, "rest": 1.0, "curiosity": 0.0, "comfort": 1.0, "social": 0.0}
	var social_world := EnvironmentData.fresh("Social habitat")
	social_world.placements.append(EnvironmentData.placement("00000000-0000-4000-8000-000000000099", social_world.width * 0.5, social_world.height * 0.5))
	var social_engine := SimulationEngine.new()
	check(social_engine.bind(social_profile, social_world) == "", "social engine binds")
	check(social_engine.step_once().error.is_empty() and social_profile.simulation.current_behaviour.action == "interact", "social need selects interaction when another entity is nearby")
	check(bool(social_profile.simulation.social_applicable), "social need is applicable when another creature is present")

	var comfort_profile: Dictionary = repository.get_life_profile(creature.id).profile
	comfort_profile.simulation.needs = {"energy": 1.0, "hunger": 0.0, "rest": 1.0, "curiosity": 0.0, "comfort": 0.0, "social": 1.0}
	var comfort_world := EnvironmentData.fresh("Shelter habitat")
	comfort_world.objects.append(EnvironmentData.world_object("shelter", comfort_world.width * 0.5, comfort_world.height * 0.5))
	comfort_world.conditions.temperature = 1.0
	var comfort_engine := SimulationEngine.new()
	check(comfort_engine.bind(comfort_profile, comfort_world) == "", "comfort engine binds")
	check(comfort_engine.step_once().error.is_empty() and comfort_profile.simulation.current_behaviour.action == "respond_environment", "environment mismatch selects responsive shelter behaviour")

	# Fixed-step clock, pause/resume and configurable simulation speed.
	var clock_profile: Dictionary = repository.get_life_profile(creature.id).profile
	var clock_engine := SimulationEngine.new()
	check(clock_engine.bind(clock_profile, EnvironmentData.fresh("Clock habitat")) == "", "clock engine binds")
	check(clock_engine.start() == "", "simulation starts")
	check(int(clock_engine.advance(0.5).ticks) == 0, "half a simulation second does not tick early")
	clock_engine.pause()
	check(int(clock_engine.advance(2.0).ticks) == 0, "paused simulation does not advance")
	check(clock_engine.start() == "", "simulation resumes")
	check(int(clock_engine.advance(0.5).ticks) == 1, "pause/resume preserves fixed-step accumulator")
	check(clock_engine.set_speed(2.0) == "", "simulation speed can be changed")
	check(int(clock_engine.advance(0.5).ticks) == 1, "2x speed advances one tick per half wall-second")
	check(not clock_engine.set_speed(3.0).is_empty(), "unsupported speed is rejected")
	check(int(clock_profile.simulation.tick) == 2, "clock tests leave exact tick count")

	# Reproducible seeded replay across independent engines.
	var replay_a: Dictionary = repository.get_life_profile(creature.id).profile
	replay_a.simulation.seed = 1234567
	replay_a.simulation.rng_state = 1234567
	replay_a.simulation.needs = {"energy": 1.0, "hunger": 0.0, "rest": 1.0, "curiosity": 1.0, "comfort": 1.0, "social": 1.0}
	var replay_b: Dictionary = replay_a.duplicate(true)
	var replay_world := EnvironmentData.fresh("Replay habitat")
	var replay_engine_a := SimulationEngine.new()
	var replay_engine_b := SimulationEngine.new()
	check(replay_engine_a.bind(replay_a, replay_world) == "" and replay_engine_b.bind(replay_b, replay_world) == "", "replay engines bind")
	for _tick in range(32):
		var replay_step_a: Dictionary = replay_engine_a.step_once()
		var replay_step_b: Dictionary = replay_engine_b.step_once()
		var replay_steps_ok: bool = replay_step_a.get("error", "").is_empty() and replay_step_b.get("error", "").is_empty()
		check(replay_steps_ok, "paired deterministic replay steps: A=%s B=%s" % [str(replay_step_a.get("error", "")), str(replay_step_b.get("error", ""))])
		if not replay_steps_ok:
			break
	check(JSON.stringify(replay_a.simulation) == JSON.stringify(replay_b.simulation), "same controlled seed reproduces full simulation state")
	check(JSON.stringify(replay_a.memory) == JSON.stringify(replay_b.memory), "same controlled seed reproduces memory events")
	check(LifeCore.stable_seed(creature.id) == int(profile.simulation.seed), "identity-derived default seed is stable")

	# Versioned life profile save/load and v1 migration preserve identity.
	var life_store: RefCounted = repository.life
	var saved_profile: Dictionary = repository.get_life_profile(creature.id).profile
	saved_profile.simulation.tick = 17
	saved_profile.identity.attributes = {"habitat": "woodland", "temperament": "curious"}
	var saved: Dictionary = life_store.save(saved_profile, 0)
	check(saved.get("error", "") == "" and int(saved.get("revision", 0)) == 1, "simulation state persists through existing life snapshot store")
	var restarted_store := LifeStore.new(base.path_join("life"))
	var reloaded: Dictionary = restarted_store.load_latest(creature.id)
	check(reloaded.get("error", "") == "" and int(reloaded.profile.simulation.tick) == 17, "simulation state restores after repository/store restart")
	check(reloaded.profile.identity.id == creature.id and reloaded.profile.identity.name == creature.name, "identity survives profile reload")
	check(reloaded.profile.identity.attributes.habitat == "woodland", "editable identity attributes survive persistence")

	var legacy_id := "00000000-0000-4000-8000-000000000088"
	var legacy_profile := {"schema": 1, "creature_id": legacy_id, "instincts": LifeCore.instincts(), "goals": [LifeCore.goal("legacy-goal", "Explore", 0.6)], "memory": {"identity_id": legacy_id, "entries": [LifeCore.memory_entry("experience", "old event", 3)], "autonomy": "supervised"}}
	var legacy_folder := base.path_join("legacy_life").path_join(legacy_id)
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(legacy_folder))
	var legacy_file := FileAccess.open(legacy_folder.path_join("snapshot_%020d.json" % 1), FileAccess.WRITE)
	legacy_file.store_string(JSON.stringify(legacy_profile))
	legacy_file.close()
	var legacy_store := LifeStore.new(base.path_join("legacy_life"))
	var migrated: Dictionary = legacy_store.load_latest(legacy_id)
	check(migrated.get("error", "") == "" and int(migrated.profile.schema) == 3, "legacy life profile schema v1 migrates in memory to v3")
	check(migrated.profile.simulation.creature_id == legacy_id and migrated.profile.memory.entries[0].text == "old event", "migration preserves identity and prior memory")
	var reread: Dictionary = legacy_store.load_latest(legacy_id)
	check(reread.get("error", "").is_empty() and str(reread.profile.memory.entries[0].id) == str(migrated.profile.memory.entries[0].id), "legacy memory identity is deterministic across independent loads")
	var repeated: Dictionary = LifeCore.migrate_profile(migrated.profile)
	check(str(repeated.memory.entries[0].id) == str(migrated.profile.memory.entries[0].id), "repeated migration preserves the assigned memory ID")
	var migrated_save: Dictionary = legacy_store.save(migrated.profile, int(migrated.revision))
	check(migrated_save.get("error", "") == "" and int(migrated_save.revision) == 2, "migrated v1 profile writes a new v3 snapshot without overwriting history")

	var invalid_profile: Dictionary = profile.duplicate(true)
	invalid_profile.simulation.needs.energy = 2.0
	check(not life_store.validate(invalid_profile).is_empty(), "invalid/incomplete simulation values are rejected before save")
	check(not LifeCore.validate_simulation({"schema": 1}, creature.id).is_empty(), "incomplete restored simulation state reports an error")
	check(LifeCore.validate_goals([LifeCore.goal("x", "ok", 0.5), LifeCore.goal("x", "duplicate", 0.4)]) != "", "duplicate goal identities are rejected")
	var configurable_profile: Dictionary = repository.get_life_profile(creature.id).profile
	var configurable_engine := SimulationEngine.new()
	check(configurable_engine.bind(configurable_profile, EnvironmentData.fresh("Rules habitat")) == "", "configurable rule engine binds")
	check(configurable_engine.configure_need_rule("hunger", 0.0, 0.5, 0.05, {}) == "", "need range and drift can be configured")
	configurable_profile.simulation.needs.hunger = 0.3
	check(configurable_engine.step_once().error.is_empty(), "configured need rule step runs")
	check(is_equal_approx(float(configurable_profile.simulation.needs.hunger), 0.35), "configured drift is applied within configured range")
	check(not configurable_engine.configure_need_rule("unknown", 0.0, 1.0, 0.0).is_empty(), "unknown need rules are rejected")

	# M5.2 creature care, consented knowledge, behavior learning and safe actions.
	var care_profile: Dictionary = repository.get_life_profile(creature.id).profile
	care_profile.simulation.needs.hunger = 0.9
	var care_before: float = care_profile.simulation.needs.hunger
	var fed: Dictionary = CreatureSystems.feed(care_profile, "berry", "berry")
	check(fed.error.is_empty() and float(care_profile.simulation.needs.hunger) < care_before, "physical feeding reduces hunger and records an experience")
	check(float(care_profile.development.trust) > 0.0 and float(care_profile.development.bonding) > 0.0, "care interaction develops creature trust and bonding")
	check(CreatureSystems.advance_tick(care_profile).is_empty() and float(care_profile.development.thirst) > 0.2, "simulation tick advances persistent thirst and wellbeing")
	var denied_knowledge: Dictionary = CreatureSystems.introduce_knowledge(care_profile, "Owner note", "Private fact", false)
	check(not denied_knowledge.error.is_empty() and care_profile.knowledge.is_empty(), "knowledge ingestion without explicit owner consent is rejected")
	var added_knowledge: Dictionary = CreatureSystems.introduce_knowledge(care_profile, "Owner's field note", "Moonflowers open at night", true)
	check(added_knowledge.error.is_empty() and care_profile.knowledge.size() == 1, "owner-approved knowledge is stored with provenance")
	check(CreatureSystems.retrieve_knowledge(care_profile, "moonflowers night", 2).size() == 1, "knowledge retrieval remains scoped to the selected creature")
	var knowledge_id := str(added_knowledge.knowledge.id)
	check(CreatureSystems.forget_knowledge(care_profile, knowledge_id).is_empty() and care_profile.knowledge.is_empty(), "owner can explicitly forget knowledge and its linked memory")
	var lesson: Dictionary = CreatureSystems.teach_skill(care_profile, "gentle greeting", "Greet calmly", "owner returns", "approach slowly")
	check(lesson.error.is_empty() and care_profile.skills.size() == 1, "owner example creates a persistent behavioral skill")
	var lesson_result: Dictionary = CreatureSystems.record_practice(care_profile, str(lesson.skill_id), "owner returns", true, "Gentle response")
	check(lesson_result.error.is_empty() and float(lesson_result.mastery) > 0.0, "owner-reviewed practice advances skill mastery")
	check(care_profile.skills[0].successes == 1 and care_profile.skills[0].examples.size() == 1, "skill example and feedback counters persist")
	var safe_task: Dictionary = CreatureSystems.propose_task(care_profile, "Take a rest", "Recover energy", "rest")
	check(safe_task.error.is_empty() and safe_task.task.permission == "allowed_safe_in_app", "safe in-app task is permitted")
	check(CreatureSystems.execute_task(care_profile, str(safe_task.task.id)).error.is_empty(), "safe in-app task executes as bounded Life Core action")
	var blocked_task: Dictionary = CreatureSystems.propose_task(care_profile, "Run code", "Execute arbitrary code", "execute_code")
	check(blocked_task.error.is_empty() and blocked_task.task.status == "awaiting_approval", "consequential task waits for explicit approval")
	check(not CreatureSystems.execute_task(care_profile, str(blocked_task.task.id)).error.is_empty(), "consequential task does not run without owner approval")
	var denied_execution: Dictionary = CreatureSystems.execute_task(care_profile, str(blocked_task.task.id), true)
	check(not denied_execution.error.is_empty() and care_profile.agent_tasks.back().status == "denied", "approval cannot grant an unsupported shell or code capability")
	var brain_profile: Dictionary = repository.get_life_profile(creature.id).profile
	brain_profile.simulation.needs.hunger = 0.95
	var cycle: Dictionary = CreatureBrain.cycle(brain_profile, LifeCore.perception(), "")
	check(cycle.status == "completed" and cycle.action == "seek_resources", "embedded cognitive cycle selects action from creature needs")
	check(cycle.reasoning_mode == "deterministic_life_policy_not_language_model" and cycle.stages.size() >= 7, "cognitive cycle describes each stage without claiming model inference")
	check(not brain_profile.agent_tasks.is_empty(), "cognitive action leaves an owner-visible persistent task audit")
	check(life_store.validate(care_profile).is_empty(), "M5.2 care, knowledge, skills, tasks and memory validate as a life snapshot")
	var care_saved: Dictionary = life_store.save(care_profile, 1)
	check(care_saved.error.is_empty(), "M5.2 creature-centric records persist through existing revisioned LifeStore")
	var care_reloaded: Dictionary = LifeStore.new(base.path_join("life")).load_latest(creature.id)
	check(care_reloaded.error.is_empty() and care_reloaded.profile.skills.size() == 1 and care_reloaded.profile.agent_tasks.size() == 2, "care state, skills and audited tasks survive application restart")

	# Typed structured review/correction blueprint is distinct from the legacy Forge format.
	var typed := TypedBlueprint.fresh("Review Creature")
	check(TypedBlueprint.validate(typed).is_empty(), "typed creature blueprint validates before review")
	var corrected: Dictionary = CreatureReview.correct_field(typed, "personality.temperament", "calm and affectionate")
	check(corrected.error.is_empty() and corrected.blueprint.personality.temperament == "calm and affectionate", "typed creature draft supports validated manual correction")
	check(not TypedBlueprint.validate({"schema": 1}).is_empty(), "malformed typed creature blueprints fail closed")
	var draft: Dictionary = CreatureReview.draft_from_prompt("A gentle turquoise curious creature with two eyes")
	var draft_valid: bool = str(draft.get("error", "")).is_empty()
	check(draft_valid and draft.get("generation_mode", "") == "local_editable_draft_not_model_generation" and str(draft.get("provider_state", "")).contains("No configured language model"), "local parser preview is labeled honestly and never claims inference")
	if not draft_valid:
		check(false, "local typed creature draft returned a validation error: " + str(draft.get("error", "missing error detail")))
	else:
		var unsafe_project: Dictionary = draft.project.duplicate(true)
		unsafe_project.specification.proportions.body_width = 21.0
		var unsafe_typed: Dictionary = TypedBlueprint.from_project(unsafe_project)
		check(not TypedBlueprint.validate(unsafe_typed).is_empty(), "typed creature projection does not sanitize out-of-range body proportions")
		var reviewed_projection: Dictionary = CreatureReview.to_forge_blueprint(draft.blueprint, draft.project)
		check(reviewed_projection.error.is_empty() and reviewed_projection.blueprint.id == draft.blueprint.id, "reviewed typed creature projects into existing stable-ID Forge collection format")
		var instantiated: Dictionary = repository.save_creature(reviewed_projection.blueprint, 0)
		check(instantiated.error.is_empty(), "reviewed creature is saved in existing collection repository")
		var typed_life: Dictionary = repository.get_life_profile(draft.blueprint.id)
		var typed_profile: Dictionary = typed_life.profile
		typed_profile.identity.attributes = {"species": draft.blueprint.species, "traits": "curious", "habitat": draft.blueprint.body.habitat, "preference_food": "berry", "needs_profile": JSON.stringify(draft.blueprint.needs_profile)}
		var habitat_created: Dictionary = repository.create_environment("Typed Creature Habitat")
		typed_profile.simulation.environment_id = habitat_created.environment.id
		typed_profile.simulation.position = {"x": habitat_created.environment.width * 0.5, "y": habitat_created.environment.height * 0.5}
		var typed_life_saved: Dictionary = repository.save_life_profile(typed_profile, int(typed_life.revision))
		habitat_created.environment.placements.append(EnvironmentData.placement(str(draft.blueprint.id), typed_profile.simulation.position.x, typed_profile.simulation.position.y))
		var habitat_saved: Dictionary = repository.environments.save(habitat_created.environment, int(habitat_created.revision))
		var typed_archive: Dictionary = CreatureTypedCatalog.save_creature(draft.blueprint, typed_profile, 0)
		check(typed_life_saved.error.is_empty() and habitat_saved.error.is_empty() and typed_archive.error.is_empty(), "typed creature, life state and habitat placement persist together through existing stores")
		var placed_habitat: Dictionary = repository.environments.load_latest(habitat_created.environment.id)
		check(placed_habitat.error.is_empty() and placed_habitat.environment.placements.size() == 1 and placed_habitat.environment.placements[0].creature_id == draft.blueprint.id, "creature instantiation creates a persistent habitat placement")
		var typed_reloaded: Dictionary = CreatureTypedCatalog.load_creature(str(draft.blueprint.id))
		check(typed_reloaded.error.is_empty(), "complete typed blueprint archive survives reload: " + str(typed_reloaded.get("error", "")))
		if typed_reloaded.error.is_empty():
			check(typeof(typed_reloaded.blueprint.body.anatomy.fins) == TYPE_INT and typed_reloaded.blueprint.body.anatomy.fins == draft.blueprint.body.anatomy.fins, "typed archive normalizes persisted anatomy counts without changing appearance")

	print("M5.2 LIFE CORE: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)
