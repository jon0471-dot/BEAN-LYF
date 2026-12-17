extends Node3D
## Runtime joint rig. Its persistent input is plain data, never an executable scene.

const Geometry := preload("res://rig/geometry.gd")
const Parts := preload("res://rig/parts.gd")
const SIDES := [-1.0, 1.0]
const ALIASES := {
	"happy": "happiness", "excited": "excitement", "curious": "curiosity",
	"surprised": "surprise", "confused": "confusion", "focused": "concentration",
	"sad": "sadness", "angry": "anger", "frustrated": "frustration",
	"scared": "fear", "shy": "shyness", "confident": "confidence",
	"empathetic": "empathy", "playful": "playfulness", "calm": "calmness",
	"sleepy": "sleepiness", "laugh": "laughter", "cry": "crying",
	"praise": "happiness", "criticism": "sadness", "success": "excitement",
	"failure": "confusion", "error": "confusion", "creating": "concentration",
	"working": "concentration", "idle": "calmness", "talking": "speaking",
}
# Eyelids, brow angle, nod, tilt, arm elevation, jaw, frown, bounce.
const EXPRESSIONS := {
	"calmness":      [1.00,  0.03,  0.00,  0.00, 0.04, 0.00, 0.00, 0.00],
	"happiness":     [0.82,  0.05, -0.07,  0.11, 0.55, 0.32, 0.00, 0.40],
	"excitement":    [1.12,  0.01, -0.16, -0.05, 1.85, 0.93, 0.00, 1.00],
	"curiosity":     [1.08, -0.20,  0.06,  0.23, 0.25, 0.20, 0.12, 0.00],
	"surprise":      [1.22, -0.11, -0.13,  0.00, 1.03, 1.00, 0.52, 0.26],
	"confusion":     [0.90, -0.33,  0.05, -0.23, 0.62, 0.05, 0.82, 0.00],
	"concentration": [0.77,  0.27,  0.10,  0.00, 0.06, 0.00, 0.55, 0.00],
	"sadness":       [0.74, -0.48,  0.23, -0.03, 0.00, 0.00, 1.00, 0.00],
	"anger":         [0.74,  0.53,  0.17,  0.00, 0.43, 0.22, 1.00, 0.10],
	"frustration":   [0.63,  0.39, -0.01, -0.09, 0.81, 0.19, 0.91, 0.00],
	"fear":          [1.16, -0.46, -0.04,  0.08, 0.71, 0.52, 0.93, 0.00],
	"shyness":       [0.78, -0.10,  0.19,  0.15, 0.00, 0.00, 0.19, 0.00],
	"confidence":    [0.87,  0.18, -0.18, -0.09, 0.42, 0.02, 0.06, 0.00],
	"empathy":       [0.95, -0.34,  0.13,  0.12, 0.23, 0.01, 0.30, 0.00],
	"playfulness":   [0.96,  0.09, -0.09, -0.24, 1.02, 0.42, 0.00, 0.65],
	"sleepiness":    [0.09, -0.09,  0.24,  0.15, 0.00, 0.01, 0.37, 0.00],
	"laughter":      [0.16, -0.01, -0.18,  0.10, 0.55, 0.99, 0.00, 0.80],
	"crying":        [0.44, -0.42,  0.16, -0.06, 0.01, 0.72, 1.00, 0.18],
	"thinking":      [0.89,  0.15, -0.06,  0.16, 0.03, 0.00, 0.40, 0.00],
	"listening":     [1.05, -0.04,  0.05, -0.12, 0.08, 0.00, 0.20, 0.00],
	"speaking":      [1.00, -0.01,  0.00,  0.00, 0.31, 0.00, 0.10, 0.00],
}

