import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./pet-desktop.css";

type Pair = [number, number];
type Switch = "alwaysOnTop" | "lowResource" | "minimizeToTray" | "startup";
type DesktopSettings = {
  size: Pair;
  displays: { origin: Pair; size: Pair; selected: boolean }[];
  alwaysOnTop: boolean;
  lowResource: boolean;
  minimizeToTray: boolean;
  trayAvailable: boolean;
  startup: boolean | null;
  startupError: string | null;
};
type DesktopAction =
  | { kind: Switch; enabled: boolean }
  | { kind: "placement"; screen: Pair; size: Pair; corner?: string };

const read = () => invoke<DesktopSettings>("pet_desktop_settings");
const update = (action: DesktopAction) => invoke<void>("pet_desktop_update", { action });

function applySettings(settings: DesktopSettings): void {
  document.documentElement.classList.toggle("low-resource", settings.lowResource);
  const toggle = document.querySelector<HTMLButtonElement>("[data-top-toggle]");
  if (toggle) {
    toggle.setAttribute("aria-pressed", String(settings.alwaysOnTop));
    toggle.textContent = "Stay on top: " + (settings.alwaysOnTop ? "On" : "Off");
  }
}

export function followDesktop(surface: HTMLElement, id: string, config: Record<string, string>, report: (msg: string) => void) {
  if (!isTauri() || !/Windows/i.test(navigator.userAgent) || getCurrentWindow().label !== "companion") return;
  const track = config.follow === "yes";
  if (!track && config.perch !== "edge") return;
  async function tick() {
    if (!surface.isConnected || surface.dataset.runtimeControl) return;
    const low = document.documentElement.classList.contains("low-resource");
    if (!document.hidden && !surface.matches(":active") && !surface.querySelector("details[open]")) {
      try {
        await invoke("pet_desktop_step", { id });
      } catch (e) {
        report("Desktop movement paused. " + String(e));
        return;
      }
      if (!track) return;
    }
    if (surface.isConnected) window.setTimeout(tick, document.hidden || low ? 500 : 70);
  }
  void tick();
}

export function initPetDesktop(): void {
  if (!isTauri() || !/Windows/i.test(navigator.userAgent)) return;
  let request = 0;
  const refresh = () => {
    const id = ++request;
    void read().then((settings) => {
      if (id === request) applySettings(settings);
    }).catch(() => { /* Keep the existing appearance until preferences are available. */ });
  };
  void listen("pet-desktop-changed", refresh).then((unlisten) => {
    window.addEventListener("beforeunload", unlisten, { once: true });
  }).catch(() => {});
  refresh();
}

// Native dragging retains mixed-DPI coordinates and monitor transitions. A
// click or keyboard activation still belongs to the pet, even on touchscreens.
export function bindPetDrag(element: HTMLElement): void {
  if (!isTauri() || getCurrentWindow().label !== "companion") return;
  let start: { pointer: number; x: number; y: number } | undefined;
  let dragged = false;
  element.classList.add("pet-drag-target");
  element.addEventListener("dragstart", event => event.preventDefault());
  element.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    dragged = false;
    start = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    element.setPointerCapture?.(event.pointerId);
  });
  const release = (event: PointerEvent) => {
    if (start?.pointer === event.pointerId) start = undefined;
  };
  element.addEventListener("pointerup", release);
  element.addEventListener("pointercancel", release);
  element.addEventListener("lostpointercapture", release);
  element.addEventListener("pointermove", event => {
    if (!start || event.pointerId !== start.pointer || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
    start = undefined;
    dragged = true;
    element.releasePointerCapture?.(event.pointerId);
    void getCurrentWindow().startDragging().catch(error => {
      const bubble = document.getElementById("companion-bubble");
      if (bubble) bubble.textContent = "Could not move the pet. " + String(error);
    });
  });
  element.addEventListener("click", event => {
    if (dragged && event.detail > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dragged = false;
    }
  }, true);
}

