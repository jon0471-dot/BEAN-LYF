extends Control
## RIISHE's in-app conversation experience. All generated content arrives from
## the independent Python AI platform; unavailable backends never get fallback text.
const Tokens = preload("res://scripts/ui/theme.gd")
const UI = preload("res://scripts/ui/components.gd")
const ChatClient = preload("res://scripts/ai/riishe_chat_client.gd")

var client: Node
var consent := false
var connected := false
var model_available := false
var current_id := ""
var current_messages: Array[Dictionary] = []
var threads: Array[Dictionary] = []
var saved_conversations: Array[Dictionary] = []
var thread_items: Array[Dictionary] = []
var active_request_id := ""
var active_cursor := 0
var generation_active := false
var selected_saved := false
var page_status: Label
var runtime_status: Label
var history_status: Label
var consent_toggle: CheckButton
var remote_session_toggle: CheckButton
var selected_provider_id := "local"
var remote_session_active := false
var provider_indicator: Label
var privacy_note: Label
var confirm_remote: ConfirmationDialog
var thread_list: ItemList
var message_scroll: ScrollContainer
var message_stack: VBoxContainer
var composer: TextEdit
var send_button: Button
var stop_button: Button
var delete_button: Button
var confirm_consent: ConfirmationDialog
var confirm_delete: ConfirmationDialog
var pending_delete_id := ""
var assistant_output: Label
var status_refresh: Button


func _ready() -> void:
	custom_minimum_size = Vector2(700, 620)
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	client = ChatClient.new()
	add_child(client)
	_build()
	_start_new_conversation()
	_refresh_status()