var emotion := "calmness"
var skeleton: Skeleton3D
var mouth: MeshInstance3D
var _geo := Geometry.new()
var _eyes: Array[Dictionary] = []
var _arms: Array[int] = []
var _ears: Array[Node3D] = []
var _wings: Array[int] = []
var _tail := -1
var _chest: int
var _neck: int
var _torso_y := 1.0
var _speed := 1.0
var _phase := 0.0
var _elapsed := 0.0
var _gaze := Vector2.ZERO
var _target := Vector2.ZERO
var _speech := 0.0
var _jaw := 0.0
var _pose: Array = EXPRESSIONS.calmness.duplicate()
var _fur: StandardMaterial3D
var _trim: StandardMaterial3D
var _cream: StandardMaterial3D
var _ink: StandardMaterial3D
var _brass: StandardMaterial3D
var _power := 0.89
var _shape := Vector3(0.99, 0.82, 0.79)
var _robot := false
var _tone := Color.WHITE


static func _pivot(parent: Node3D, label: String, at: Vector3) -> Node3D:
	var node := Node3D.new()
	node.name = label
	node.position = at
	parent.add_child(node, true)
	return node


func _joint(label: String, parent_index: int, at: Vector3) -> BoneAttachment3D:
	var index := skeleton.add_bone(label)
	skeleton.set_bone_parent(index, parent_index)
	skeleton.set_bone_rest(index, Transform3D(Basis.IDENTITY, at))
	skeleton.reset_bone_pose(index)
	var anchor := BoneAttachment3D.new()
	anchor.name = label + "Anchor"
	skeleton.add_child(anchor)
	anchor.bone_idx = index
	return anchor


static func _color(spec: Dictionary, key: String, default_color: String) -> Color:
	var value := Color.from_string(str(spec.get(key, default_color)), Color(default_color))
	value.a = 1.0
	return value


func build(spec: Dictionary) -> void:
	if is_instance_valid(skeleton):
		skeleton.free()
	_eyes.clear()
	_arms.clear()
	_ears.clear()
	_wings.clear()
	_tail = -1
	_geo = Geometry.new()
	_elapsed = 0.0
	_phase = fposmod(float(spec.get("seed", 42)), 1009.0) / 1009.0 * TAU
	_speed = clampf(float(spec.get("speed", 1.0)), 0.25, 2.5)
	_pose = EXPRESSIONS.calmness.duplicate()
	_speech = 0.0
	_jaw = 0.0
	react("calmness")
	_robot = bool(spec.get("robot", false))
	_tone = _color(spec, "color", "#73dec4")
	var rough := clampf(float(spec.get("skin_roughness", 0.30 if _robot else 0.68)), 0.1, 1.0)
	_fur = _geo.surface(_tone, rough, 0.36 if _robot else 0.0)
	_trim = _geo.surface(_color(spec, "accent", "#ffac59"), 0.48)
	_cream = _geo.surface(_color(spec, "belly", "#fff3d9"), 0.63)
	_ink = _geo.surface(Color("#192235"), 0.45)
	_brass = _geo.surface(Color("#ffce66"), 0.25, 0.38)
	var shape := str(spec.get("face_shape", "square" if _robot else "round"))
	_shape = Vector3(0.87, 0.89, 0.79) if shape == "oval" else Vector3(0.99, 0.82, 0.79)
	_power = 0.55 if shape == "square" else 0.89
	var b := clampf(float(spec.get("body_scale", 1.0)), 0.65, 1.3)
	var h := clampf(float(spec.get("head_scale", 1.0)), 0.65, 1.3)
	var leg := clampf(float(spec.get("leg_length", 1.0)), 0.65, 1.3)
	var ear := clampf(float(spec.get("ear_length", 1.0)), 0.65, 1.3)
	_torso_y = 0.40 * leg + 0.61 * b
	var rise := 0.61 * b + 0.56 * h
	var extra := 0.83 * ear if spec.get("ears", "long") == "long" else 0.45
	var height := _torso_y + rise + h * (_shape.y + extra)
	skeleton = Skeleton3D.new()
	skeleton.name = "Lifeform"
	skeleton.scale = Vector3.ONE * minf(1.0, 3.95 / height)
	add_child(skeleton)
	var chest := _joint("Spine", -1, Vector3.UP * _torso_y)
	_chest = chest.bone_idx
	var neck := _joint("Head", _chest, Vector3.UP * rise)
	_neck = neck.bone_idx
	var body := _pivot(chest, "Torso", Vector3.ZERO)
	body.scale = Vector3.ONE * b
	var head := _pivot(neck, "Face", Vector3.ZERO)
	head.scale = Vector3.ONE * h
	_build_body(body, spec)
	_build_limbs(spec, b, leg)
	_build_face(head, spec)
	_build_crown(head, spec, ear)
	if spec.has("parts"):
		var palette := {"color": _tone, "accent": _trim.albedo_color,
			"belly": _cream.albedo_color, "eyes": _color(spec, "eyes", "#18445a")}
		var fit := Parts.attach(spec.parts, head, body, _torso_y + rise, _torso_y, _geo, palette)
		skeleton.scale = Vector3.ONE * minf(skeleton.scale.y, fit)
	_process(0.0)


