extends CharacterBody2D
## A deliberately simple collision/animation workload, not creature intelligence.

var direction := Vector2(1.0, 0.45).normalized()
var speed := 150.0
var collision_count := 0
var _player: AnimationPlayer

func _ready() -> void:
	collision_layer = 1
	collision_mask = 1
	var shape := CircleShape2D.new()
	shape.radius = 18.0
	var collider := CollisionShape2D.new()
	collider.shape = shape
	add_child(collider)
	var visual := Polygon2D.new()
	visual.name = "Visual"
	visual.color = Color(0.22, 0.9, 0.8)
	visual.polygon = PackedVector2Array([Vector2(-18, -12), Vector2(0, -18), Vector2(18, -12), Vector2(18, 12), Vector2(0, 18), Vector2(-18, 12)])
	add_child(visual)
	_player = AnimationPlayer.new()
	_player.name = "AnimationPlayer"
	_player.root_node = NodePath("..")
	add_child(_player)
	var library := AnimationLibrary.new()
	library.add_animation("idle", _make_animation(Vector2.ONE, Vector2.ONE))
	library.add_animation("move", _make_animation(Vector2(1.0, 1.0), Vector2(1.12, 0.88)))
	_player.add_animation_library("", library)
	_player.play("move")

func _make_animation(start: Vector2, middle: Vector2) -> Animation:
	var animation := Animation.new()
	animation.length = 0.6
	animation.loop_mode = Animation.LOOP_LINEAR
	var track := animation.add_track(Animation.TYPE_VALUE)
	animation.track_set_path(track, NodePath("Visual:scale"))
	animation.track_insert_key(track, 0.0, start)
	animation.track_insert_key(track, 0.3, middle)
	animation.track_insert_key(track, 0.6, start)
	return animation

func _physics_process(delta: float) -> void:
	var animation_name := "idle" if direction.is_zero_approx() or speed <= 0.0 else "move"
	if _player.current_animation != animation_name:
		_player.play(animation_name, 0.12)
	if animation_name == "idle":
		return
	var hit := move_and_collide(direction * speed * delta)
	if hit:
		collision_count += 1
		direction = direction.bounce(hit.get_normal()).normalized()