func _build() -> void:
	var outer := MarginContainer.new()
	outer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	outer.add_theme_constant_override("margin_left", 4)
	outer.add_theme_constant_override("margin_right", 4)
	outer.add_theme_constant_override("margin_top", 4)
	outer.add_theme_constant_override("margin_bottom", 4)
	add_child(outer)
	var columns := HBoxContainer.new()
	columns.add_theme_constant_override("separation", 14)
	outer.add_child(columns)

	var sidebar := PanelContainer.new()
	sidebar.custom_minimum_size.x = 230
	sidebar.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sidebar.add_theme_stylebox_override("panel", Tokens.style_box(Color("0d1824"), Tokens.BORDER, 10, 16))
	columns.add_child(sidebar)
	var side := UI.stack(10)
	sidebar.add_child(side)
	side.add_child(UI.section_header("RIISHE  /  LOCAL CHAT", "Conversations"))
	var new_button := UI.button("＋  New conversation", true)
	new_button.pressed.connect(_start_new_conversation)
	side.add_child(new_button)
	thread_list = ItemList.new()
	thread_list.custom_minimum_size = Vector2(205, 180)
	thread_list.size_flags_vertical = Control.SIZE_EXPAND_FILL
	thread_list.allow_reselect = true
	thread_list.item_selected.connect(_on_thread_selected)
	side.add_child(thread_list)
	history_status = UI.status_line("History is local and off by default.")
	side.add_child(history_status)
	var history_refresh := UI.button("Refresh saved history")
	history_refresh.pressed.connect(_refresh_history)
	side.add_child(history_refresh)
	consent_toggle = CheckButton.new()
	consent_toggle.text = "Allow saved history"
	consent_toggle.button_pressed = false
	consent_toggle.toggled.connect(_on_consent_toggled)
	side.add_child(consent_toggle)
	remote_session_toggle = CheckButton.new()
	remote_session_toggle.text = "Activate remote session"
	remote_session_toggle.button_pressed = false
	remote_session_toggle.toggled.connect(_on_remote_session_toggled)
	side.add_child(remote_session_toggle)
	privacy_note = UI.status_line("Remote processing is off. Local chat remains the default.")
	side.add_child(privacy_note)
	confirm_remote = UI.confirm_dialog(
		"Send this active conversation to OVHcloud?",
		"Remote RIISHE sends your current message (up to 64 KiB), the default RIISHE system prompt, and up to 32 recent user/assistant messages from this active conversation (maximum 64 KiB) to OVHcloud's hosted Qwen3.5-9B. These leave your device and are subject to OVHcloud's current terms and retention policies. No other conversations, local memory database, files, credentials, tools, or permissions are sent. This does not imply zero retention or free usage. Remote activation lasts only for this app session; uncheck it to stop future remote requests. An already submitted request may still be processed or billed; use Stop to request best-effort cancellation.",
		"Activate remote session"
	)
	confirm_remote.confirmed.connect(_confirm_remote_session)
	confirm_remote.canceled.connect(_cancel_remote_session)
	side.add_child(confirm_remote)
	side.add_child(UI.label(
		"When enabled, RIISHE may read and save this conversation in the local SQLite store. Turning it off stops future reads and saves; it does not delete existing history.",
		12, Tokens.MUTED
	))
	confirm_consent = UI.confirm_dialog(
		"Enable local conversation history?",
		"RIISHE will be allowed to read saved messages for the selected conversation and save completed turns in the local SQLite database. You can turn this off later; doing so will not delete previously saved messages.",
		"Enable history"
	)
	confirm_consent.confirmed.connect(_confirm_enable_consent)
	confirm_consent.canceled.connect(_cancel_enable_consent)
	side.add_child(confirm_consent)

	var chat_column := UI.stack(12)
	chat_column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	chat_column.size_flags_vertical = Control.SIZE_EXPAND_FILL
	columns.add_child(chat_column)
	var header := HBoxContainer.new()
	chat_column.add_child(header)
	var header_copy := UI.stack(3)
	header_copy.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(header_copy)
	header_copy.add_child(UI.label("BEAN LYF  /  PRIMARY CONVERSATIONAL SPECIALIST", 10, Tokens.ION_CYAN))
	header_copy.add_child(UI.label("Talk with RIISHE", 24, Tokens.MIST_WHITE))
	provider_indicator = UI.status_line("Provider: Local — Local inference (default)")
	header_copy.add_child(provider_indicator)
	status_refresh = UI.button("Refresh status")
	status_refresh.pressed.connect(_refresh_status)
	header.add_child(status_refresh)
	delete_button = UI.button("Delete saved conversation")
	delete_button.disabled = true
	delete_button.pressed.connect(_confirm_delete)
	header.add_child(delete_button)
	confirm_delete = UI.confirm_dialog(
		"Delete this saved conversation?",
		"This permanently removes the selected conversation's messages from the local SQLite database. This action cannot be undone.",
		"Delete conversation"
	)
	confirm_delete.confirmed.connect(_delete_selected)
	chat_column.add_child(confirm_delete)
	var status_card := UI.card()
	chat_column.add_child(status_card)
	var status_box := UI.stack(4)
	status_card.add_child(status_box)
	page_status = UI.status_line("Checking the local RIISHE service…")
	status_box.add_child(page_status)
	runtime_status = UI.status_line("Model and runtime readiness are not yet verified.")
	status_box.add_child(runtime_status)

	var conversation_card := UI.card()
	conversation_card.size_flags_vertical = Control.SIZE_EXPAND_FILL
	chat_column.add_child(conversation_card)
	message_scroll = ScrollContainer.new()
	message_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	message_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	conversation_card.add_child(message_scroll)
	message_stack = UI.stack(12)
	message_stack.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_scroll.add_child(message_stack)

	var composer_card := UI.card()
	chat_column.add_child(composer_card)
	var composer_box := UI.stack(8)
	composer_card.add_child(composer_box)
	composer = TextEdit.new()
	composer.custom_minimum_size.y = 105
	composer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	composer.placeholder_text = "Message RIISHE…  ·  Enter to send, Shift+Enter for a new line"
	composer.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	composer.gui_input.connect(_on_composer_input)
	composer_box.add_child(composer)
	var composer_actions := HBoxContainer.new()
	composer_box.add_child(composer_actions)
	var composer_privacy := UI.status_line("No tool execution. No cloud fallback.")
	composer_privacy.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	composer_actions.add_child(composer_privacy)
	stop_button = UI.button("Stop generation")
	stop_button.disabled = true
	stop_button.pressed.connect(_on_stop_pressed)
	composer_actions.add_child(stop_button)
	send_button = UI.button("Send  →", true)
	send_button.pressed.connect(_on_send_pressed)
	composer_actions.add_child(send_button)


func _start_new_conversation() -> void:
	if generation_active:
		return
	current_id = Crypto.new().generate_random_bytes(16).hex_encode()
	current_messages = []
	selected_saved = false
	assistant_output = null
	_render_messages()
	_update_delete_button()
	_update_thread_list()
	composer.grab_focus()


