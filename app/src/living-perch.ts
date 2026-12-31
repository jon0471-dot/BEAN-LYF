import { invoke } from "@tauri-apps/api/core";

export function isPerchRequest(text: string) {
  return /^(?:(?:please|now|can you|could you|would you)\s+)*(?:stay|sit|stand|perch|move|keep)\s+(?:beside|by|next to|alongside)\s+(?:(?:my|the|this|that)\s+)?(?:(?:active|current|selected)\s+)?(?:window|app|application)[.!?]?$/i.test(
    text.trim(),
  );
}

// Only the native permission prompt can start a session. The caller owns
// cancellation, including while Windows is waiting for the user's choice.
export async function startPerch(
  id: string,
  signal: AbortSignal,
  paused: () => boolean,
  onStop: (message: string) => void,
): Promise<string> {
  const token = crypto.randomUUID();
  const request = (action: "start" | "step" | "stop") =>
    invoke<boolean>("pet_desktop_perch", { id, token, action });
  let timer: number | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    void request("stop").catch(() => {});
  };
  const ended = "Window tracking stopped.";
  const tick = async (first = false): Promise<string> => {
    try {
      if (first) await request("start");
      if (stopped) return ended;
      const waiting = paused();
      const overlap = !waiting && (await request("step"));
      if (stopped) return ended;
      timer = window.setTimeout(
        () => void tick(),
        document.documentElement.classList.contains("low-resource") ? 750 : 300,
      );
      if (waiting) return "Window selected. Resume to move beside it.";
      return overlap
        ? "I'm following the window at the screen edge. There isn't enough room to fit fully beside it."
        : "I'm staying beside that window. Use Stop, Esc or drag me away to finish.";
    } catch (error) {
      if (stopped) return ended;
      stop();
      const message = typeof error === "string" ? error : ended;
      onStop(message);
      return message;
    }
  };
  if (signal.aborted) return ended;
  signal.addEventListener("abort", stop, { once: true });
  return tick(true);
}
