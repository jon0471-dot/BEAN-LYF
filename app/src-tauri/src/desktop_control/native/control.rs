//! One foreground application, one exact accessible name, one approved action.
//! Never search the desktop root, replay an action, or fall back to global input.
use super::{
    super::{selector::clean, Marker},
    editor, indicator, observation, target, Report, Session,
};
use std::time::{Duration, Instant};
use windows::{
    core::{Owned, Result as WinResult, BSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, HWND, POINT, RECT},
        Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
        System::{SystemInformation::GetSystemWindowsDirectoryW, Threading::*},
        UI::{Accessibility::*, Input::KeyboardAndMouse::IsWindowEnabled, WindowsAndMessaging::*},
    },
};

const BLOCKED: &str = "Choose a regular, non-elevated application outside BEAN LYF.";
const UNAVAILABLE: &str =
    "The app's accessibility data is unavailable. Check the app before retrying.";
const CHANGED: &str = "The selected control changed. Check the app before retrying.";
const UNSUPPORTED: &str = "This control does not support the requested accessibility action.";
const MAX_CONTROLS: usize = 512;
const MAX_PREVIEW: usize = 2048;

fn blocked_image(image: &str, windows: &str) -> bool {
    let image = image.to_ascii_lowercase();
    let name = image.rsplit('\\').next().unwrap_or_default();
    (image.starts_with(&format!("{}\\", windows.to_ascii_lowercase()))
        && !matches!(
            name,
            "notepad.exe" | "mspaint.exe" | "calc.exe" | "write.exe"
        ))
        || matches!(
            name,
            "" | "explorer.exe"
                | "systemsettings.exe"
                | "applicationframehost.exe"
                | "credentialuibroker.exe"
                | "consent.exe"
                | "logonui.exe"
                | "securityhealthsystray.exe"
                | "sechealthui.exe"
                | "taskmgr.exe"
                | "regedit.exe"
                | "mmc.exe"
                | "msiexec.exe"
                | "windowsterminal.exe"
                | "openconsole.exe"
                | "conhost.exe"
                | "cmd.exe"
                | "powershell.exe"
                | "powershell_ise.exe"
                | "pwsh.exe"
                | "wsl.exe"
                | "wscript.exe"
                | "cscript.exe"
                | "mshta.exe"
                | "bash.exe"
                | "mintty.exe"
        )
}

// Retain the checked process throughout the UIA operation to prevent PID reuse.
fn application(hwnd: HWND, pid: u32) -> Result<Owned<HANDLE>, String> {
    if hwnd.is_invalid()
        || pid <= 4
        || pid == std::process::id()
        || unsafe { GetAncestor(hwnd, GA_ROOT) } != hwnd
        || unsafe { GetShellWindow() } == hwnd
        || !unsafe { IsWindowVisible(hwnd) }.as_bool()
        || !unsafe { IsWindowEnabled(hwnd) }.as_bool()
        || matches!(
            target::class(hwnd).as_str(),
            "" | "WorkerW"
                | "Progman"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "ConsoleWindowClass"
                | "CASCADIA_HOSTING_WINDOW_CLASS"
        )
    {
        return Err(BLOCKED.into());
    }
    unsafe {
        let process = Owned::new(
            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).map_err(|_| BLOCKED)?,
        );
        let mut token = Owned::<HANDLE>::default();
        OpenProcessToken(*process, TOKEN_QUERY, &mut *token).map_err(|_| BLOCKED)?;
        let mut elevation = TOKEN_ELEVATION::default();
        let mut returned = 0;
        let size = std::mem::size_of::<TOKEN_ELEVATION>() as u32;
        GetTokenInformation(
            *token,
            TokenElevation,
            Some(std::ptr::from_mut(&mut elevation).cast()),
            size,
            &mut returned,
        )
        .map_err(|_| BLOCKED)?;
        if returned != size || elevation.TokenIsElevated != 0 {
            return Err(BLOCKED.into());
        }
        let mut image = [0u16; 1024];
        let mut length = image.len() as u32;
        QueryFullProcessImageNameW(
            *process,
            PROCESS_NAME_WIN32,
            PWSTR(image.as_mut_ptr()),
            &mut length,
        )
        .map_err(|_| BLOCKED)?;
        let mut windows = [0u16; 512];
        let count = GetSystemWindowsDirectoryW(Some(&mut windows)) as usize;
        if count == 0
            || count >= windows.len()
            || blocked_image(
                &String::from_utf16_lossy(&image[..length as usize]),
                &String::from_utf16_lossy(&windows[..count]),
            )
            || target::owner(hwnd) != pid
        {
            return Err(BLOCKED.into());
        }
        Ok(process)
    }
}