func _on_remote_session_toggled(enabled: bool) -> void:
	if selected_provider_id != "ovhcloud":
		remote_session_toggle.set_block_signals(true)
		remote_session_toggle.button_pressed = false
		remote_session_toggle.set_block_signals(false)
		remote_session_active = false
		return
	if enabled and not remote_session_active:
		remote_session_toggle.set_block_signals(true)
		remote_session_toggle.button_pressed = false
		remote_session_toggle.set_block_signals(false)
		confirm_remote.popup_centered()
	elif not enabled:
		remote_session_active = false
		privacy_note.text = "Remote session is off. No future prompts will be sent to OVHcloud."
		_update_send_state()


func _confirm_remote_session() -> void:
	remote_session_active = true
	remote_session_toggle.set_block_signals(true)
	remote_session_toggle.button_pressed = true
	remote_session_toggle.set_block_signals(false)
	privacy_note.text = "Remote session active: prompts and recent messages from this active thread are sent to OVHcloud."
	_update_send_state()


func _cancel_remote_session() -> void:
	remote_session_active = false
	remote_session_toggle.set_block_signals(true)
	remote_session_toggle.button_pressed = false
	remote_session_toggle.set_block_signals(false)
	privacy_note.text = "Remote processing remains off."


func _on_consent_toggled(enabled: bool) -> void:
	if enabled and not consent:
		consent_toggle.set_block_signals(true)
		consent_toggle.button_pressed = false
		consent_toggle.set_block_signals(false)
		confirm_consent.popup_centered()
		return
	if not enabled and consent:
		consent = false
		history_status.text = "History consent is off. Previously saved conversations remain stored."
		_update_thread_list()
		_update_delete_button()


func _confirm_enable_consent() -> void:
	consent = true
	consent_toggle.set_block_signals(true)
	consent_toggle.button_pressed = true
	consent_toggle.set_block_signals(false)
	history_status.text = "History consent is on for this app session. Existing local history was not changed."
	_refresh_history()


func _cancel_enable_consent() -> void:
	consent = false
	consent_toggle.set_block_signals(true)
	consent_toggle.button_pressed = false
	consent_toggle.set_block_signals(false)
	history_status.text = "History consent remains off. No saved history was read."


func _refresh_status() -> void:
	status_refresh.disabled = true
	var loaded: Dictionary = client.load_connection()
	if not loaded.ok:
		connected = false
		model_available = false
		page_status.text = "Local AI service: not connected. " + loaded.error
		var connection_path := ProjectSettings.globalize_path("user://ai/connection.json")
		runtime_status.text = "Start the independent bean-ai service with --connection-file set to this BEAN LYF user-data file: " + connection_path
		status_refresh.disabled = false
		_update_send_state()
		return
	var result: Dictionary = await client.status()
	status_refresh.disabled = false
	if result.get("status", "") == "error":
		connected = false
		model_available = false
		page_status.text = "Local AI service: unavailable. " + str(result.get("error", "Check the service and refresh."))
		runtime_status.text = "No response was generated. Any current session text remains available in this app window."
		_update_send_state()
		return
	connected = true
	model_available = bool(result.get("available", false))
	var previous_provider_id := selected_provider_id
	var previous_remote_session := remote_session_active
	selected_provider_id = str(result.get("provider_id", "local"))
	remote_session_active = previous_remote_session and selected_provider_id == previous_provider_id and model_available
	remote_session_toggle.set_block_signals(true)
	remote_session_toggle.button_pressed = remote_session_active
	remote_session_toggle.set_block_signals(false)
	remote_session_toggle.visible = selected_provider_id == "ovhcloud"
	remote_session_toggle.disabled = selected_provider_id != "ovhcloud" or not model_available
	if selected_provider_id == "ovhcloud":
		provider_indicator.text = "Provider: %s" % str(result.get("provider_label", "Remote — OVHcloud Qwen3.5-9B"))
		privacy_note.text = "Remote session active: prompts and recent messages from this active thread are sent to OVHcloud." if remote_session_active else "Remote processing is off. No request is sent until you activate and consent."
	else:
		provider_indicator.text = "Provider: Local — Local inference (default)"
		privacy_note.text = "Remote processing is off. Local chat only; no cloud fallback."
	var route_status := str(result.get("route_status", "unavailable"))
	if not model_available:
		page_status.text = "RIISHE unavailable. " + str(result.get("reason", "Check the selected provider configuration."))
	elif selected_provider_id == "ovhcloud" and result.get("operational", false):
		page_status.text = "Hosted OVHcloud Qwen3.5-9B has completed a successful request. This is not local-model acceptance."
	elif selected_provider_id == "ovhcloud":
		page_status.text = "OVHcloud credentials are configured. Endpoint availability is checked only after remote consent and generation."
	elif result.get("operational", false):
		page_status.text = "RIISHE local route: operational (a successful local inference proof exists)."
	else:
		page_status.text = "RIISHE local route is configured but not yet verified by successful inference."
	var model_line := "Locked RIISHE model is not installed."
	if selected_provider_id == "ovhcloud":
		model_line = "Hosted model: OVHcloud Qwen3.5-9B (separate from the locked local GGUF)."
	match str(result.get("model_install_state", "missing")):
		"invalid":
			model_line = "RIISHE model verification failed; review the local setup diagnostics."
		"ambiguous":
			model_line = "Multiple RIISHE models are registered; setup is ambiguous."
		"verified":
			model_line = "Model matched its manifest at service startup; it is rechecked before inference." if result.get("model_verified", false) else "Model verification failed."
	var runtime_line := "Local inference runtime is not configured." if selected_provider_id == "local" else "Remote generation uses HTTPS; no local model runtime is used for this provider."
	if result.get("runtime_configured", false) and not result.get("runtime_binary_present", false):
		runtime_line = "Runtime is configured, but its local executable was not found."
	elif result.get("runtime_configured", false) and not result.get("runtime_identity_verified", false):
		runtime_line = "Runtime executable found; its pinned build is checked when generation starts."
	elif result.get("runtime_identity_verified", false):
		runtime_line = "Pinned local runtime build was verified."
	if result.get("model_loaded", false):
		runtime_line = "Local model is loaded in the RIISHE runtime."
	if result.get("generation_active", false):
		runtime_line += " Generation in progress."
	runtime_status.text = "%s  ·  %s  ·  route: %s" % [model_line, runtime_line, route_status]
	_update_send_state()