export function mountDesktopSettings(host: HTMLElement, close: () => void): void {
  const section = document.createElement("section");
  section.className = "pet-desktop-panel";
  section.setAttribute("aria-label", "Desktop settings");
  section.innerHTML = `
    <header><strong>Desktop settings</strong><button type="button" data-done>Done</button></header>
    <p role="status">Reading preferences…</p>
    <fieldset hidden>
      <label><input type="checkbox" data-switch="alwaysOnTop">Always on top</label>
      <label><input type="checkbox" data-switch="lowResource">Low-resource mode</label>
      <small>Pause decorative motion and reduce glass effects.</small>
      <label><input type="checkbox" data-switch="minimizeToTray">Minimize BEAN LYF to the tray</label>
      <small data-tray-help>Click the tray icon to restore the app. Right-click to show or hide your pet.</small>
      <label><input type="checkbox" data-switch="startup">Start with Windows</label>
      <small data-start-help>Open your visible pet at sign-in, or BEAN LYF if no pet is visible. This saves local model and runtime paths on this PC for sign-in. Turn it off to forget them.</small>
      <label>Pet size<select data-size>
        <option value="280,330">Small</option><option value="340,390">Medium</option>
        <option value="420,490">Large</option><option value="520,600">Extra large</option>
      </select></label>
      <label>Display<select data-screen></select></label>
      <div class="pet-corners" role="group" aria-label="Move pet to a corner">
        <button type="button" data-corner="topLeft" aria-label="Top left">↖</button>
        <button type="button" data-corner="topRight" aria-label="Top right">↗</button>
        <button type="button" data-corner="bottomLeft" aria-label="Bottom left">↙</button>
        <button type="button" data-corner="bottomRight" aria-label="Bottom right">↘</button>
      </div>
      <button type="button" data-pass hidden>Enable click-through</button>
      <small data-pass-help hidden>Show your pet again from the tray or BEAN LYF to restore clicks.</small>
    </fieldset>`;
  host.replaceChildren(section);
  const find = <T extends HTMLElement>(selector: string) => section.querySelector<T>(selector)!;
  const fields = find<HTMLFieldSetElement>("fieldset");
  const status = find("[role=status]");
  const size = find<HTMLSelectElement>("[data-size]");
  const screen = find<HTMLSelectElement>("[data-screen]");
  const pass = find<HTMLButtonElement>("[data-pass]");
  const switches = Array.from(section.querySelectorAll<HTMLInputElement>("[data-switch]"));
  const done = find<HTMLButtonElement>("[data-done]");
  done.addEventListener("click", close);

  if (!isTauri()) {
    status.textContent = "Available in the Windows desktop app.";
    return;
  }

  const paint = (settings: DesktopSettings) => {
    applySettings(settings);
    for (const control of switches) {
      const property = control.dataset.switch as Switch;
      control.disabled = settings[property] === null || (property === "minimizeToTray" && !settings.trayAvailable);
      control.checked = !!settings[property];
    }
    if (settings.startupError) find("[data-start-help]").textContent = settings.startupError;
    if (!settings.trayAvailable) find("[data-tray-help]").textContent = "The Windows tray is unavailable.";
    const value = settings.size.join(",");
    size.querySelector("[data-custom]")?.remove();
    if (!Array.from(size.options).some(o => o.value === value)) {
      const custom = new Option("Custom · " + settings.size.join(" × "), value);
      custom.dataset.custom = "true";
      size.add(custom);
    }
    size.value = value;
    screen.replaceChildren(...settings.displays.map((display, i) =>
      new Option((i + 1) + " · " + display.size.join(" × "), display.origin.join(","), false, display.selected)));
    screen.disabled = size.disabled = !settings.displays.length;
    for (const button of section.querySelectorAll<HTMLButtonElement>("[data-corner]")) {
      button.disabled = size.disabled;
    }
    pass.hidden = find("[data-pass-help]").hidden = getCurrentWindow().label !== "companion";
    fields.hidden = false;
  };

  const load = async (action?: DesktopAction) => {
    fields.disabled = done.disabled = true;
    status.textContent = action ? "Saving…" : "Reading preferences…";
    try {
      if (action) await update(action);
      paint(await read());
      status.textContent = action ? "Saved on this device." : "Changes save automatically.";
    } catch (error) {
      status.textContent = String(error);
      if (action) {
        try { paint(await read()); } catch { fields.hidden = true; }
      }
    } finally {
      fields.disabled = done.disabled = false;
    }
  };
  for (const control of switches) {
    control.addEventListener("change", () => void load({
      kind: control.dataset.switch as Switch, enabled: control.checked,
    }));
  }
  const place = (corner?: string) => void load({
    kind: "placement", corner, screen: screen.value.split(",").map(Number) as Pair,
    size: size.value.split(",").map(Number) as Pair,
  });
  screen.addEventListener("change", () => place("bottomRight"));
  size.addEventListener("change", () => place());
  for (const button of section.querySelectorAll<HTMLButtonElement>("[data-corner]")) {
    button.addEventListener("click", () => place(button.dataset.corner));
  }
  pass.addEventListener("click", async () => {
    try {
      await invoke("set_companion_click_through", { enabled: true });
      close();
    } catch (error) {
      status.textContent = String(error);
    }
  });
  void load();
}