func _build_body(body: Node3D, spec: Dictionary) -> void:
	var cloth := _fur
	var path := str(spec.get("texture_path", ""))
	var local := path.is_absolute_path() and not path.replace("\\", "/").begins_with("//")
	if local and path.get_extension().to_lower() in ["png", "jpg", "jpeg", "webp"]:
		if FileAccess.file_exists(path):
			var image := Image.load_from_file(path)
			if image != null and not image.is_empty():
				while maxi(image.get_width(), image.get_height()) > 1024:
					image.shrink_x2()
				cloth = _fur.duplicate()
				cloth.albedo_texture = ImageTexture.create_from_image(image)
	_geo.part(body, "Coat", Vector3.ZERO, Vector3(0.64, 0.77, 0.56), cloth,
		0.60 if _robot else 0.93, 0.13, 40)
	_geo.part(body, "Bib", Vector3(0, -0.07, 0.315), Vector3(0.49, 0.60, 0.277),
		_cream, 0.78 if _robot else 0.95, 0.10, 32)
	if _robot:
		_geo.part(body, "Battery", Vector3(0, -0.12, 0.593), Vector3(0.23, 0.093, 0.035), _ink, 0.39)
		for i in range(3):
			_geo.part(body, "Cell", Vector3(-0.117 + i * 0.117, -0.12, 0.631),
				Vector3(0.038, 0.05, 0.015), _geo.surface(_tone, 0.3, 0.1, 0.6), 0.53)
	if spec.get("scarf", true):
		var collar := _pivot(body, "Scarf", Vector3(0, 0.49, 0))
		collar.rotation.z = -0.075
		var dark := _geo.surface(_trim.albedo_color.darkened(0.18))
		_geo.part(collar, "Fold", Vector3(0, -0.08, 0), Vector3(0.662, 0.159, 0.596), dark, 0.78, 0, 32)
		_geo.part(collar, "Cowl", Vector3(0, 0.033, 0), Vector3(0.687, 0.183, 0.618), _trim, 0.78, 0, 32)
		var ribbon := _geo.part(collar, "Ribbon", Vector3(0.428, -0.363, 0.489),
			Vector3(0.131, 0.35, 0.077), _trim, 0.49, 0.10)
		ribbon.rotation.z = 0.23
		_geo.part(ribbon, "Stripe", Vector3(0, -0.59, 0.865), Vector3(1.021, 0.085, 0.23), _cream, 0.42)
		_geo.part(collar, "Knot", Vector3(0.369, -0.103, 0.545),
			Vector3(0.173, 0.176, 0.122), _trim, 0.77)
		_geo.part(collar, "Pin", Vector3(0.37, -0.11, 0.655),
			Vector3(0.10, 0.10, 0.047), _brass)
		_geo.part(collar, "Bean", Vector3(0.374, -0.11, 0.699),
			Vector3(0.038, 0.063, 0.011), dark).rotation.z = -0.54


