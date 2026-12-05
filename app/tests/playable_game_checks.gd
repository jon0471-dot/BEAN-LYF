extends SceneTree
## Runs under app/run_checks.py's disposable user-data root. Real Godot test;
## never operate against an owner's normal user:// directory.
const Forge = preload("res://scripts/forge/blueprint.gd")
var passed := 0
var failed := 0

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("PLAYABLE: " + label)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var scene: PackedScene = load("res://scenes/playable.tscn")
	var app: Variant = scene.instantiate()
	root.add_child(app)
	await process_frame
	app.name_input.text = "Meadow " + Forge.uuid().substr(0, 6)
	app.color_picker.select(2)
	app.trait_picker.select(2)
	app.plan_picker.select(0)
	app._create_creature()
	check(not app.profile.is_empty(), "create and place a creature in the meadow")
	if app.profile.is_empty():
		app.queue_free()
		quit(1)
		return
	var id: String = str(app.profile.creature_id)
	var before: float = float(app.profile.simulation.needs.hunger)
	app._act("feed")
	check(float(app.profile.simulation.needs.hunger) < before, "feeding changes authoritative hunger")
	var mood: float = float(app.profile.development.mood)
	app._act("play")
	check(float(app.profile.development.mood) > mood, "playing changes mood")
	var saved_position := Vector2(155, 220)
	app._move_to(saved_position)
	for i in range(5):
		app._process(0.25)
	check(not is_equal_approx(float(app.profile.simulation.position.x), 400.0), "tapped destination causes stepwise movement")
	check(app.life_revision > 0 and app.typed_revision > 0, "life and typed archive revisions published")
	check(app._save(), "save a moved creature and its interactions")
	var saved_tick: int = int(app.profile.simulation.tick)
	var saved_mood: float = float(app.profile.development.mood)
	var saved_x: float = float(app.profile.simulation.position.x)
	app.queue_free()
	await process_frame
	var reopened: Variant = scene.instantiate()
	root.add_child(reopened)
	await process_frame
	reopened._reload_collection(id)
	check(not reopened.profile.is_empty() and str(reopened.profile.creature_id) == id, "restart reopens same UUID")
	if not reopened.profile.is_empty():
		check(int(reopened.profile.simulation.tick) >= saved_tick and is_equal_approx(float(reopened.profile.development.mood), saved_mood), "tick and care state survive restart")
		check(is_equal_approx(float(reopened.profile.simulation.position.x), saved_x) and not reopened.world.is_empty(), "habitat position and world survive restart")
		check(reopened._save(), "repeated checkpoint succeeds")
	reopened.queue_free()
	print("PLAYABLE GAME: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)
