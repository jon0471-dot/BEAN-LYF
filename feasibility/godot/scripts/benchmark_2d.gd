extends Node2D
## Fixed workload: three moving bodies, twelve fixed obstacles and four walls.

const ACTOR = preload("res://scripts/actor_2d.gd")

func _ready() -> void:
	_add_box(Vector2(640, 36), Vector2(1200, 16))
	_add_box(Vector2(640, 684), Vector2(1200, 16))
	_add_box(Vector2(40, 360), Vector2(16, 664))
	_add_box(Vector2(1240, 360), Vector2(16, 664))
	for i in range(12):
		_add_box(Vector2(250 + (i % 4) * 260, 220 + int(i / 4) * 140), Vector2(50, 35))
	for i in range(3):
		var actor := ACTOR.new()
		actor.name = "Actor%d" % i
		actor.position = Vector2(150 + i * 150, 105)
		actor.direction = Vector2(1.0 if i % 2 == 0 else -1.0, 0.45 + i * 0.2).normalized()
		add_child(actor)

func _add_box(at: Vector2, size: Vector2) -> void:
	var body := StaticBody2D.new()
	body.position = at
	body.collision_layer = 1
	body.collision_mask = 1
	var rectangle := RectangleShape2D.new()
	rectangle.size = size
	var collider := CollisionShape2D.new()
	collider.shape = rectangle
	body.add_child(collider)
	var visual := Polygon2D.new()
	visual.color = Color(0.28, 0.36, 0.44)
	var half := size / 2.0
	visual.polygon = PackedVector2Array([Vector2(-half.x, -half.y), Vector2(half.x, -half.y), Vector2(half.x, half.y), Vector2(-half.x, half.y)])
	body.add_child(visual)
	add_child(body)