func _build_limbs(spec: Dictionary, b: float, leg: float) -> void:
	var arms := clampi(int(spec.get("arms", 2)), 0, 8)
	var legs := clampi(int(spec.get("legs", 2)), 0, 8)
	var reach := b * clampf(float(spec.get("arm_length", 1.0)), 0.65, 1.3)
	for i in range(arms):
		var side := -1.0 if i % 2 == 0 else 1.0
		var row := floorf(i * 0.5)
		var arm := _joint("Shoulder%d" % i, _chest, Vector3(
			side * (0.518 + 0.035 * row), 0.215 - row * 0.187, -row * 0.18) * b)
		_arms.append(arm.bone_idx)
		var thickness := b * (0.83 if arms > 2 else 1.0)
		_geo.part(arm, "Sleeve", Vector3(0, -0.26 * reach, 0),
			Vector3(0.192 * thickness, 0.402 * reach, 0.208 * thickness),
			_fur, 0.58 if _robot else 0.97, -0.08, 24)
		if _robot:
			_geo.part(arm, "Hinge", Vector3.ZERO, Vector3.ONE * 0.20 * thickness, _ink)
		var wrist := _joint("Wrist%d" % i, arm.bone_idx, Vector3(0, -0.576 * reach, 0.054 * b))
		_geo.part(wrist, "Mitten", Vector3.ZERO, Vector3(0.18, 0.164, 0.19) * thickness,
			_trim if _robot else _cream, 0.66 if _robot else 0.95)
		_geo.part(wrist, "Thumb", Vector3(-0.103 * side, 0.016, 0.114) * thickness,
			Vector3(0.085, 0.112, 0.078) * thickness, _trim if _robot else _cream)
	for i in range(legs):
		var angle := TAU * i / legs
		var side := cos(angle) if legs > 1 else 0.0
		var spread := 0.49 if legs > 2 else 0.309
		var pos := Vector3(side * b * spread, 0.405 * leg, sin(angle) * b * 0.43)
		var ankle := _joint("Leg%d" % i, -1, pos)
		var width := minf(1.0, b) * (0.69 if legs > 2 else 1.0)
		_geo.part(ankle, "Shin", Vector3(0, 0.04, 0),
			Vector3(0.219 * width, 0.298 * leg, 0.229 * width), _fur, 0.82)
		var foot := _geo.part(ankle, "Boot", Vector3(0, -0.209 * leg, 0.092),
			Vector3(0.262 * width, 0.197 * leg, 0.351 * width),
			_trim if _robot else _fur, 0.50 if _robot else 0.79, 0.06, 24)
		foot.rotation.y = side * 0.115
		_geo.part(foot, "Toe", Vector3(0, -0.105, 0.634), Vector3(0.898, 0.795, 0.542),
			_cream, 0.71 if _robot else 0.90, 0, 32)
	if spec.get("tail", true):
		var tail := _joint("Tail", _chest, Vector3(0.28, -0.21, -0.38) * b)
		_tail = tail.bone_idx
		for i in range(6):
			var t := i / 5.0
			var tip := i == 5
			var p := Vector3(0.864 * sin(t * 1.89), 0.72 * t * t, -0.219 * t) * b
			var radius := 0.154 + 0.066 * t
			_geo.part(tail, "Plume", p, Vector3.ONE * radius * b, _cream if tip else _fur)
	if spec.get("wings", false):
		for side: float in SIDES:
			var wing := _joint("Wing%d" % _wings.size(), _chest, Vector3(side * 0.38, 0.07, -0.30) * b)
			_wings.append(wing.bone_idx)
			for i in range(4):
				var length := (0.84 - i * 0.121) * b
				var angle := 0.94 + 0.237 * i
				var feather := _geo.part(wing, "Feather",
					Vector3(side * sin(angle), cos(angle), 0.04 * i) * length,
					Vector3(0.194 * b, length, 0.122 * b),
					_cream if i % 2 == 0 else _trim, 0.96, 0.22, 24)
				feather.rotation.z = -side * angle


func _front(x: float, y: float) -> float:
	var q := 2.0 / _power
	var u := absf(x / (_shape.x * (1 - 0.054 * y / _shape.y)))
	var v := absf(y / _shape.y)
	return _shape.z * pow(maxf(0.0, 1.0 - pow(u, q) - pow(v, q)), 1.0 / q)


