extends SceneTree
## M2 extended checks: animation sampling, Life Core contracts, environment data.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const AnimationData = preload("res://scripts/forge/animation.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
var passed := 0
var failed := 0
func check(ok: bool, message: String) -> void:
	if ok: passed += 1; print("PASS ", message)
	else: failed += 1; printerr("FAIL ", message)
func _initialize() -> void:
	call_deferred("_run")
func _run() -> void:
	var root_path := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if root_path.is_empty() or not data.begins_with(root_path + "/"):
		printerr("Unsafe test user-data directory")
		quit(2)
		return
	# Animation presets and deterministic sampling.
	var model := Blueprint.fresh()
	model.components.append(Blueprint.component("body"))
	model.components.append(Blueprint.component("eye"))
	for preset_name in ["idle", "blink", "bob", "turn", "move", "interact"]:
		var created: Dictionary = AnimationData.preset(preset_name, model)
		check(not created.is_empty(), "preset '%s' builds" % preset_name)
		model.animations.append(created)
	check(Blueprint.validate(model).is_empty(), "all six presets validate together")
	var bob: Dictionary = model.animations[2]
	var at_start: Dictionary = AnimationData.sample(bob, 0.0)
	var at_mid: Dictionary = AnimationData.sample(bob, 0.5)
	var at_end: Dictionary = AnimationData.sample(bob, 1.0)
	var body_id: String = model.components[0].id
	check(is_equal_approx(float(at_start[body_id].y), 0.0), "bob starts at base Y")
	check(is_equal_approx(float(at_mid[body_id].y), -14.0), "bob peaks at midpoint")
	check(is_equal_approx(float(at_end[body_id].y), 0.0), "bob returns at end")
	var wrapped: Dictionary = AnimationData.sample(bob, 2.5)
	check(is_equal_approx(float(wrapped[body_id].y), float(at_mid[body_id].y)), "looping sample wraps deterministically")
	var interact: Dictionary = model.animations[5]
	var clamped: Dictionary = AnimationData.sample(interact, 99.0)
	check(is_equal_approx(float(clamped[body_id].x), 0.0), "non-looping sample clamps past end")
	var blink: Dictionary = model.animations[1]
	var blink_mid: Dictionary = AnimationData.sample(blink, 0.1)
	var eye_id: String = model.components[1].id
	check(is_equal_approx(float(blink_mid[eye_id].height), 2.0), "blink closes eye at keyframe")
	check(AnimationData.preset("bob", Blueprint.fresh()).is_empty(), "preset without body returns empty")
	var bad_anim := model.duplicate(true)
	bad_anim.animations[0].tracks[0].component_id = Blueprint.uuid()
	check(not Blueprint.validate(bad_anim).is_empty(), "animation track with unknown component rejected")
	bad_anim = model.duplicate(true)
	bad_anim.animations[0].tracks[0].property = "color"
	check(not Blueprint.validate(bad_anim).is_empty(), "unsupported animation property rejected")
	bad_anim = model.duplicate(true)
	bad_anim.animations[0].duration = 0.0
	check(not Blueprint.validate(bad_anim).is_empty(), "zero-duration animation rejected")
	# Life Core contracts (no simulation claimed).
	var identity: Dictionary = LifeCore.identity(model)
	check(identity.id == model.id and identity.name == model.name, "life identity derives from blueprint")
	var memory := {"identity_id": model.id, "entries": [LifeCore.memory_entry("experience", "saw a wing", 7)], "autonomy": "supervised"}
	check(LifeCore.validate_memory(memory).is_empty(), "valid memory validates")
	var bad_memory := memory.duplicate(true)
	bad_memory.autonomy = "free"
	check(not LifeCore.validate_memory(bad_memory).is_empty(), "invalid autonomy rejected")
	check(LifeCore.validate_instincts(LifeCore.instincts()).is_empty(), "default instincts validate")
	var bad_instincts := LifeCore.instincts()
	bad_instincts.curiosity = 2.0
	check(not LifeCore.validate_instincts(bad_instincts).is_empty(), "out-of-range instinct rejected")
	check(LifeCore.validate_goals([LifeCore.goal("g1", "explore", 0.8)]).is_empty(), "valid goal validates")
	check(not LifeCore.observe(identity, {}).error.is_empty(), "observe reports not implemented")
	check(not LifeCore.decide(identity, memory, {}).error.is_empty(), "decide reports not implemented")
	check(not LifeCore.learn(identity, {}).error.is_empty(), "learn reports not implemented")
	# Environment data contract.
	var env: Dictionary = EnvironmentData.fresh("Test meadow")
	check(EnvironmentData.validate(env).is_empty(), "fresh environment validates")
	env.surfaces.append(EnvironmentData.surface("ground", 0.0, 200.0, 800.0, 40.0))
	env.obstacles.append(EnvironmentData.obstacle(100.0, 100.0, 50.0, 50.0))
	env.objects.append(EnvironmentData.world_object("food", 50.0, 50.0))
	env.placements.append(EnvironmentData.placement(model.id, 10.0, 20.0))
	check(EnvironmentData.validate(env).is_empty(), "populated environment validates")
	var bad_env := env.duplicate(true)
	bad_env.width = 10.0
	check(not EnvironmentData.validate(bad_env).is_empty(), "undersized environment rejected")
	bad_env = env.duplicate(true)
	bad_env.conditions.light = 5.0
	check(not EnvironmentData.validate(bad_env).is_empty(), "out-of-range condition rejected")
	bad_env = env.duplicate(true)
	bad_env.objects[0].kind = "portal"
	check(not EnvironmentData.validate(bad_env).is_empty(), "unknown object kind rejected")
	print("M2 RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