func _refresh_history() -> void:
	if not consent:
		history_status.text = "Saved history stays hidden until you explicitly enable consent."
		_update_thread_list()
		return
	if not connected:
		history_status.text = "Connect to the local AI service before browsing saved conversations."
		return
	var result: Dictionary = await client.list_conversations(consent)
	if result.get("status", "") != "success":
		history_status.text = str(result.get("error", "Saved history could not be loaded."))
		return
	saved_conversations.clear()
	for saved in result.get("conversations", []):
		if typeof(saved) == TYPE_DICTIONARY:
			saved_conversations.append(saved)
	history_status.text = "%d saved local conversation(s)." % saved_conversations.size()
	_update_thread_list()


func _update_thread_list() -> void:
	thread_list.clear()
	thread_items.clear()
	for thread in threads:
		var title := str(thread.get("title", "New conversation"))
		thread_list.add_item("◉  " + title)
		thread_items.append({"id": thread.id, "saved": false})
	if consent:
		for saved in saved_conversations:
			var conversation_id := str(saved.get("conversation_id", ""))
			if conversation_id == current_id:
				continue
			var preview := str(saved.get("latest_content", "Saved conversation"))
			if preview.length() > 38:
				preview = preview.substr(0, 38) + "…"
			thread_list.add_item("▤  " + preview)
			thread_items.append({"id": conversation_id, "saved": true})
		for index in thread_items.size():
			if thread_items[index].id == current_id:
				thread_list.select(index)


func _on_thread_selected(index: int) -> void:
	if generation_active or index < 0 or index >= thread_items.size():
		return
	var selected: Dictionary = thread_items[index]
	if selected.id == current_id:
		return
	if not selected.saved:
		for thread in threads:
			if thread.id == selected.id:
				current_id = thread.id
				current_messages = thread.messages.duplicate(true)
				selected_saved = false
				_render_messages()
				_update_delete_button()
				return
	if not consent:
		history_status.text = "Enable history consent before reading a saved conversation."
		return
	var result: Dictionary = await client.get_conversation(selected.id, consent)
	if result.get("status", "") != "success":
		page_status.text = str(result.get("error", "The saved conversation could not be opened."))
		return
	current_id = selected.id
	selected_saved = true
	current_messages.clear()
	for message in result.get("messages", []):
		if message.get("role", "") in ["user", "assistant"]:
			current_messages.append({"role": message.role, "content": message.content})
	_upsert_current_thread()
	_render_messages()
	_update_delete_button()
	_update_thread_list()
	page_status.text = "Showing the latest 32 saved messages; earlier stored history is unchanged." if result.get("history_truncated", false) else "Saved conversation loaded with your history consent."


