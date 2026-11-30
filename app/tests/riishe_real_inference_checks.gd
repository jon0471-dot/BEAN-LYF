extends SceneTree
## Acceptance-only checks for the locked, real llama.cpp model route.
## This script contains no stub provider and requires the production service.
const RiisheChat = preload("res://scripts/ai/riishe_chat.gd")

var passed := 0
var failed := 0
var address := ""
var token := ""
var run_label := ""


func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 3:
		push_error("Expected loopback URL, service token, and run label")
		quit(2)
		return
	address = args[0]
	token = args[1]
	run_label = args[2]
	call_deferred("_run")


func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)


func _write_connection_file() -> bool:
	var directory := ProjectSettings.globalize_path("user://ai")
	if DirAccess.make_dir_recursive_absolute(directory) != OK:
		return false
	var file := FileAccess.open("user://ai/connection.json", FileAccess.WRITE)
	if file == null:
		return false
	file.store_string(JSON.stringify({"schema": 1, "url": address, "token": token}))
	file.close()
	return true


func _wait_for_token(page, seconds: float) -> bool:
	var deadline := Time.get_ticks_msec() + int(seconds * 1000.0)
	while Time.get_ticks_msec() < deadline:
		if is_instance_valid(page.assistant_output) and not page.assistant_output.text.is_empty():
			return true
		await process_frame
		await create_timer(0.05).timeout
	return false


func _run() -> void:
	check(_write_connection_file(), "production connection record written in isolated Godot user data")
	var page := RiisheChat.new()
	root.add_child(page)
	await process_frame
	check(page.client.load_connection().get("ok", false), "production Godot RPC client connects to loopback")
	var status: Dictionary = await page.client.status()
	check(status.get("available", false) and status.get("model_verified", false),
		"service exposes exactly one checksum-verified RIISHE route")
	check(status.get("runtime_configured", false) and status.get("runtime_binary_present", false),
		"pinned local llama.cpp server is configured and present")

	page._on_consent_toggled(true)
	page._confirm_enable_consent()
	page.confirm_consent.hide()
	await create_timer(0.1).timeout
	check(page.consent, "explicit UI confirmation enables history for contextual acceptance turns")
	page.connected = true
	page.model_available = true
	var unique_marker := "RIISHE-REAL-%s-%s" % [run_label, str(Time.get_ticks_usec())]
	var first_prompt := "For test marker %s, write a short original two-sentence explanation of why local model inference stays on this computer. Include the marker once." % unique_marker
	page.composer.text = first_prompt
	page.call_deferred("_on_send_pressed")
	var first_token_seen := await _wait_for_token(page, 180.0)
	check(first_token_seen and page.generation_active,
		"Godot displayed genuine model token text while the unique-prompt request was still streaming")
	var first_deadline := Time.get_ticks_msec() + 600000
	while page.generation_active and Time.get_ticks_msec() < first_deadline:
		await process_frame
		await create_timer(0.05).timeout
	check(not page.generation_active, "unique prompt completed through the authenticated Godot chat lifecycle")
	check(page.current_messages.size() == 2, "unique prompt completed through Godot streaming callbacks")
	var first_output := str(page.current_messages[-1].get("content", ""))
	check(not first_output.strip_edges().is_empty() and first_output != first_prompt and not first_output.contains("RIISHE test stream complete"),
		"first response contains non-empty generated text, not a canned or echoed prompt")
	print("REAL_GENERATION_1_CHARS=%d" % first_output.length())
	print("REAL_GENERATION_1=" + first_output.replace("\n", " "))
	var loaded_status: Dictionary = await page.client.status()
	check(loaded_status.get("runtime_identity_verified", false) and loaded_status.get("model_loaded", false),
		"pinned runtime identity and loaded model are reported after the first generation")

	page.composer.text = "Using the explanation you just gave, add one new practical example without repeating it."
	await page._on_send_pressed()
	check(page.current_messages.size() == 4 and page.current_messages[-1].get("role", "") == "assistant",
		"contextual second turn completed in the original Godot conversation")
	var saved: Dictionary = await page.client.get_conversation(page.current_id, true)
	check(saved.get("status", "") == "success" and saved.get("messages", []).size() == 4,
		"both completed real turns persist only through the consented conversation route")

	page._start_new_conversation()
	var independent_id := page.current_id
	page.composer.text = "Give a concise definition of a photon. This is an independent test conversation."
	await page._on_send_pressed()
	check(page.current_id == independent_id and page.current_messages.size() == 2,
		"independent conversation streams without displaying prior conversation messages")
	check(not str(page.current_messages[-1].get("content", "")).strip_edges().is_empty(),
		"independent conversation received real generated text")

	page._start_new_conversation()
	page.composer.text = "Write a detailed, multi-paragraph explanation of the history of astronomy, with many examples and no conclusion."
	page.call_deferred("_on_send_pressed")
	var saw_token := await _wait_for_token(page, 90.0)
	check(saw_token and page.generation_active and not page.active_request_id.is_empty(),
		"real generation emitted a Godot-visible token while the request remained cancellable")
	if saw_token and page.generation_active:
		await page._on_stop_pressed()
		var cancel_deadline := Time.get_ticks_msec() + 30000
		while page.generation_active and Time.get_ticks_msec() < cancel_deadline:
			await process_frame
			await create_timer(0.05).timeout
		check(not page.generation_active and page.page_status.text.contains("Generation stopped"),
			"Godot Stop callback cancelled the real local generation and completed cleanup")
	else:
		check(false, "real cancellation could not be verified because no live token stream was observed")

	if not page.generation_active:
		page._start_new_conversation()
		page.composer.text = "Recovery check %s: explain in one sentence why a stopped generation must not prevent a later local request." % run_label
		await page._on_send_pressed()
		check(page.current_messages.size() == 2
			and not str(page.current_messages[-1].get("content", "")).strip_edges().is_empty(),
			"a new genuine Godot request succeeds after cancellation cleanup")
	else:
		check(false, "post-cancellation recovery could not run while generation remained active")
	print("REAL_INFERENCE_GODOT_CHECKS: %d passed, %d failed" % [passed, failed])
	page.queue_free()
	quit(1 if failed > 0 else 0)
