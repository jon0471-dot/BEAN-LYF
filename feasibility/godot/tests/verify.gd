extends SceneTree
## Headless smoke assertions. Not a renderer, performance, or Windows test.

var passed := 0
var failed := 0

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if ok:
		passed += 1
		print("PASS ", name)
	else:
		failed += 1
		printerr("FAIL ", name)

func _run() -> void:
	var packed_2d := load("res://scenes/benchmark_2d.tscn") as PackedScene
	var packed_3d := load("res://scenes/benchmark_3d.tscn") as PackedScene
	_check(packed_2d != null and packed_3d != null, "load both scenes")
	if packed_2d == null or packed_3d == null:
		quit(1)
		return
	var scene_2d := packed_2d.instantiate()
	root.add_child(scene_2d)
	await physics_frame
	await process_frame
	_check(scene_2d.get_child_count() == 19, "2D has 16 static bodies and 3 actors")
	var actor = scene_2d.get_node("Actor0")
	var player := actor.get_node("AnimationPlayer") as AnimationPlayer
	_check(player.current_animation == "move", "moving animation selected")
	player.seek(0.3, true)
	_check(actor.get_node("Visual").scale.is_equal_approx(Vector2(1.12, 0.88)), "move animation drives visual scale")
	actor.speed = 0.0
	await physics_frame
	await physics_frame
	_check(player.current_animation == "idle", "idle transition")
	_check(player.is_playing(), "idle animation remains active")
	actor.position = Vector2(100, 600)
	actor.direction = Vector2.LEFT
	actor.speed = 1500.0
	for i in range(8):
		await physics_frame
	_check(player.current_animation == "move", "movement transition")
	_check(actor.collision_count > 0 and actor.direction.x > 0, "actor bounces at left wall")
	_check(actor.position.x >= 64.0, "actor remains inside left wall in test")
	scene_2d.queue_free()
	await process_frame
	var scene_3d := packed_3d.instantiate()
	root.add_child(scene_3d)
	await physics_frame
	await physics_frame
	_check(scene_3d.actors.size() == 3, "3D contains three moving meshes")
	_check(scene_3d.elapsed > 0.0, "3D fixed-step update advances")
	var first_position: Vector3 = scene_3d.actors[0].position
	for i in range(5):
		await physics_frame
	_check(not scene_3d.actors[0].position.is_equal_approx(first_position), "3D actor position changes")
	scene_3d.queue_free()
	await process_frame
	print("RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