func _on_composer_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_ENTER:
		if not event.shift_pressed:
			composer.accept_event()
			_on_send_pressed()


func _on_send_pressed() -> void:
	if generation_active:
		return
	var prompt := composer.text
	if prompt.strip_edges().is_empty():
		page_status.text = "Write a message before sending."
		return
	if not connected or not model_available:
		page_status.text = "RIISHE cannot generate right now. Check the selected provider configuration; no fallback response is available."
		return
	if selected_provider_id == "ovhcloud" and not remote_session_active:
		page_status.text = "Activate the remote session and review its privacy disclosure before sending."
		return
	var remote_context: Array[Dictionary] = []
	if selected_provider_id == "ovhcloud":
		var first := maxi(0, current_messages.size() - 32)
		var context_bytes := 0
		for index in range(current_messages.size() - 1, first - 1, -1):
			var item: Dictionary = current_messages[index]
			var item_content = item.get("content", "")
			if item.get("role", "") not in ["user", "assistant"] or typeof(item_content) != TYPE_STRING:
				continue
			var item_bytes: int = str(item_content).to_utf8_buffer().size()
			if context_bytes + item_bytes > 65536:
				break
			remote_context.append({"role": item.role, "content": item.content})
			context_bytes += item_bytes
		remote_context.reverse()
	composer.clear()
	current_messages.append({"role": "user", "content": prompt})
	_append_message("user", prompt)
	assistant_output = null
	_upsert_current_thread()
	generation_active = true
	page_status.text = "RIISHE is generating remotely via OVHcloud…" if selected_provider_id == "ovhcloud" else "RIISHE is generating locally…"
	_update_send_state()
	var started: Dictionary = await client.start_chat(
		current_id, prompt, consent, selected_provider_id == "ovhcloud" and remote_session_active,
		remote_context,
	)
	if started.get("status", "") != "accepted":
		generation_active = false
		page_status.text = str(started.get("error", "The local request could not start."))
		_update_send_state()
		return
	active_request_id = str(started.get("request_id", ""))
	active_cursor = 0
	await _poll_until_finished(active_request_id)


func _poll_until_finished(request_id: String) -> void:
	while generation_active and request_id == active_request_id:
		var result: Dictionary = await client.poll_chat(request_id, active_cursor)
		if result.get("status", "") == "error":
			generation_active = false
			page_status.text = str(result.get("error", "Local generation status was lost."))
			break
		for event in result.get("events", []):
			active_cursor += 1
			if event.get("kind", "") == "token":
				_append_token(str(event.get("text", "")))
			elif event.get("kind", "") == "done":
				var metadata: Dictionary = event.get("metadata", {})
				if metadata.get("memory_persisted", false):
					page_status.text = "Response complete. This turn was saved to local history with your consent."
					selected_saved = true
				else:
					page_status.text = "Response complete. This turn was not saved."
			elif event.get("kind", "") == "started":
				page_status.text = "RIISHE is streaming from OVHcloud Qwen3.5-9B…" if selected_provider_id == "ovhcloud" else "RIISHE is streaming a response from the local model…"
		if result.get("status", "") != "running" and result.get("has_more", false):
			await get_tree().create_timer(0.05).timeout
			continue
		if result.get("status", "") != "running":
			generation_active = false
			if result.get("status", "") == "cancelled":
				page_status.text = "Generation stopped. Any partial text remains visible; this turn was not saved."
			elif result.get("status", "") == "failed":
				page_status.text = str(result.get("error", "Selected provider generation failed."))
			elif result.get("status", "") == "completed":
				_upsert_current_thread()
				if consent:
					_refresh_history()
					_refresh_status()
				break
			break
		_update_send_state()
		await get_tree().create_timer(0.15).timeout
	if not active_request_id.is_empty():
		await client.close_chat(active_request_id)
	active_request_id = ""
	_update_send_state()


func _append_token(text: String) -> void:
	if assistant_output == null or not is_instance_valid(assistant_output):
		current_messages.append({"role": "assistant", "content": ""})
		assistant_output = _append_message("RIISHE", "")
	current_messages[current_messages.size() - 1].content += text
	assistant_output.text = current_messages[current_messages.size() - 1].content
	_scroll_to_bottom()
	_upsert_current_thread()


