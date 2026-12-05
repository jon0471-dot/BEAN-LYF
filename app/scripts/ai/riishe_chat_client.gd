extends Node
## Typed client for bean-ai's authenticated, loopback-only RIISHE RPC service.
## The RPC poll endpoint carries real runtime token events; no response is synthesized here.
signal connection_changed(connected: bool, message: String)

const CONNECTION_FILE := "user://ai/connection.json"
const MAX_PROMPT_BYTES := 1048576
const MAX_RPC_RESPONSE_BYTES := 16777216
var _endpoint := ""
var _token := ""
var _next_call_id := 1


func load_connection(path: String = CONNECTION_FILE) -> Dictionary:
	if not path.begins_with("user://"):
		return {"ok": false, "error": "The local AI connection file must be inside BEAN LYF user data."}
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"ok": false, "error": "No local RIISHE service connection is configured."}
	if file.get_length() > 4096:
		return {"ok": false, "error": "The local AI connection record exceeds its size limit."}
	var value = JSON.parse_string(file.get_as_text())
	if typeof(value) != TYPE_DICTIONARY or value.get("schema") != 1:
		return {"ok": false, "error": "The local AI connection record is invalid."}
	var endpoint := str(value.get("url", ""))
	var token := str(value.get("token", ""))
	var regex := RegEx.new()
	regex.compile("^http://127\\.0\\.0\\.1:([0-9]{1,5})$")
	var match_result = regex.search(endpoint)
	if match_result == null or int(match_result.get_string(1)) < 1 or int(match_result.get_string(1)) > 65535:
		return {"ok": false, "error": "RIISHE only accepts an explicit local loopback service."}
	if token.length() < 32 or token.length() > 256:
		return {"ok": false, "error": "The local service authentication token is invalid."}
	_endpoint = endpoint
	_token = token
	connection_changed.emit(true, "Connected to the local BEAN AI service.")
	return {"ok": true, "message": "Connected to the local BEAN AI service."}


func disconnect_local() -> void:
	_endpoint = ""
	_token = ""
	connection_changed.emit(false, "Disconnected from the local BEAN AI service.")


func is_connected_local() -> bool:
	return not _endpoint.is_empty() and not _token.is_empty()


func _rpc(method: String, params: Dictionary = {}) -> Dictionary:
	if not is_connected_local():
		return {"status": "error", "error": "Connect to the local RIISHE service first."}
	var http := HTTPRequest.new()
	http.timeout = 8.0
	http.max_redirects = 0
	http.body_size_limit = MAX_RPC_RESPONSE_BYTES
	add_child(http)
	var call_id := _next_call_id
	_next_call_id += 1
	var error := http.request(
		_endpoint + "/rpc",
		["Content-Type: application/json", "Authorization: Bearer " + _token],
		HTTPClient.METHOD_POST,
		JSON.stringify({"id": call_id, "method": method, "params": params})
	)
	if error != OK:
		if method == "creature.sync.apply" and OS.get_environment("M523_ACK_TRACE") == "1":
			print("M523 RPC TRANSPORT: " + JSON.stringify({"request_error": int(error),
				"endpoint_host": "127.0.0.1", "endpoint_port": _endpoint.get_slice(":", 2).to_int(),
				"error_text": "Could not contact the local RIISHE service.",
				"error_sha256": "Could not contact the local RIISHE service.".sha256_text()}))
		http.queue_free()
		return {"status": "error", "error": "Could not contact the local RIISHE service."}
	var completed: Array = await http.request_completed
	http.queue_free()
	if method == "creature.sync.apply" and OS.get_environment("M523_ACK_TRACE") == "1":
		var result_code_trace := int(completed[0]) if completed.size() > 0 else -1
		var status_trace := int(completed[1]) if completed.size() > 1 else -1
		var error_trace := ""
		if completed.size() != 4:
			error_trace = "The local RIISHE service returned an incomplete response."
		elif result_code_trace != HTTPRequest.RESULT_SUCCESS:
			error_trace = "Local service connection failed. Check that it is running."
		elif status_trace < 200 or status_trace >= 300:
			error_trace = "The local service rejected the request (HTTP %d)." % status_trace
		print("M523 RPC TRANSPORT: " + JSON.stringify({"result_code": result_code_trace,
			"http_status": status_trace,
			"response_bytes": PackedByteArray(completed[3]).size() if completed.size() > 3 else 0,
			"endpoint_host": "127.0.0.1", "endpoint_port": _endpoint.get_slice(":", 2).to_int(),
			"error_text": error_trace, "error_sha256": error_trace.sha256_text()}))
	if completed.size() != 4:
		return {"status": "error", "error": "The local RIISHE service returned an incomplete response."}
	var result_code := int(completed[0])
	var response_code := int(completed[1])
	if result_code != HTTPRequest.RESULT_SUCCESS:
		return {"status": "error", "error": "Local service connection failed. Check that it is running."}
	if response_code < 200 or response_code >= 300:
		return {"status": "error", "error": "The local service rejected the request (HTTP %d)." % response_code}
	var envelope = JSON.parse_string(PackedByteArray(completed[3]).get_string_from_utf8())
	if typeof(envelope) != TYPE_DICTIONARY or typeof(envelope.get("result")) != TYPE_DICTIONARY:
		return {"status": "error", "error": "The local service returned an invalid response."}
	return envelope.result


