extends SceneTree
## Headless Godot checks for RIISHE page construction and session-only callbacks.
## This exercises real GDScript controls but deliberately does not contact AI or invent output.
const RiisheChat = preload("res://scripts/ai/riishe_chat.gd")

var passed := 0
var failed := 0


func _initialize() -> void:
	call_deferred("_run")


func check(condition: bool, label: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)


func _run() -> void:
	var page := RiisheChat.new()
	root.add_child(page)
	await process_frame
	check(page.client != null, "page creates the typed local RPC client")
	check(page.composer != null and page.send_button != null, "composer and send controls instantiate")
	check(not page.consent, "history consent defaults off")
	check(not page.connected and not page.model_available, "missing local service is not treated as available")

	page.current_messages.append({"role": "user", "content": "First thread prompt"})
	page._upsert_current_thread()
	var first_id: String = page.current_id
	page._start_new_conversation()
	var second_id: String = page.current_id
	page.current_messages.append({"role": "user", "content": "Second thread prompt"})
	page._upsert_current_thread()
	var first_index := -1
	for index in page.thread_items.size():
		if page.thread_items[index].id == first_id:
			first_index = index
	page._on_thread_selected(first_index)
	check(first_index >= 0, "session thread appears in the list")
	check(page.current_id == first_id and page.current_id != second_id, "thread selection restores the selected session")
	check(page.current_messages.size() == 1 and page.current_messages[0].content == "First thread prompt",
		"thread switching restores its own messages")

	page._on_consent_toggled(true)
	check(not page.consent, "checking history first requires confirmation")
	page._confirm_enable_consent()
	check(page.consent, "confirmed history consent is enabled for the session")
	page._on_consent_toggled(false)
	check(not page.consent, "history consent can be disabled without deleting session content")

	var before_send := page.current_messages.size()
	page.composer.text = "must not fabricate"
	page._on_send_pressed()
	check(page.current_messages.size() == before_send, "unavailable model does not append a synthetic reply")
	check(page.page_status.text.contains("no fallback response is available"), "unavailable route displays a no-fallback status")

	print("RIISHE PAGE CHECKS: %d passed, %d failed" % [passed, failed])
	page.queue_free()
	quit(1 if failed > 0 else 0)