pub(super) fn eligible(hwnd: HWND) -> Result<(), String> {
    application(hwnd, target::owner(hwnd)).map(drop)
}

fn uia<T>(result: WinResult<T>) -> Result<T, String> {
    result.map_err(|_| UNAVAILABLE.to_owned())
}

// A successful null COM pointer means end of siblings. All other provider errors
// make uniqueness unknowable, so never act on a partial search.
fn next(result: WinResult<IUIAutomationElement>) -> Result<Option<IUIAutomationElement>, String> {
    match result {
        Ok(item) => Ok(Some(item)),
        Err(error) if error.code() == windows::core::Error::empty().code() => Ok(None),
        Err(_) => Err(UNAVAILABLE.into()),
    }
}

fn role(kind: UIA_CONTROLTYPE_ID) -> Option<&'static str> {
    // Do not treat static text or document contents as control names.
    [
        (UIA_ButtonControlTypeId, "Button"),
        (UIA_SplitButtonControlTypeId, "Split button"),
        (UIA_CheckBoxControlTypeId, "Checkbox"),
        (UIA_ComboBoxControlTypeId, "Combo box"),
        (UIA_EditControlTypeId, "Field"),
        (UIA_HyperlinkControlTypeId, "Link"),
        (UIA_ListControlTypeId, "List"),
        (UIA_ListItemControlTypeId, "List item"),
        (UIA_MenuControlTypeId, "Menu"),
        (UIA_MenuItemControlTypeId, "Menu item"),
        (UIA_RadioButtonControlTypeId, "Radio button"),
        (UIA_TabItemControlTypeId, "Tab"),
        (UIA_TreeControlTypeId, "Tree"),
        (UIA_TreeItemControlTypeId, "Tree item"),
        (UIA_SliderControlTypeId, "Slider"),
        (UIA_DataGridControlTypeId, "Grid"),
        (UIA_DataItemControlTypeId, "Row"),
        (UIA_HeaderItemControlTypeId, "Column"),
        (UIA_PaneControlTypeId, "Pane"),
        (UIA_DocumentControlTypeId, "Document"),
        (UIA_CustomControlTypeId, "Control"),
        (UIA_WindowControlTypeId, "Window"),
    ]
    .into_iter()
    .find_map(|(id, label)| (kind == id).then_some(label))
}

fn same_name(left: &str, right: &str) -> bool {
    fn label(s: &str) -> &str {
        s.strip_suffix("...")
            .or_else(|| s.strip_suffix('…'))
            .unwrap_or(s)
            .trim_end()
    }
    let left = label(left);
    !left.is_empty() && left.eq_ignore_ascii_case(label(right))
}

fn include_label(name: &str, label: &str, already_found: bool) -> Result<bool, String> {
    if !clean(label, 160) || label.trim() != label {
        return Ok(false);
    }
    if name.is_empty() {
        return Ok(true);
    }
    if !same_name(label, name) {
        return Ok(false);
    }
    if already_found {
        return Err("Several controls share this name. Choose one manually.".into());
    }
    Ok(true)
}

struct Window {
    hwnd: HWND,
    pid: u32,
    api: IUIAutomation2,
    _process: Owned<HANDLE>,
    // COM interfaces must be released before the apartment is uninitialized.
    _apartment: editor::Apartment,
}

struct Control {
    element: IUIAutomationElement,
    name: String,
    kind: UIA_CONTROLTYPE_ID,
}