func status() -> Dictionary:
	return await _rpc("riishe.status")


func list_conversations(history_consent: bool) -> Dictionary:
	if typeof(history_consent) != TYPE_BOOL or not history_consent:
		return {"status": "denied", "error": "Enable history consent to view saved conversations."}
	return await _rpc("riishe.conversations.list", {"history_consent": history_consent})


func get_conversation(conversation_id: String, history_consent: bool) -> Dictionary:
	if not _valid_conversation_id(conversation_id) or not history_consent:
		return {"status": "denied", "error": "A valid conversation and explicit history consent are required."}
	return await _rpc("riishe.conversations.get", {
		"conversation_id": conversation_id, "history_consent": history_consent,
	})


func delete_conversation(conversation_id: String, history_consent: bool, confirmed: bool) -> Dictionary:
	if not _valid_conversation_id(conversation_id) or not history_consent or not confirmed:
		return {"status": "denied", "error": "History consent and explicit confirmation are required."}
	return await _rpc("riishe.conversations.delete", {
		"conversation_id": conversation_id, "history_consent": history_consent,
		"confirmed": confirmed,
	})


func start_chat(conversation_id: String, prompt: String, history_consent: bool,
		remote_consent: bool = false, context_messages: Array = []) -> Dictionary:
	if not _valid_conversation_id(conversation_id):
		return {"status": "error", "error": "Conversation identifier is invalid."}
	if typeof(prompt) != TYPE_STRING or prompt.strip_edges().is_empty():
		return {"status": "error", "error": "Write a message before sending."}
	if prompt.to_utf8_buffer().size() > MAX_PROMPT_BYTES:
		return {"status": "error", "error": "This message exceeds the 1 MiB limit."}
	if typeof(history_consent) != TYPE_BOOL or typeof(remote_consent) != TYPE_BOOL:
		return {"status": "error", "error": "History and remote-processing consent must be explicit booleans."}
	if typeof(context_messages) != TYPE_ARRAY or context_messages.size() > 32:
		return {"status": "error", "error": "Remote active-thread context must contain at most 32 messages."}
	var params := {
		"conversation_id": conversation_id, "prompt": prompt,
		"history_consent": history_consent, "max_tokens": 512,
	}
	if remote_consent:
		params["remote_consent"] = true
		params["context_messages"] = context_messages
	return await _rpc("riishe.chat.start", params)


func poll_chat(request_id: String, cursor: int) -> Dictionary:
	if not _valid_request_id(request_id) or cursor < 0:
		return {"status": "error", "error": "Chat polling cursor is invalid."}
	return await _rpc("riishe.chat.poll", {"request_id": request_id, "cursor": cursor})


func cancel_chat(request_id: String) -> Dictionary:
	if not _valid_request_id(request_id):
		return {"status": "error", "error": "Chat request identifier is invalid."}
	return await _rpc("riishe.chat.cancel", {"request_id": request_id})


func close_chat(request_id: String) -> Dictionary:
	if not _valid_request_id(request_id):
		return {"status": "error", "error": "Chat request identifier is invalid."}
	return await _rpc("riishe.chat.close", {"request_id": request_id})


static func _valid_conversation_id(value: String) -> bool:
	if value.is_empty() or value.length() > 96:
		return false
	for character in value:
		if not (character in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-"):
			return false
	return true


static func _valid_request_id(value: String) -> bool:
	if value.length() != 32:
		return false
	for character in value:
		if not (character in "0123456789abcdef"):
			return false
	return true