func _face_anchor(head: Node3D, label: String, x: float, y: float, offset := 0.0) -> Node3D:
	var pivot := _pivot(head, label, Vector3(x, y, _front(x, y) + offset))
	var dx := _front(x - 0.005, y) - _front(x + 0.005, y)
	var dy := _front(x, y - 0.005) - _front(x, y + 0.005)
	var n := Vector3(dx, dy, 0.01).normalized()
	pivot.quaternion = Quaternion(Vector3.BACK, n)
	return pivot


func _build_face(head: Node3D, spec: Dictionary) -> void:
	_geo.part(head, "Skull", Vector3.ZERO, _shape, _fur, _power, 0.054, 56)
	var eye_color := _color(spec, "eyes", "#18445a")
	var iris := _geo.surface(eye_color, 0.21, 0.09, 0.15 if _robot else 0.0)
	var deep := _geo.surface(eye_color.lerp(Color("#080e21"), 0.76), 0.22)
	var gleam := _geo.surface(Color("#fffdf7"), 0.16, 0.0, 0.55)
	var water := _geo.surface(Color("#73c4fa"), 0.12, 0.22, 0.16)
	var blush := _geo.surface(Color("#ff978b").lerp(_tone, 0.15))
	var n := clampi(int(spec.get("eye_count", 2)), 0, 5)
	var radius := 1.17 if n == 1 else minf(1.0, 2.08 / maxf(n, 1.0))
	for i in range(n):
		var side := 2.0 * i / (n - 1) - 1.0 if n > 1 else 0.0
		var x := side * (0.37 if n < 3 else 0.57) * _shape.x
		var y := 0.044 + (1.0 - absf(side)) * 0.090
		var mount := _face_anchor(head, "EyeSocket", x, y, 0.008)
		mount.scale = Vector3.ONE * radius
		var eye := _pivot(mount, "Lid", Vector3.ZERO)
		var power := 0.55 if _robot else 0.94
		_geo.part(eye, "Liner", Vector3.ZERO, Vector3(0.184, 0.239, 0.079), _ink, power, -0.03, 28)
		var pupil := _pivot(eye, "Gaze", Vector3(0, -0.009, 0.037))
		_geo.part(pupil, "Iris", Vector3.ZERO, Vector3(0.167, 0.212, 0.074), iris, power, 0, 28)
		_geo.part(pupil, "Pupil", Vector3(0, 0.031, 0.031), Vector3(0.139, 0.162, 0.063), deep, power, 0, 28)
		_geo.part(pupil, "Spark", Vector3(-0.052, 0.105, 0.092),
			Vector3(0.055, 0.058, 0.023), gleam)
		_geo.part(pupil, "Pinpoint", Vector3(0.069, -0.047, 0.087),
			Vector3(0.024, 0.025, 0.013), gleam)
		var brow := _face_anchor(head, "BrowAnchor", x, y + 0.325 * radius, 0.009)
		var line := _geo.part(brow, "Brow", Vector3.ZERO, Vector3(0.117, 0.034, 0.024) * radius, _ink)
		var drop := _geo.part(mount, "Tear", Vector3(side * 0.073, -0.266, 0.009),
			Vector3(0.045, 0.106, 0.041), water, 0.98, 0.41)
		_eyes.append({"eye":eye, "gaze":pupil, "brow":line, "side":side, "drop":drop})
	if spec.get("nose", true):
		var nose := _face_anchor(head, "Bridge", 0, -0.120, 0.003)
		_geo.part(nose, "Nose", Vector3.ZERO, Vector3(0.078, 0.052, 0.047), _ink, 0.88, -0.34)
		_geo.part(nose, "Glint", Vector3(-0.021, 0.018, 0.041), Vector3(0.016, 0.008, 0.008), gleam)
	mouth = _geo.mouth(head, _geo.surface(Color.WHITE, 0.75), _front)
	for side: float in SIDES:
		var cheek := _face_anchor(head, "Cheek", side * _shape.x * 0.594, -0.206, 0.003)
		_geo.part(cheek, "Blush", Vector3.ZERO, Vector3(0.128, 0.063, 0.021),
			_trim if _robot else blush, 0.51 if _robot else 0.95)
		if spec.get("spots", true):
			for j in range(3):
				var x := _shape.x * side * (0.691 + j * 0.067)
				var y := 0.061 + 0.080 * sin(j * 2.02)
				var spot := _face_anchor(head, "Freckle", x, y)
				_geo.part(spot, "Dot", Vector3.ZERO, Vector3(0.041, 0.045, 0.023) * (1 - j * 0.12), _cream)
	if spec.get("spots", true) and not spec.get("hair", false):
		for i in range(3):
			var x := float(i - 1) * 0.141
			var mark := _face_anchor(head, "Mark", x, 0.558 - absf(x) * 0.21)
			_geo.part(mark, "Petal", Vector3.ZERO, Vector3(0.047, 0.091, 0.021),
				_cream, 0.94, 0.15).rotation.z = -x * 2.0