func _append_message(role: String, content: String) -> Label:
	var row := HBoxContainer.new()
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	message_stack.add_child(row)
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var bubble := PanelContainer.new()
	bubble.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bubble.custom_minimum_size.x = 180
	var assistant := role == "RIISHE"
	bubble.add_theme_stylebox_override("panel", Tokens.style_box(
		Color("102a32") if assistant else Color("1b2438"),
		Tokens.ION_CYAN if assistant else Tokens.PLASMA_VIOLET, 9, 14
	))
	var body := UI.stack(5)
	bubble.add_child(body)
	body.add_child(UI.label(("RIISHE  /  OVHCLOUD QWEN3.5-9B" if selected_provider_id == "ovhcloud" else "RIISHE  /  LOCAL MODEL") if assistant else "YOU", 10,
		Tokens.ION_CYAN if assistant else Tokens.PLASMA_VIOLET))
	var message := UI.label(content, 14, Tokens.MIST_WHITE)
	message.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_child(message)
	if assistant:
		row.add_child(bubble)
		row.add_child(spacer)
	else:
		row.add_child(spacer)
		row.add_child(bubble)
	_scroll_to_bottom()
	return message


func _render_messages() -> void:
	for child in message_stack.get_children():
		child.queue_free()
	assistant_output = null
	if current_messages.is_empty():
		message_stack.add_child(UI.empty_state(
			"A thoughtful conversation starts here.",
			"Ask RIISHE a question or share an idea. Responses come only from the explicitly selected provider; unavailable providers never receive a silent fallback."
		))
		return
	for message in current_messages:
		var role := "RIISHE" if message.role == "assistant" else "YOU"
		var label: Label = _append_message(role, str(message.content))
		if role == "RIISHE":
			assistant_output = label


func _upsert_current_thread() -> void:
	var title := "New conversation"
	for message in current_messages:
		if message.role == "user":
			title = str(message.content).strip_edges()
			if title.length() > 34:
				title = title.substr(0, 34) + "…"
			break
	for index in threads.size():
		if threads[index].id == current_id:
			threads[index] = {"id": current_id, "title": title, "messages": current_messages.duplicate(true)}
			_update_thread_list()
			return
	threads.append({"id": current_id, "title": title, "messages": current_messages.duplicate(true)})
	_update_thread_list()


func _update_delete_button() -> void:
	delete_button.disabled = not consent or not connected or not selected_saved or generation_active


func _confirm_delete() -> void:
	if not consent or not selected_saved or current_id.is_empty():
		return
	pending_delete_id = current_id
	confirm_delete.popup_centered()


func _delete_selected() -> void:
	if pending_delete_id.is_empty() or not consent:
		return
	var deleted_id := pending_delete_id
	pending_delete_id = ""
	var result: Dictionary = await client.delete_conversation(deleted_id, consent, true)
	if result.get("status", "") != "success":
		page_status.text = str(result.get("error", "The saved conversation could not be deleted."))
		return
	for index in range(threads.size() - 1, -1, -1):
		if threads[index].id == deleted_id:
			threads.remove_at(index)
	var remaining_saved: Array[Dictionary] = []
	for item in saved_conversations:
		if item.get("conversation_id", "") != deleted_id:
			remaining_saved.append(item)
	saved_conversations = remaining_saved
	page_status.text = "Saved conversation deleted from local storage."
	_start_new_conversation()
	_refresh_history()


func _on_stop_pressed() -> void:
	if not generation_active or active_request_id.is_empty():
		return
	stop_button.disabled = true
	page_status.text = "Sending cancellation to the selected provider…"
	var result: Dictionary = await client.cancel_chat(active_request_id)
	if result.get("status", "") == "error":
		page_status.text = str(result.error)
	elif generation_active:
		page_status.text = "Cancellation requested. Waiting for runtime cleanup…"


func _scroll_to_bottom() -> void:
	call_deferred("_finish_scroll")


func _finish_scroll() -> void:
	if is_instance_valid(message_scroll):
		message_scroll.scroll_vertical = int(message_scroll.get_v_scroll_bar().max_value)


func _update_send_state() -> void:
	if not is_instance_valid(send_button):
		return
	var remote_not_consented := selected_provider_id == "ovhcloud" and not remote_session_active
	send_button.disabled = generation_active or not model_available or not connected or remote_not_consented
	stop_button.disabled = not generation_active
	composer.editable = not generation_active
	_update_delete_button()
