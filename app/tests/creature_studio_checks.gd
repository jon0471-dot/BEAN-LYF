extends SceneTree
## M3 offline procedural studio regression suite. No network or mock model
## response is used; these cases prove only the local parser/geometry/store.
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Renderer3D = preload("res://scripts/render/creature_3d_renderer.gd")
const ProjectStore = preload("res://scripts/data/creature_project_store.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Roles = preload("res://scripts/core/model_capability_registry.gd")

var passed := 0
var failed := 0


func _initialize() -> void:
	await run_all()
	print("M3 CREATURE STUDIO: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)


func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)


func run_all() -> void:
	var prompt := (
		"Create LUMA, a small floating magical forest companion with six translucent turquoise fins, "
		+ "a rounded body, expressive eyes and a glowing crystal core. It should be gentle, curious "
		+ "and cautious. Create an editable 3D form, visual references, video showcase, suitable "
		+ "animation and original sounds."
	)
	var parsed: Dictionary = Spec.parse_prompt(prompt)
	check(parsed.get("error", "") == "", "LUMA prompt parses without remote model")
	var project: Dictionary = parsed.get("project", {})
	check(project.get("name", "") == "LUMA", "LUMA identity extracted")
	check(project.get("original_prompt", "") == prompt, "original prompt is preserved")
	check(
		int(project.get("specification", {}).get("anatomy", {}).get("fins", 0)) == 6,
		"six fin specification"
	)
	check(
		project.get("specification", {}).get("appearance", {}).get("translucent", false),
		"translucency specification"
	)
	check(
		project.get("specification", {}).get("personality", {}).get("traits", []).size() == 3,
		"personality traits extracted"
	)
	check(
		project.get("specification", {}).get("audio_requirements", []).has("movement_or_ambient_sfx"),
		"ambient sound requirement recorded, not generated"
	)
	check(
		project.get("specification", {}).get("vfx_requirements", []).has("glowing_particles"),
		"VFX request recorded, not generated"
	)
	check(Spec.validate_project(project) == "", "project schema validates")
	check(Blueprint.validate(project.legacy_blueprint) == "", "legacy 2D blueprint remains valid")
	check(
		project.legacy_blueprint.id == project.creature_id,
		"2D and 3D project share stable identity"
	)
	check(
		project.provider_status.NIIKI == "no_verified_runtime_in_accessible_contracts",
		"NIIKI availability not fabricated"
	)
	check(
		project.provider_status.GIFTZ == "not_configured_in_desktop_app",
		"GIFTZ task not represented as completed"
	)
	var general_result: Dictionary = Spec.parse_prompt(
		"Create ORIN with two wings, four legs, one tail, two horns and a separate head."
	)
	check(general_result.get("error", "") == "", "generic anatomy prompt parses")
	var general_project: Dictionary = general_result.get("project", {})
	check(general_project.specification.anatomy.wings == 2, "wing count extracted")
	check(general_project.specification.anatomy.limbs == 4, "limb count extracted")
	check(general_project.specification.anatomy.tails == 1, "tail count extracted")
	check(general_project.specification.anatomy.horns == 2, "custom horn count extracted")
	check(
		general_project.procedural.components.size() == 11,
		"generic procedural hierarchy is data-driven"
	)
	check(Roles.validate_assignments() == "", "six official roles are present and unique")
	check(Roles.task_is_owned_by("RIISHE", "chat"), "RIISHE owns chat task")
	check(Roles.task_is_owned_by("GIFTZ", "coding"), "GIFTZ owns coding task")
	check(Roles.task_is_owned_by("LAXII", "image"), "LAXII owns image task")
	check(Roles.task_is_owned_by("JAZMII", "video"), "JAZMII owns video task")
	check(Roles.task_is_owned_by("NIIKI", "3d_vfx"), "NIIKI owns 3D/VFX task")
	check(Roles.task_is_owned_by("GANGZII", "sound"), "GANGZII owns sound task")
	check(not Roles.task_is_owned_by("LAXII", "3d_vfx"), "cross-role model substitution is refused")
	var role_tamper: Dictionary = project.duplicate(true)
	role_tamper.model_roles[2].task = "3d_vfx"
	check(
		not Spec.validate_project(role_tamper).is_empty(),
		"project cannot rewrite official role assignments"
	)
	check(Spec.parse_prompt(" ").has("error"), "empty prompt is refused")
	check(
		Spec.parse_prompt("x".repeat(Spec.MAX_PROMPT_CHARS + 1)).has("error"),
		"oversized prompt is refused"
	)

	var invalid: Dictionary = project.duplicate(true)
	invalid.procedural.components[0].scale[0] = -1.0
	check(not Spec.validate_project(invalid).is_empty(), "invalid procedural geometry is refused")

	var store := ProjectStore.new("user://m3_creature_project_checks")
	var saved: Dictionary = store.save(project, 0)
	check(
		saved.get("error", "") == "" and int(saved.get("revision", 0)) == 1,
		"first project snapshot saves"
	)
	var loaded: Dictionary = store.load_latest(project.creature_id)
	check(
		loaded.get("error", "") == "" and int(loaded.get("revision", 0)) == 1,
		"project snapshot reloads"
	)
	check(loaded.get("project", {}).get("original_prompt", "") == prompt, "prompt round-trips")
	check(
		loaded.get("project", {}).get("legacy_blueprint", {}).get("id", "") == project.creature_id,
		"legacy identity round-trips"
	)
	var stale: Dictionary = store.save(project, 0)
	check(not stale.get("error", "").is_empty(), "stale revision is rejected")
	check(store.list_ids().has(project.creature_id), "project index lists saved identity")

	var canvas := Renderer3D.new()
	root.add_child(canvas.create_canvas())
	await process_frame
	var render_result: Dictionary = canvas.render(project)
	check(render_result.get("error", "") == "", "3D renderer accepts validated LUMA project")
	check(
		int(render_result.get("mesh_count", 0)) == 12,
		"LUMA builds twelve actual MeshInstance3D components"
	)
	var surfaces := 0
	for mesh_instance in canvas.mesh_nodes:
		if mesh_instance.mesh != null and mesh_instance.mesh.get_surface_count() > 0:
			surfaces += 1
	check(surfaces == 12, "each generated component contains actual mesh surface data")
	check(canvas.animation_player.has_animation("idle"), "procedural idle animation is present")
	check(canvas.animation_player.current_animation == "idle", "idle animation starts in preview")
	canvas.set_wireframe(true)
	check(canvas.wireframe, "wireframe control changes renderer state")
	canvas.seek_animation(1.2)
	check(
		is_equal_approx(canvas.animation_player.current_animation_position, 1.2),
		"timeline seek drives animation player"
	)
	var general_render: Dictionary = canvas.render(general_project)
	check(
		int(general_render.get("mesh_count", 0)) == 11,
		"generic anatomy builds actual 3D component meshes"
	)
	var custom_mesh_count := 0
	for mesh_instance in canvas.mesh_nodes:
		if mesh_instance.mesh is ArrayMesh and mesh_instance.mesh.get_surface_count() > 0:
			custom_mesh_count += 1
	check(custom_mesh_count >= 2, "custom horn profiles produce actual extruded mesh surfaces")
	canvas.set_playing(false)
	canvas.dispose()
	await process_frame

	var export_path := ProjectSettings.globalize_path(
		"user://m3-export-%s.json" % project.creature_id
	)
	var exported: Dictionary = store.export_json(project, export_path)
	check(
		exported.get("error", "") == "" and FileAccess.file_exists(export_path),
		"portable JSON export creates file"
	)
	var export_file := FileAccess.open(export_path, FileAccess.READ)
	var export_parse := JSON.new()
	check(
		export_file != null and export_parse.parse(export_file.get_as_text()) == OK,
		"portable JSON export is parseable"
	)
	if export_file != null:
		export_file.close()
	var import_store := ProjectStore.new("user://m3_creature_project_import_checks")
	var imported: Dictionary = import_store.import_json(export_path)
	check(imported.get("error", "") == "", "portable project imports into a fresh local store")
	check(
		import_store.load_latest(project.creature_id).get("error", "") == "",
		"imported project reopens from snapshots"
	)
	check(
		not import_store.import_json(export_path).get("error", "").is_empty(),
		"duplicate UUID import is refused"
	)
	DirAccess.remove_absolute(export_path)