func _build_crown(head: Node3D, spec: Dictionary, length: float) -> void:
	var style := str(spec.get("ears", "long")).to_lower()
	for side: float in SIDES:
		if style != "none":
			var anchor := _pivot(head, "EarBase", Vector3(side * _shape.x * 0.499, 0.532, -0.066))
			_ears.append(anchor)
			var ear := _pivot(anchor, "Ear", Vector3.ZERO)
			var size := Vector3(0.253, 0.601 * length, 0.209)
			var angle := 0.34
			var taper := -0.112
			match style:
				"round":
					size = Vector3(0.348, 0.329 * length, 0.23)
					angle = 0.69
				"pointed":
					size = Vector3(0.293, 0.413 * length, 0.21)
					taper = 0.56
					angle = 0.42
				"floppy":
					anchor.position.x *= 1.56
					size = Vector3(0.245, 0.607 * length, 0.222)
					angle = 2.61
					taper = 0.02
			ear.rotation.z = -side * angle
			var center := Vector3.UP * size.y * 0.806
			_geo.part(ear, "Shell", center, size, _fur, 0.91, taper, 48)
			_geo.part(ear, "Lining", center + Vector3(0, 0.003, size.z * 0.735),
				size * Vector3(0.659, 0.744, 0.404), _trim, 0.94, taper, 44)
			_geo.part(ear, "Inlay", center + Vector3(0, 0.02, size.z * 0.938),
				size * Vector3(0.481, 0.565, 0.27), _geo.surface(_trim.albedo_color.lightened(0.35)),
				0.95, taper, 40)
		if spec.get("horns", false):
			var horn := _pivot(head, "Horn", Vector3(side * 0.40, 0.612, 0.241))
			horn.rotation.z = -side * 0.22
			_geo.part(horn, "HornTip", Vector3(0, 0.215, 0), Vector3(0.141, 0.293, 0.134),
				_brass, 0.86, 0.55)
			_geo.part(horn, "Carving", Vector3(0, 0.133, 0), Vector3(0.171, 0.037, 0.161), _cream)
		if spec.get("antennae", false):
			var mast := _pivot(head, "Antenna", Vector3(side * 0.146, 0.68, -0.060))
			mast.rotation.z = -side * 0.27
			_geo.part(mast, "Stem", Vector3(0, 0.229, 0), Vector3(0.031, 0.264, 0.031), _ink, 0.72)
			_geo.part(mast, "Beacon", Vector3(0, 0.493, 0), Vector3.ONE * 0.109,
				_geo.surface(_trim.albedo_color, 0.21, 0.15, 0.45))
	if spec.get("hair", false):
		var hair := _geo.surface(_color(spec, "hair_color", _trim.albedo_color.to_html(false)))
		for i in range(5):
			var x := (i - 2) * 0.207
			var y := 0.649 - absf(x) * 0.23
			var tuft := _face_anchor(head, "Fringe", x, y)
			_geo.part(tuft, "Tuft", Vector3.ZERO, Vector3(0.155, 0.299 - 0.124 * absf(x), 0.107),
				hair, 0.88, -0.207, 24).rotation.z = -0.56 + i * 0.045


