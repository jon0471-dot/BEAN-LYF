extends SceneTree
## End-to-end frontend-to-real-loopback-RPC check. The Python fixture injects a
## deterministic test-only token source; this is not a production reply provider.
const RiisheChat = preload("res://scripts/ai/riishe_chat.gd")

var passed := 0
var failed := 0
var address := ""
var token := ""


func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2:
		push_error("Expected loopback URL and test token arguments")
		quit(2)
		return
	address = args[0]
	token = args[1]
	call_deferred("_run")


func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)


func _write_connection_file(auth_token: String = "") -> bool:
	var directory := ProjectSettings.globalize_path("user://ai")
	if DirAccess.make_dir_recursive_absolute(directory) != OK:
		return false
	var file := FileAccess.open("user://ai/connection.json", FileAccess.WRITE)
	if file == null:
		return false
	var selected_token := token if auth_token.is_empty() else auth_token
	file.store_string(JSON.stringify({"schema": 1, "url": address, "token": selected_token}))
	file.close()
	return true


func _run() -> void:
	check(_write_connection_file(), "test connection metadata is written under user://")
	var page := RiisheChat.new()
	root.add_child(page)
	await process_frame
	var loaded: Dictionary = page.client.load_connection()
	check(loaded.get("ok", false), "production client accepts the fixture loopback connection")
	var status: Dictionary = await page.client.status()
	check(status.get("specialist", "") == "RIISHE" and status.get("available", false),
		"real Python service responds through the production RPC client")

	_write_connection_file("x".repeat(43))
	page.client.load_connection()
	var unauthorized: Dictionary = await page.client.status()
	check(unauthorized.get("status", "") == "error", "invalid bearer token is rejected")
	_write_connection_file()
	page.client.load_connection()
	var malformed_fields: Dictionary = await page.client._rpc("riishe.chat.start", {"unexpected": true})
	check(malformed_fields.get("status", "") == "error", "unsupported request fields return a bounded service error")

	page._on_consent_toggled(true)
	check(not page.consent, "history consent remains off until confirmation")
	page._confirm_enable_consent()
	page.confirm_consent.hide()
	await create_timer(0.08).timeout
	check(page.consent, "explicit UI confirmation enables per-session history consent")
	page.connected = true
	page.model_available = true
	page.composer.text = "hello through the real frontend"
	await page._on_send_pressed()
	check(page.current_messages.size() == 2, "completed streamed turn is represented in the page message state")
	check(page.current_messages[-1].get("content", "") == "RIISHE test stream complete.",
		"multiple fake-provider token events are displayed in order")
	check(page.selected_saved, "completion metadata marks the consented turn as saved")

	var generated_conversation_id := page.current_id
	print("GENERATED_CONVERSATION_ID=" + generated_conversation_id)
	var saved_history: Dictionary = await page.client.get_conversation(page.current_id, true)
	check(saved_history.get("status", "") == "success" and saved_history.get("messages", []).size() == 2,
		"consented frontend turn is readable from the Python service")
	var denied_history: Dictionary = await page.client.get_conversation(page.current_id, false)
	check(denied_history.get("status", "") == "denied", "saved history read is denied without consent")

	page.composer.text = "contextual follow-up"
	await page._on_send_pressed()
	check(page.current_messages.size() == 4 and page.current_messages[-2].content == "contextual follow-up",
		"a second frontend turn completes in the same conversation")
	var followup_history: Dictionary = await page.client.get_conversation(page.current_id, true)
	check(followup_history.get("messages", []).size() == 4,
		"contextual follow-up is persisted only with explicit consent")
	page._start_new_conversation()
	var isolated_conversation_id := page.current_id
	page.composer.text = "independent isolated prompt"
	await page._on_send_pressed()
	check(page.current_id == isolated_conversation_id and page.current_messages.size() == 2,
		"new frontend conversation remains isolated from the prior thread")
	page.composer.text = "malformed empty completion"
	await page._on_send_pressed()
	check(page.page_status.text == "Local generation failed. Check the local runtime status and logs.",
		"empty malformed backend completion surfaces the honest bounded failure")
	check(page.current_messages.size() == 3 and page.current_messages[-1].role == "user",
		"malformed provider output does not synthesize an assistant answer")

	var cancel_conversation_id := page.current_id
	page.composer.text = "cancel this test turn"
	page.call_deferred("_on_send_pressed")
	await process_frame
	var start_wait := 0
	while page.active_request_id.is_empty() and page.generation_active and start_wait < 100:
		start_wait += 1
		await create_timer(0.02).timeout
	check(not page.active_request_id.is_empty(), "cancel fixture receives an active service request id")
	await page._on_stop_pressed()
	var cancel_wait := 0
	while page.generation_active and cancel_wait < 100:
		cancel_wait += 1
		await create_timer(0.02).timeout
	check(not page.generation_active and page.page_status.text.contains("Generation stopped"),
		"Stop callback cancels the active service job")
	var history_after_cancel: Dictionary = await page.client.get_conversation(cancel_conversation_id, true)
	check(history_after_cancel.get("messages", []).size() == 2,
		"cancelled partial turn is not persisted")

	await page._refresh_history()
	var seed_index := -1
	for index in page.thread_items.size():
		if page.thread_items[index].id == "seed-thread":
			seed_index = index
	check(seed_index >= 0, "saved conversation summary is listed after consent")
	if seed_index >= 0:
		await page._on_thread_selected(seed_index)
	check(page.current_id == "seed-thread" and page.selected_saved,
		"saved conversation selection callback changes the active thread")
	check(page.current_messages.size() == 1 and page.current_messages[0].content == "seed history",
		"saved conversation callback renders the selected thread's messages")

	page._confirm_delete()
	page.confirm_delete.hide()
	await page._delete_selected()
	check(page.page_status.text == "Saved conversation deleted from local storage.",
		"confirmed UI delete callback reports successful service deletion")
	var deleted_history: Dictionary = await page.client.get_conversation("seed-thread", true)
	check(deleted_history.get("status", "") == "success" and deleted_history.get("messages", []).is_empty(),
		"confirmed deletion removes messages server-side")

	page.client.disconnect_local()
	var disconnected: Dictionary = await page.client.status()
	check(disconnected.get("status", "") == "error", "client reports local disconnect")
	check(page.client.load_connection().get("ok", false), "client can reload its service connection")
	var reconnected: Dictionary = await page.client.status()
	check(reconnected.get("specialist", "") == "RIISHE", "client reconnects to the running service")

	print("RIISHE FRONTEND RPC CHECKS: %d passed, %d failed" % [passed, failed])
	page.queue_free()
	quit(1 if failed > 0 else 0)
