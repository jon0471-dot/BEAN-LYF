extends SceneTree
## Integration tests against Godot's scene graph, morphs and glTF serializer.

const Rig := preload("res://rig.gd")
var failed := false


func _initialize() -> void:
	_run.call_deferred()


func _check(ok: bool, detail: String) -> void:
	if not ok:
		failed = true
		push_error(detail)


func _run() -> void:
	var actor := Rig.new()
	root.add_child(actor)
	actor.build({})
	await process_frame
	await process_frame
	_check(actor.skeleton.get_bone_count() == 9, "Unexpected joint count")
	_check(actor.skeleton.find_child("HeadAnchor", true, false).position.y > 2, "Head did not attach")
	_check(actor.mouth.get_blend_shape_count() == 2, "Missing facial morphs")
	var original := actor.skeleton.get_bone_pose_rotation(1)
	actor.react("listening")
	actor.look_at_point(0.3, -0.7)
	actor._process(0.45)
	_check(original.angle_to(actor.skeleton.get_bone_pose_rotation(1)) > 0.05, "Head stayed still")
	actor.set_speech(0.89)
	actor._process(0.17)
	_check(absf(actor.mouth.get_blend_shape_value(0) - 0.89) < 0.01, "Mouth did not follow the envelope")
	actor.set_speech(0.0)
	actor._process(0.17)
	_check(actor.mouth.get_blend_shape_value(0) < 0.01, "Mouth did not close")
	for key in Rig.EXPRESSIONS:
		actor.react(key)
		actor._process(0.75)
		_check(actor.emotion == key and actor.skeleton.get_bone_pose(1).is_finite(), str(key))
	actor.react("sad")
	actor._process(0.5)
	_check(actor.mouth.get_blend_shape_value(1) > 0.9, "Frown did not engage")
	var output := "user://lifeform-rig-test-%d.glb" % OS.get_process_id()
	var result := actor.export_glb(output)
	_check(result == OK, error_string(result))
	if result == OK:
		var doc := GLTFDocument.new()
		var state := GLTFState.new()
		_check(doc.append_from_file(output, state) == OK, "Cannot load exported GLB")
		_check(state.get_meshes().size() > 5, "GLB lost mesh geometry")
		var scene := doc.generate_scene(state)
		if scene:
			var players := scene.find_children("*", "AnimationPlayer", true, false)
			_check(not players.is_empty() and players[0].has_animation("Idle"), "GLB lost idle motion")
			var mouth := scene.find_child("Mouth*", true, false) as MeshInstance3D
			_check(mouth != null and mouth.get_blend_shape_count() == 2, "GLB lost the mouth morphs")
			scene.free()
		else:
			_check(false, "No scene in exported GLB")
		print("GLB contains %d meshes, %d nodes and %d skins" % [
			state.get_meshes().size(), state.get_nodes().size(), state.get_skins().size()])
		DirAccess.remove_absolute(ProjectSettings.globalize_path(output))
	for spec in [
		{"ears":"none", "arms":0, "legs":0, "eye_count":0, "tail":false, "scarf":false},
		{"ears":"round", "robot":true, "eye_count":1, "antennae":true, "wings":true},
		{"ears":"pointed", "arms":8, "legs":8, "eye_count":5, "horns":true, "hair":true},
		{"ears":"floppy", "face_shape":"oval", "head_scale":1.28, "body_scale":0.74}
	]:
		actor.build(spec)
		actor.react("excitement")
		actor._process(0.34)
		await process_frame
		_check(actor.get_child_count() == 1, "Rebuild leaked an obsolete skeleton")
		_check(actor._eyes.size() == int(spec.get("eye_count", 2)), "Incorrect eye count")
		_check(actor._arms.size() == int(spec.get("arms", 2)), "Incorrect arm count")
		for i in range(actor.skeleton.get_bone_count()):
			_check(actor.skeleton.get_bone_global_pose(i).is_finite(), "Non-finite bone transform")
	await _check_parts(actor, output)
	actor.free()
	if not failed:
		print("PASS: motion, morphs, speech, GLB, anatomy rebuilds, mirrored custom parts")
	quit(1 if failed else 0)


func _check_parts(actor: Rig, output: String) -> void:
	var parts := [
		{"name":"Crown", "shape":"cylinder", "parent":"Head", "position":[0,0.81,0],
			"size":[1.1,0.26,1.1], "color":"#e9ad42"},
		{"name":"Fin", "shape":"fin", "parent":"Spine", "position":[0.75,0.12,-0.3],
			"size":[0.54,0.88,0.19], "rotation":[10,20,-40], "mirror":true, "color":"accent"},
		{"name":"Wheel", "shape":"torus", "parent":"Spine", "position":[0.68,-0.7,0],
			"size":[0.55,0.18,0.55], "rotation":[0,0,90], "mirror":true, "color":"eyes"},
	]
	for shape in ["sphere", "box", "cone", "capsule"]:
		parts.append({"name":shape, "shape":shape, "parent":"Head",
			"size":[0.16,0.33,0.15], "position":[(parts.size() - 4.5) * 0.24, 1.08, 0.02]})
	actor.build({"parts":parts})
	await process_frame
	await process_frame
	var pieces := actor.find_children("Part*", "MeshInstance3D", true, false)
	_check(pieces.size() == 9, "Expected seven parts and two reflections")
	if pieces.size() == 9:
		var fin: Node3D = actor.find_child("Part01_Fin", true, false)
		var mirror: Node3D = actor.find_child("Part01_Fin_Mirror", true, false)
		_check(fin.get_parent().name == "Torso", "Fin did not attach to torso")
		_check(is_equal_approx(fin.position.x, -mirror.position.x), "Asymmetric placement")
		_check(is_equal_approx(fin.rotation.z, -mirror.rotation.z), "Inverted orientation")
		var crown: Node3D = actor.find_child("Part00_Crown", true, false)
		var origin := crown.global_position
		actor.react("curiosity")
		actor._process(0.55)
		await process_frame
		await process_frame
		_check(origin.distance_to(crown.global_position) > 0.02, "Crown did not follow head joint")
	var status := actor.export_glb(output)
	_check(status == OK, "Could not export custom geometry")
	if status == OK:
		var doc := GLTFDocument.new()
		var state := GLTFState.new()
		var result := doc.append_from_file(output, state)
		_check(result == OK, "Could not open customized GLB")
		if result == OK:
			var scene := doc.generate_scene(state)
			_check(scene != null and scene.find_children("Part*", "MeshInstance3D", true, false).size() == 9,
				"GLB lost custom geometry or mirrored parts")
			if scene != null:
				scene.free()
		DirAccess.remove_absolute(ProjectSettings.globalize_path(output))
	var invalid := [null, {}, {"parent":"Head","shape":"script"},
		{"parent":"Head","shape":"box","size":[1,1,1],"position":[0,0,"bad"]}]
	actor.build({"parts":invalid})
	_check(actor.find_children("Part*", "MeshInstance3D", true, false).is_empty(), "Accepted invalid data")
	var excessive := []
	for i in range(16):
		excessive.append({"name":"../:unsafe*", "parent":"Spine", "shape":"box", "mirror":true,
			"size":[100,-10,100], "position":[100,14,0]})
	actor.build({"parts":excessive})
	_check(actor.find_children("Part*", "MeshInstance3D", true, false).size() == 24, "Missing part limit")
	_check(actor.skeleton.scale.x < 0.75, "Excessively wide rig was not fitted into view")