func react(label: String) -> void:
	var key := label.strip_edges().to_lower()
	key = ALIASES.get(key, key)
	emotion = key if EXPRESSIONS.has(key) else "calmness"


func set_speech(amount: float) -> void:
	_speech = clampf(amount, 0, 1)


func look_at_point(x: float, y: float) -> void:
	_target = Vector2(clampf(x, -1, 1), clampf(y, -1, 1))


func _process(delta: float) -> void:
	if not is_instance_valid(skeleton):
		return
	_elapsed += delta * _speed
	var t := _elapsed + _phase
	var ease := 1.0 - exp(-10.0 * delta)
	var goal: Array = EXPRESSIONS[emotion]
	for i in range(goal.size()):
		_pose[i] = lerpf(_pose[i], goal[i], ease)
	var watch := _target
	if emotion == "thinking":
		watch = Vector2(0.66, -0.81)
	elif emotion == "shyness":
		watch = Vector2(-0.52, 0.93)
	_gaze = _gaze.lerp(watch, ease)
	var breath := sin(t * 2.125)
	var lift: float = _pose[7] * absf(sin(t * 5.775))
	var tremor := sin(t * 27.0) * 0.035 if emotion == "fear" else 0.0
	# Hip and foot bones stay planted while upper-body joints breathe and gesture.
	skeleton.set_bone_pose_position(_chest, Vector3(
		0.025 * sin(t * 1.29) + tremor, _torso_y + 0.026 * breath + 0.089 * lift, 0))
	skeleton.set_bone_pose_rotation(_chest, Quaternion.from_euler(Vector3(
		0.013 * breath, 0.061 * sin(t * 0.99), _pose[3] * 0.18)))
	var nod := 0.041 * sin(t * 6.4) if emotion in ["listening", "speaking"] else 0.0
	skeleton.set_bone_pose_rotation(_neck, Quaternion.from_euler(Vector3(
		_pose[2] + 0.031 * sin(t * 1.37) + _gaze.y * 0.123 + nod,
		0.094 * sin(t * 1.03) + _gaze.x * 0.207, _pose[3] + 0.037 * sin(t * 1.81))))
	for i in range(_arms.size()):
		var side := -1.0 if i % 2 == 0 else 1.0
		var pulse := sin(t * 2.99 + i)
		var angle: float = 0.224 + _pose[4] + floorf(i * 0.5) * 0.28 + pulse * (0.055 + _pose[7] * 0.22)
		var reach := -0.28
		if emotion == "speaking" and i % 2 == 0:
			reach -= 0.45 + 0.29 * pulse
		if emotion == "thinking" and i == 0:
			reach = -1.65
			angle = -0.46
		skeleton.set_bone_pose_rotation(_arms[i], Quaternion.from_euler(Vector3(reach, 0, side * angle)))
	for i in range(_ears.size()):
		var side := -1.0 if i % 2 == 0 else 1.0
		_ears[i].rotation.z = side * (0.067 * sin(t * 2.38 + i) - 0.37 * _pose[6] + 0.118 * lift)
		_ears[i].rotation.x = 0.104 * sin(t * 1.61 + i)
	for i in range(_wings.size()):
		var side := -1.0 if i == 0 else 1.0
		var flap: float = sin(t * 3.49) * 0.28 + sin(t * 8.99) * 0.17 * _pose[7]
		skeleton.set_bone_pose_rotation(_wings[i], Quaternion.from_euler(Vector3(0, side * (0.35 + flap), side * flap)))
	if _tail >= 0:
		skeleton.set_bone_pose_rotation(_tail, Quaternion.from_euler(Vector3(
			0.05, 0.26 + 0.29 * sin(t * 2.38), 0.10 + 0.16 * sin(t * 3.87) + 0.15 * lift)))
	# Keep frame zero open in the saved GLB as well as the portrait.
	var blink_time := _elapsed + fposmod(_phase, 2.43)
	var blink := smoothstep(0.012, 0.105, absf(fposmod(blink_time, 3.71) - 2.82))
	for eye in _eyes:
		var lid: float = _pose[0] * blink
		if emotion == "playfulness" and eye.side > 0.0:
			lid *= 0.095
		eye.eye.scale.y = maxf(0.07, lid)
		eye.gaze.position.x = 0.026 * _gaze.x
		eye.gaze.position.y = -0.009 - 0.027 * _gaze.y
		eye.brow.rotation.z = eye.side * _pose[1]
		eye.brow.position.y = 0.172 * (_pose[0] - 0.93)
		eye.drop.visible = emotion == "crying"
		eye.drop.position.y = -0.173 - 0.233 * fposmod(t * 1.4, 1.0)
	_jaw = lerpf(_jaw, _speech, 1.0 - exp(-34.0 * delta))
	mouth.set_blend_shape_value(0, maxf(_pose[5], _jaw))
	mouth.set_blend_shape_value(1, _pose[6])