impl Window {
    fn open(session: &Session<'_>) -> Result<Self, String> {
        session.check()?;
        let hwnd = session.selected.ok_or(BLOCKED)?;
        let pid = target::owner(hwnd);
        let process = application(hwnd, pid)?;
        let apartment = uia(editor::Apartment::begin())?;
        let api = uia(editor::automation())?;
        Ok(Self {
            hwnd,
            pid,
            api,
            _process: process,
            _apartment: apartment,
        })
    }

    fn check(&self, session: &Session<'_>) -> Result<(), String> {
        session.check()?;
        if unsafe { GetForegroundWindow() } != self.hwnd
            || target::owner(self.hwnd) != self.pid
            || !unsafe { IsWindowEnabled(self.hwnd) }.as_bool()
            || !unsafe { IsWindowVisible(self.hwnd) }.as_bool()
        {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    fn scan(&self, session: &Session<'_>, name: &str) -> Result<Vec<Control>, String> {
        self.check(session)?;
        let root = uia(unsafe { self.api.ElementFromHandle(self.hwnd) })?;
        if uia(unsafe { root.CurrentProcessId() })? as u32 != self.pid
            || uia(unsafe { root.CurrentIsPassword() })?.as_bool()
        {
            return Err(BLOCKED.into());
        }
        let walker = uia(unsafe { self.api.ControlViewWalker() })?;
        let cache = uia(unsafe { self.api.CreateCacheRequest() })?;
        // Cache only metadata. Never request labels on password controls or
        // read field values during discovery.
        for id in [
            UIA_ProcessIdPropertyId,
            UIA_ControlTypePropertyId,
            UIA_IsPasswordPropertyId,
            UIA_IsOffscreenPropertyId,
        ] {
            uia(unsafe { cache.AddProperty(id) })?;
        }
        let mut parents = vec![root];
        let mut found = Vec::new();
        let mut count = 0;
        while let Some(parent) = parents.pop() {
            self.check(session)?;
            let mut item = next(unsafe { walker.GetFirstChildElementBuildCache(&parent, &cache) })?;
            while let Some(child) = item {
                self.check(session)?;
                count += 1;
                if count > MAX_CONTROLS {
                    return Err("Too many controls. Narrow the view and try again.".into());
                }
                if uia(unsafe { child.CachedProcessId() })? as u32 == self.pid
                    && !uia(unsafe { child.CachedIsPassword() })?.as_bool()
                    && !uia(unsafe { child.CachedIsOffscreen() })?.as_bool()
                {
                    let kind = uia(unsafe { child.CachedControlType() })?;
                    if role(kind).is_some() {
                        let label = uia(unsafe { child.CurrentName() })?.to_string();
                        if include_label(name, &label, !found.is_empty())? {
                            found.push(Control {
                                element: child.clone(),
                                name: label,
                                kind,
                            });
                            if name.is_empty() && found.len() >= 48 {
                                return Ok(found);
                            }
                        }
                    }
                    if kind != UIA_EditControlTypeId {
                        parents.push(child.clone());
                    }
                }
                self.check(session)?;
                item = next(unsafe { walker.GetNextSiblingElementBuildCache(&child, &cache) })?;
            }
        }
        Ok(found)
    }

    fn find(&self, session: &Session<'_>, name: &str) -> Result<Control, String> {
        if !clean(name, 160) {
            return Err("Choose a named control.".into());
        }
        self.scan(session, name)?
            .pop()
            .ok_or_else(|| "No visible accessible control matched that name.".into())
    }

    fn bounds(&self, session: &Session<'_>, control: &Control) -> Result<RECT, String> {
        self.check(session)?;
        let element = &control.element;
        if uia(unsafe { element.CurrentIsPassword() })?.as_bool()
            || uia(unsafe { element.CurrentControlType() })? != control.kind
            || uia(unsafe { element.CurrentName() })? != control.name
        {
            return Err(CHANGED.into());
        }
        let bounds = editor::visible_control(element, self.hwnd, self.pid)?;
        self.check(session)?;
        Ok(bounds)
    }
}

fn point_target(
    name: &str,
    session: &Session<'_>,
    require_focus: bool,
) -> Result<(HWND, RECT), String> {
    let window = Window::open(session)?;
    let control = window.find(session, name)?;
    let bounds = window.bounds(session, &control)?;
    let midpoint = |a: i32, b: i32| (i64::from(a) + (i64::from(b) - i64::from(a)) / 2) as i32;
    let center = POINT {
        x: midpoint(bounds.left, bounds.right),
        y: midpoint(bounds.top, bounds.bottom),
    };
    let raw = uia(unsafe { window.api.ElementFromPoint(center) })?;
    if uia(unsafe { raw.CurrentProcessId() })? as u32 != window.pid
        || uia(unsafe { raw.CurrentIsPassword() })?.as_bool()
    {
        return Err(CHANGED.into());
    }
    // A button's painted icon can be a raw descendant. Normalize to the
    // control view used for the name lookup before checking UIA identity.
    let walker = uia(unsafe { window.api.ControlViewWalker() })?;
    let hit = uia(unsafe { walker.NormalizeElement(&raw) })?;
    if !uia(unsafe { window.api.CompareElements(&hit, &control.element) })?.as_bool() {
        return Err(
            "The center belongs to a different control. Choose a more specific name.".into(),
        );
    }
    if require_focus && !uia(unsafe { control.element.CurrentHasKeyboardFocus() })?.as_bool() {
        return Err("The named control does not have keyboard focus.".into());
    }
    if window.bounds(session, &control)? != bounds {
        return Err(CHANGED.into());
    }
    Ok((window.hwnd, bounds))
}

pub(super) fn locate(name: &str, session: &Session<'_>) -> Result<(HWND, RECT), String> {
    point_target(name, session, false)
}

pub(super) fn focused(name: &str, session: &Session<'_>) -> Result<(HWND, RECT), String> {
    point_target(name, session, true)
}

fn inspect(window: &Window, session: &Session<'_>, name: &str) -> Result<Report, String> {
    let mut preview = String::new();
    for control in window.scan(session, name)? {
        window.check(session)?;
        let item = &control.element;
        if uia(unsafe { item.CurrentIsPassword() })?.as_bool()
            || uia(unsafe { item.CurrentIsOffscreen() })?.as_bool()
            || uia(unsafe { item.CurrentProcessId() })? as u32 != window.pid
        {
            continue;
        }
        let state = if uia(unsafe { item.CurrentIsEnabled() })?.as_bool() {
            ""
        } else {
            " (disabled)"
        };
        let line = format!(
            "{} · {}{state}\n",
            role(control.kind).ok_or(UNAVAILABLE)?,
            control.name
        );
        if preview.len() + line.len() > MAX_PREVIEW {
            break;
        }
        preview.push_str(&line);
    }
    window.check(session)?;
    if preview.is_empty() {
        return Err("No matching accessible controls were visible.".into());
    }
    Ok(Report {
        text: Some(preview.trim_end().to_owned()),
        ..Report::verified("I listed visible accessible control names in the local preview, limited to 48 entries.")
    })
}

// Positions are preview-only. They never become an input command or a handle.
fn marker(
    crop: RECT,
    bounds: RECT,
    name: &str,
    role: &'static str,
    enabled: bool,
) -> Option<Marker> {
    let area = observation::clip(crop, bounds)?;
    let percent =
        |v, lo, hi| 100.0 * (f64::from(v) - f64::from(lo)) / (f64::from(hi) - f64::from(lo));
    let x = percent(area.left, crop.left, crop.right);
    let y = percent(area.top, crop.top, crop.bottom);
    Some(Marker {
        name: name.to_owned(),
        role,
        enabled,
        x,
        y,
        w: percent(area.right, crop.left, crop.right) - x,
        h: percent(area.bottom, crop.top, crop.bottom) - y,
    })
}

pub(super) fn map_window(session: &Session<'_>, title: &str) -> Result<Report, String> {
    let window = Window::open(session)?;
    let crop = observation::window_crop(window.hwnd)?;
    let stable = || -> Result<(), String> {
        window.check(session)?;
        if observation::title(window.hwnd) != title
            || observation::window_crop(window.hwnd)? != crop
        {
            return Err(CHANGED.into());
        }
        Ok(())
    };
    stable()?;
    let controls = window.scan(session, "")?;
    let measure = || -> Result<Vec<Marker>, String> {
        let mut markers = Vec::new();
        for control in &controls {
            window.check(session)?;
            let item = &control.element;
            unsafe {
                if uia(item.CurrentProcessId())? as u32 != window.pid
                    || uia(item.CurrentIsPassword())?.as_bool()
                    || uia(item.CurrentIsOffscreen())?.as_bool()
                    || uia(item.CurrentControlType())? != control.kind
                    || uia(item.CurrentName())? != control.name
                {
                    return Err(CHANGED.into());
                }
                if let Some(entry) = marker(
                    crop,
                    uia(item.CurrentBoundingRectangle())?,
                    &control.name,
                    role(control.kind).ok_or(UNAVAILABLE)?,
                    uia(item.CurrentIsEnabled())?.as_bool(),
                ) {
                    markers.push(entry);
                }
            }
        }
        Ok(markers)
    };
    checked_map(stable, measure, || {
        observation::snapshot_crop(session, crop)
    })
}

fn checked_map(
    stable: impl Fn() -> Result<(), String>,
    measure: impl Fn() -> Result<Vec<Marker>, String>,
    capture: impl FnOnce() -> Result<String, String>,
) -> Result<Report, String> {
    let markers = measure()?;
    if markers.is_empty() {
        return Err("No named controls were visible in the selected window.".into());
    }
    stable()?;
    let snapshot = capture()?;
    stable()?;
    if markers != measure()? {
        return Err(CHANGED.into());
    }
    stable()?;
    Ok(Report {
        markers,
        snapshot:Some(snapshot),
        ..Report::verified(
            "Mapped up to 48 controls on one local window preview. Overlapping windows may obscure them."
        )
    })
}

fn moved(before: f64, after: f64, down: bool) -> bool {
    (0.0..=100.0).contains(&before)
        && (0.0..=100.0).contains(&after)
        && if down { after > before } else { after < before }
}

pub(super) fn run(
    verb: &str,
    name: &str,
    value: &str,
    session: &Session<'_>,
) -> Result<Report, String> {
    let window = Window::open(session)?;
    if verb == "inspect" {
        return inspect(&window, session, name);
    }
    let control = window.find(session, name)?;
    let item = &control.element;
    let bounds = window.bounds(session, &control)?;
    let ready = || -> Result<(), String> {
        if window.bounds(session, &control)? != bounds {
            return Err(CHANGED.into());
        }
        Ok(())
    };
    // Providers can apply changes asynchronously. Poll only the postcondition,
    // never replay a delivered command on a slow or disappearing control.
    let verify = |read: &dyn Fn() -> WinResult<bool>, summary| {
        let end = Instant::now() + Duration::from_millis(1500);
        loop {
            window.check(session)?;
            if uia(read())? {
                window.check(session)?;
                return Ok(Report::verified(summary));
            }
            if Instant::now() >= end {
                return Err(
                    "I could not verify the change. Check the app before retrying.".to_string(),
                );
            }
            session.wait()?;
        }
    };
    match verb {
        "guide" => {
            let _guide = indicator::Guide::show(bounds, &control.name)?;
            let until = Instant::now() + Duration::from_secs(3);
            while Instant::now() < until {
                ready()?;
                session.wait()?;
            }
            ready()?;
            Ok(Report::verified(
                "I pointed to the named control for three seconds.",
            ))
        }
        "click" => {
            let pattern: IUIAutomationInvokePattern =
                unsafe { item.GetCurrentPatternAs(UIA_InvokePatternId) }
                    .map_err(|_| UNSUPPORTED)?;
            ready()?;
            uia(unsafe { pattern.Invoke() })?;
            session.check()?;
            Ok(Report::delivered(
                "Windows accepted the click request. Check the app for its effect.",
            ))
        }
        "focus" => {
            if !uia(unsafe { item.CurrentIsKeyboardFocusable() })?.as_bool() {
                return Err(UNSUPPORTED.into());
            }
            ready()?;
            uia(unsafe { item.SetFocus() })?;
            verify(
                &|| unsafe { Ok(item.CurrentHasKeyboardFocus()?.as_bool()) },
                "Verified keyboard focus on the named control.",
            )
        }
        "select" => {
            let pattern: IUIAutomationSelectionItemPattern =
                unsafe { item.GetCurrentPatternAs(UIA_SelectionItemPatternId) }
                    .map_err(|_| UNSUPPORTED)?;
            ready()?;
            uia(unsafe { pattern.Select() })?;
            verify(
                &|| unsafe { Ok(pattern.CurrentIsSelected()?.as_bool()) },
                "Verified the named item is selected.",
            )
        }
        "toggle" => {
            let pattern: IUIAutomationTogglePattern =
                unsafe { item.GetCurrentPatternAs(UIA_TogglePatternId) }
                    .map_err(|_| UNSUPPORTED)?;
            let before = uia(unsafe { pattern.CurrentToggleState() })?;
            ready()?;
            uia(unsafe { pattern.Toggle() })?;
            verify(
                &|| unsafe { Ok(pattern.CurrentToggleState()? != before) },
                "Verified the toggle changed state.",
            )
        }
        "expand" | "collapse" => {
            let pattern: IUIAutomationExpandCollapsePattern =
                unsafe { item.GetCurrentPatternAs(UIA_ExpandCollapsePatternId) }
                    .map_err(|_| UNSUPPORTED)?;
            let expand = verb == "expand";
            let (expected, summary) = if expand {
                (
                    ExpandCollapseState_Expanded,
                    "Verified the control is expanded.",
                )
            } else {
                (
                    ExpandCollapseState_Collapsed,
                    "Verified the control is collapsed.",
                )
            };
            let before = uia(unsafe { pattern.CurrentExpandCollapseState() })?;
            if before == ExpandCollapseState_LeafNode {
                return Err(UNSUPPORTED.into());
            }
            ready()?;
            if before != expected {
                uia(unsafe {
                    if expand {
                        pattern.Expand()
                    } else {
                        pattern.Collapse()
                    }
                })?;
            }
            verify(
                &|| unsafe { Ok(pattern.CurrentExpandCollapseState()? == expected) },
                summary,
            )
        }
        "type" => {
            if control.kind != UIA_EditControlTypeId || !clean(value, 512) {
                return Err("Choose an editable single-line field and plain text.".into());
            }
            let pattern: IUIAutomationValuePattern =
                unsafe { item.GetCurrentPatternAs(UIA_ValuePatternId) }.map_err(|_| UNSUPPORTED)?;
            if uia(unsafe { pattern.CurrentIsReadOnly() })?.as_bool() {
                return Err("The field is read-only.".into());
            }
            let text = BSTR::from(value);
            ready()?;
            uia(unsafe { pattern.SetValue(&text) })?;
            verify(
                &|| unsafe {
                    Ok(!item.CurrentIsPassword()?.as_bool() && pattern.CurrentValue()? == text)
                },
                "Verified the field contains the approved text.",
            )
        }
        "scrollUp" | "scrollDown" => {
            let pattern: IUIAutomationScrollPattern =
                unsafe { item.GetCurrentPatternAs(UIA_ScrollPatternId) }
                    .map_err(|_| UNSUPPORTED)?;
            if !uia(unsafe { pattern.CurrentVerticallyScrollable() })?.as_bool() {
                return Err(UNSUPPORTED.into());
            }
            let down = verb == "scrollDown";
            let before = uia(unsafe { pattern.CurrentVerticalScrollPercent() })?;
            if !(0.0..=100.0).contains(&before) {
                return Err(UNSUPPORTED.into());
            }
            let amount = if down {
                ScrollAmount_SmallIncrement
            } else {
                ScrollAmount_SmallDecrement
            };
            ready()?;
            uia(unsafe { pattern.Scroll(ScrollAmount_NoAmount, amount) })?;
            verify(
                &|| unsafe { Ok(moved(before, pattern.CurrentVerticalScrollPercent()?, down)) },
                "Verified the control scrolled in the requested direction.",
            )
        }
        _ => Err(UNSUPPORTED.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_map_pixels_align_with_clipped_controls_after_scaling() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let rect = |left, top, right, bottom| RECT {
            left,
            top,
            right,
            bottom,
        };
        let crop = rect(-768, -96, 1792, 160);
        let measure = || {
            Ok(vec![
                marker(
                    crop,
                    rect(-960, -128, -448, -32),
                    "Private item",
                    "Button",
                    true,
                )
                .unwrap(),
                marker(crop, rect(0, 0, 512, 64), "Private folder", "Menu", false).unwrap(),
            ])
        };
        let report = checked_map(
            || Ok(()),
            measure,
            || observation::fixture::snapshot(crop, || Ok(())),
        )
        .unwrap();
        let value = serde_json::to_value(&report).unwrap();
        assert!(!report.summary.contains("Private"));
        assert!(value.get("text").is_none() && value.get("path").is_none());
        assert_eq!(value["markers"][0]["name"], "Private item");
        let image = STANDARD
            .decode(value["snapshot"].as_str().unwrap())
            .unwrap();
        let mut reader = png::Decoder::new(&image[..]).read_info().unwrap();
        let mut rgba = vec![0; reader.output_buffer_size()];
        let frame = reader.next_frame(&mut rgba).unwrap();
        assert_eq!((frame.width, frame.height), (1280, 128));
        assert_eq!(frame.color_type, png::ColorType::Rgba);
        let boxes: Vec<_> = report
            .markers
            .iter()
            .map(|m| {
                let x = |v: f64| (v * frame.width as f64 / 100.).round() as usize;
                let y = |v: f64| (v * frame.height as f64 / 100.).round() as usize;
                (x(m.x)..x(m.x + m.w), y(m.y)..y(m.y + m.h))
            })
            .collect();
        for (i, pixel) in rgba.as_chunks::<4>().0.iter().enumerate() {
            let hit =
                |k: usize| boxes[k].0.contains(&(i % 1280)) && boxes[k].1.contains(&(i / 1280));
            let color = if hit(0) {
                [224, 52, 18, 255]
            } else if hit(1) {
                [33, 123, 216, 255]
            } else {
                [16, 32, 48, 255]
            };
            assert_eq!(*pixel, color, "mismatch at pixel {i}");
        }
    }

    #[test]
    fn interrupted_or_changed_map_never_returns_a_private_preview() {
        use std::cell::Cell;
        let crop = RECT {
            left: -768,
            top: -96,
            right: 1792,
            bottom: 160,
        };
        let enabled = Cell::new(true);
        let measure = || {
            Ok(vec![marker(
                crop,
                crop,
                "Private item",
                "Button",
                enabled.get(),
            )
            .unwrap()])
        };
        assert!(checked_map(
            || Ok(()),
            || Ok(vec![]),
            || panic!("no capture without controls")
        )
        .is_err());
        let changed = checked_map(
            || Ok(()),
            measure,
            || {
                let image = observation::fixture::snapshot(crop, || Ok(()))?;
                enabled.set(false);
                Ok(image)
            },
        );
        assert_eq!(changed.err().as_deref(), Some(CHANGED));
        for stop_at in 1..=3 {
            let checks = Cell::new(0);
            let stopped = checked_map(
                || Ok(()),
                measure,
                || {
                    observation::fixture::snapshot(crop, || {
                        checks.set(checks.get() + 1);
                        if checks.get() == stop_at {
                            Err("Stopped".into())
                        } else {
                            Ok(())
                        }
                    })
                },
            );
            assert_eq!(stopped.err().as_deref(), Some("Stopped"));
        }
    }

    #[test]
    fn control_map_clips_cross_monitor_bounds_and_serializes_percentages() {
        let rect = |left, top, right, bottom| RECT {
            left,
            top,
            right,
            bottom,
        };
        let crop =
            observation::clip(rect(-480, -220, 80, 100), rect(-320, -100, 1920, 1080)).unwrap();
        assert_eq!(crop, rect(-320, -100, 80, 100));
        let make = |bounds| marker(crop, bounds, "Zoom", "Button", false);
        let entry = make(rect(-500, -50, -220, 180)).unwrap();
        assert_eq!(
            serde_json::to_value(entry).unwrap(),
            serde_json::json!({"x":0.0,"y":25.0,"w":25.0,"h":75.0,"name":"Zoom","role":"Button","enabled":false})
        );
        assert!(make(rect(-360, -110, -320, -50)).is_none());
        assert!(make(rect(0, 0, 0, 50)).is_none());
        assert!(make(rect(80, 20, 110, 50)).is_none());
    }

    #[test]
    fn hidden_button_has_verifiable_selector_but_no_foreground_authority() {
        use super::super::{observation, Operation};
        use editor::tests::{Fixture, UIA};
        let _guard = UIA.lock().unwrap();
        let popup = Fixture::button();
        let _apartment = editor::Apartment::begin().unwrap();
        let automation = editor::automation().unwrap();
        let button = popup.element(&automation);
        let name = unsafe { button.CurrentName() }.unwrap().to_string();
        assert_eq!(name, "Export…");
        assert_eq!(observation::title(popup.hwnd), name);
        assert_eq!(
            role(unsafe { button.CurrentControlType() }.unwrap()),
            Some("Button")
        );
        assert!(!unsafe { button.CurrentIsPassword() }.unwrap().as_bool());
        assert!(include_label("Export", &name, false).unwrap());
        assert!(!include_label("Ex", &name, false).unwrap());
        assert!(include_label("Export", &name, true).is_err());
        // No real desktop window is enumerated, sampled or brought forward.
        // Even valid accessibility metadata cannot turn this into a target.
        assert!(eligible(popup.hwnd).is_err());
        let operation = Operation(std::sync::Arc::default());
        let session = Session {
            selected: Some(popup.hwnd),
            selected_pid: std::process::id(),
            input: 0,
            operation: &operation,
            permission_epoch: 0,
            until: Instant::now() + Duration::from_secs(1),
        };
        assert!(session
            .check()
            .unwrap_err()
            .contains("foreground application changed"));
        assert!(run("click", "Export", "", &session).is_err());
    }

    #[test]
    fn exact_names_allow_menu_ellipses_but_never_partial_labels() {
        assert!(same_name("Export…", "export"));
        assert!(same_name("Open...", "OPEN…"));
        assert!(same_name("சேமி", "சேமி"));
        assert!(!same_name("Open file", "Open"));
        assert!(!same_name("Export", "Export all"));
        assert!(!same_name("…", "..."));
        assert!(!same_name("A.", "A"));
    }

    #[test]
    fn reject_ambiguous_or_disguised_matches_but_allow_listing_duplicates() {
        assert!(include_label("Open", "Open…", false).unwrap());
        assert!(include_label("Open", "OPEN...", true).is_err());
        assert!(!include_label("Open", "Open recent", true).unwrap());
        assert!(include_label("", "Open", true).unwrap());
        for name in [
            "",
            " ",
            " Open",
            "Open\n",
            "Open\u{202e}txt",
            &"X".repeat(161),
        ] {
            assert!(!include_label("", name, false).unwrap());
        }
    }

    #[test]
    fn system_apps_and_shells_are_not_targets() {
        for image in [
            r"C:\WINDOWS\System32\control.exe",
            r"C:\Windows\explorer.exe",
            r"D:\Apps\WindowsTerminal.exe",
            r"D:\Program Files\PowerShell\7\pwsh.exe",
        ] {
            assert!(blocked_image(image, r"C:\Windows"), "{image}");
        }
        assert!(!blocked_image(
            r"C:\Windows\System32\notepad.exe",
            r"C:\Windows"
        ));
        assert!(!blocked_image(
            r"C:\WindowsApps\Paint\PaintApp.exe",
            r"C:\Windows"
        ));
    }

    #[test]
    fn verify_scroll_percent_and_direction() {
        assert!(moved(0.0, 5.0, true));
        assert!(moved(25.0, 20.0, false));
        assert!(!moved(20.0, 25.0, false));
        assert!(!moved(100.0, 100.0, true));
        assert!(!moved(-1.0, 1.0, true));
        assert!(!moved(5.0, f64::NAN, false));
    }

    #[test]
    fn static_text_and_images_are_not_control_targets() {
        assert_eq!(role(UIA_TextControlTypeId), None);
        assert_eq!(role(UIA_ImageControlTypeId), None);
        assert_eq!(role(UIA_ButtonControlTypeId), Some("Button"));
        assert_eq!(role(UIA_EditControlTypeId), Some("Field"));
    }
}