func export_glb(path: String) -> Error:
	if not is_instance_valid(skeleton) or path.get_extension().to_lower() != "glb":
		return ERR_INVALID_PARAMETER
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	# Keep an explicit scene root so the glTF scene references every root joint.
	# Exclude invisible tear meshes for readers without KHR_node_visibility.
	var detached: Array[Array] = []
	for eye in _eyes:
		if not eye.drop.visible:
			var parent: Node = eye.drop.get_parent()
			parent.remove_child(eye.drop)
			detached.append([parent, eye.drop])
	var player := _bake_idle()
	# GLTFDocument flattens the Skeleton3D when exporting a rigid joint tree.
	# Carry the scale on its parent so imported proportions match the live rig.
	var saved_scale := scale
	var joint_scale := skeleton.scale
	scale = saved_scale * joint_scale
	skeleton.scale = Vector3.ONE
	var status := doc.append_from_scene(self, state)
	if status == OK:
		status = doc.write_to_filesystem(state, path)
	skeleton.scale = joint_scale
	scale = saved_scale
	player.free()
	for pair in detached:
		pair[0].add_child(pair[1])
	return status


func _bake_idle() -> AnimationPlayer:
	var player := AnimationPlayer.new()
	add_child(player)
	var clip := Animation.new()
	clip.length = 4.0
	clip.loop_mode = Animation.LOOP_LINEAR
	var joints: Array[int] = [_chest, _neck]
	joints.append_array(_arms)
	joints.append_array(_wings)
	if _tail >= 0:
		joints.append(_tail)
	var position_track := clip.add_track(Animation.TYPE_POSITION_3D)
	clip.track_set_path(position_track, NodePath("Lifeform:Spine"))
	var rotations: Array[int] = []
	for joint in joints:
		var track := clip.add_track(Animation.TYPE_ROTATION_3D)
		clip.track_set_path(track, NodePath("Lifeform:" + skeleton.get_bone_name(joint)))
		rotations.append(track)
	var saved_time := _elapsed
	var saved_pose := _pose
	var saved_emotion := emotion
	var saved_gaze := _gaze
	_pose = EXPRESSIONS.calmness.duplicate()
	_gaze = Vector2.ZERO
	react("calmness")
	var starting_rotations: Array[Quaternion] = []
	var starting_position := Vector3.ZERO
	for frame in range(97):
		var second := frame / 24.0
		var blend := smoothstep(3.10, 4.0, second)
		_elapsed = second * _speed
		_process(0.0)
		var offset := skeleton.get_bone_pose_position(_chest)
		if frame == 0:
			starting_position = offset
		clip.position_track_insert_key(position_track, second, offset.lerp(starting_position, blend))
		for i in range(joints.size()):
			var orientation := skeleton.get_bone_pose_rotation(joints[i])
			if frame == 0:
				starting_rotations.append(orientation)
			clip.rotation_track_insert_key(rotations[i], second, orientation.slerp(starting_rotations[i], blend))
	_elapsed = saved_time
	_pose = saved_pose
	_gaze = saved_gaze
	react(saved_emotion)
	_process(0.0)
	var library := AnimationLibrary.new()
	library.add_animation("Idle", clip)
	player.add_animation_library("", library)
	return player
