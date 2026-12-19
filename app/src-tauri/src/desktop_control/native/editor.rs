use super::{
    target::{class, owner, Target},
    Session,
};
use windows::{
    core::{Result as WinResult, BOOL},
    Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        System::Com::*,
        UI::{
            Accessibility::*, Controls::*, Input::KeyboardAndMouse::IsWindowEnabled,
            WindowsAndMessaging::*,
        },
    },
};

const MAX_DOCUMENT: usize = 32_768;
const MAX_VISIBLE: usize = 2048;
const UNAVAILABLE: &str = "Notepad accessibility data unavailable. No fallback to global input.";

struct Apartment;
impl Apartment {
    fn begin() -> WinResult<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        }
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}

fn automation() -> WinResult<IUIAutomation2> {
    unsafe {
        let automation: IUIAutomation2 =
            CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        automation.SetConnectionTimeout(750)?;
        automation.SetTransactionTimeout(750)?;
        Ok(automation)
    }
}

// A null UIA traversal result is distinct from a provider failure or timeout.
fn child_or_end(
    result: WinResult<IUIAutomationElement>,
) -> Result<Option<IUIAutomationElement>, String> {
    match result {
        Ok(element) => Ok(Some(element)),
        Err(error) if error.code() == windows::core::Error::empty().code() => Ok(None),
        Err(_) => Err(UNAVAILABLE.into()),
    }
}

/// Walk only the authorized window. Refuse ambiguous documents, child dialogs,
/// and trees too large to validate within the operation's time/size budgets.
fn inspect_tree(
    automation: &IUIAutomation2,
    target: &Target,
    session: &Session<'_>,
) -> Result<Option<IUIAutomationElement>, String> {
    let mut file_menu = None;
    let walker = unsafe { automation.ControlViewWalker() }.map_err(|_| UNAVAILABLE)?;
    let root = unsafe { automation.ElementFromHandle(target.hwnd) }.map_err(|_| UNAVAILABLE)?;
    let mut parents = vec![root];
    let (mut count, mut tabs) = (0, 0);
    while let Some(parent) = parents.pop() {
        target.check(session)?;
        let mut item = child_or_end(unsafe { walker.GetFirstChildElement(&parent) })?;
        while let Some(child) = item {
            session.check()?;
            count += 1;
            if count > 128 {
                return Err("Too many Notepad controls to validate safely.".into());
            }
            let kind = unsafe { child.CurrentControlType() }.map_err(|_| UNAVAILABLE)?;
            if kind == UIA_WindowControlTypeId {
                return Err("A dialog requires manual attention.".into());
            }
            if kind == UIA_TabItemControlTypeId {
                tabs += 1;
                if tabs > 1 {
                    return Err("Multiple tabs detected. Use a single Notepad document.".into());
                }
            }
            if kind == UIA_MenuItemControlTypeId
                && unsafe { child.CurrentProcessId() }.map_err(|_| UNAVAILABLE)? as u32
                    == target.pid
                && unsafe { child.CurrentName() }.map_err(|_| UNAVAILABLE)? == "File"
            {
                if file_menu.is_some() {
                    return Err("Multiple File menus detected.".into());
                }
                file_menu = Some(child.clone());
            }
            item = child_or_end(unsafe { walker.GetNextSiblingElement(&child) })?;
            if kind != UIA_DocumentControlTypeId && kind != UIA_EditControlTypeId {
                parents.push(child);
            }
        }
    }
    Ok(file_menu)
}

pub(super) struct Editor {
    file_menu: Option<IUIAutomationElement>,
    hwnd: HWND,
    root: HWND,
    pid: u32,
    element: IUIAutomationElement,
    // Declare last so COM pointers above are released before CoUninitialize.
    _apartment: Apartment,
}

type Guard<'a> = dyn Fn() -> Result<(), String> + 'a;

fn supported(hwnd: HWND) -> bool {
    let style = unsafe { GetWindowLongW(hwnd, GWL_STYLE) };
    matches!(
        class(hwnd).as_str(),
        "Edit" | "RichEditD2DPT" | "RICHEDIT50W"
    ) && style & (ES_PASSWORD | ES_MULTILINE | ES_READONLY) == ES_MULTILINE
        && unsafe { IsWindowEnabled(hwnd) }.as_bool()
}

impl Editor {
    pub(super) fn locate(target: &Target, session: &Session<'_>) -> Result<Self, String> {
        let apartment = Apartment::begin().map_err(|_| UNAVAILABLE)?;
        let automation = automation().map_err(|_| UNAVAILABLE)?;
        let file_menu = inspect_tree(&automation, target, session)?;
        unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
            // Synchronous EnumChildWindows callback over a stack-owned collection.
            let editors = unsafe { &mut *(data.0 as *mut Vec<HWND>) };
            if supported(hwnd) && unsafe { IsWindowVisible(hwnd) }.as_bool() {
                editors.push(hwnd);
            }
            BOOL::from(editors.len() < 2)
        }
        let mut editors: Vec<HWND> = Vec::with_capacity(2);
        let _ = unsafe {
            EnumChildWindows(
                Some(target.hwnd),
                Some(collect),
                LPARAM((&mut editors as *mut Vec<HWND>) as isize),
            )
        };
        let [hwnd] = editors.as_slice() else {
            return Err("Can't identify a single editable Notepad document.".into());
        };
        target.check(session)?;
        let element = unsafe { automation.ElementFromHandle(*hwnd) }.map_err(|_| UNAVAILABLE)?;
        if unsafe { element.CurrentIsOffscreen() }
            .map_err(|_| UNAVAILABLE)?
            .as_bool()
        {
            return Err("The Notepad document is off screen.".into());
        }
        let editor = Self {
            file_menu,
            hwnd: *hwnd,
            root: target.hwnd,
            pid: target.pid,
            element,
            _apartment: apartment,
        };
        editor.check(&|| target.check(session))?;
        Ok(editor)
    }

    fn check(&self, guard: &Guard<'_>) -> Result<(), String> {
        guard()?;
        if owner(self.hwnd) != self.pid
            || unsafe { GetAncestor(self.hwnd, GA_ROOT) } != self.root
            || !supported(self.hwnd)
            || unsafe { self.element.CurrentIsPassword() }
                .map_err(|_| UNAVAILABLE)?
                .as_bool()
            || unsafe { self.element.CurrentProcessId() }.map_err(|_| UNAVAILABLE)? as u32
                != self.pid
        {
            return Err("Notepad editor changed or is protected.".into());
        }
        guard()
    }

    /// System messages only. Windows marshals the bounded UTF-16 buffers for us;
    /// no global keyboard events can spill into another process after focus changes.
    fn message(&self, id: u32, w: usize, l: isize) -> Result<usize, String> {
        let mut result = 0;
        if unsafe {
            SendMessageTimeoutW(
                self.hwnd,
                id,
                WPARAM(w),
                LPARAM(l),
                SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT,
                500,
                Some(&mut result),
            )
        }
        .0 == 0
        {
            return Err("Notepad didn't respond. Check the document before retrying.".into());
        }
        Ok(result)
    }

    pub(super) fn file_menu(&self, session: &Session<'_>, guard: &Guard<'_>) -> Result<(), String> {
        let menu = self
            .file_menu
            .as_ref()
            .ok_or("No supported File menu was detected.")?;
        let pattern: IUIAutomationExpandCollapsePattern =
            unsafe { menu.GetCurrentPatternAs(UIA_ExpandCollapsePatternId) }
                .map_err(|_| UNAVAILABLE)?;
        if unsafe { pattern.CurrentExpandCollapseState() }.map_err(|_| UNAVAILABLE)?
            != ExpandCollapseState_Collapsed
        {
            return Err("File menu isn't ready to expand.".into());
        }
        self.check(guard)?;
        unsafe { pattern.Expand() }.map_err(|_| "Notepad declined opening File.")?;
        loop {
            guard()?;
            if unsafe { pattern.CurrentExpandCollapseState() }.map_err(|_| UNAVAILABLE)?
                == ExpandCollapseState_Expanded
            {
                return Ok(());
            }
            session.wait()?;
        }
    }

    pub(super) fn visible_text(&self, guard: &Guard<'_>) -> Result<String, String> {
        self.check(guard)?;
        let pattern: IUIAutomationTextPattern =
            unsafe { self.element.GetCurrentPatternAs(UIA_TextPatternId) }
                .map_err(|_| UNAVAILABLE)?;
        let ranges = unsafe { pattern.GetVisibleRanges() }.map_err(|_| UNAVAILABLE)?;
        let count = unsafe { ranges.Length() }.map_err(|_| UNAVAILABLE)?;
        let mut text = String::new();
        for index in 0..count.min(32) {
            self.check(guard)?;
            let remaining = MAX_VISIBLE.saturating_sub(text.chars().count());
            if remaining == 0 {
                break;
            }
            let range = unsafe { ranges.GetElement(index) }.map_err(|_| UNAVAILABLE)?;
            let part = unsafe { range.GetText(remaining as i32) }.map_err(|_| UNAVAILABLE)?;
            text.extend(part.to_string().chars().take(remaining));
        }
        Ok(text)
    }

    pub(super) fn document(&self, guard: &Guard<'_>) -> Result<String, String> {
        self.check(guard)?;
        let size = self.message(WM_GETTEXTLENGTH, 0, 0)?;
        if size > MAX_DOCUMENT {
            return Err("Use a smaller Notepad document (up to 32,768 UTF-16 units).".into());
        }
        let mut buffer = vec![0u16; size + 1];
        guard()?;
        let read = self.message(WM_GETTEXT, buffer.len(), buffer.as_mut_ptr() as isize)?;
        guard()?;
        if read != size || self.message(WM_GETTEXTLENGTH, 0, 0)? != size {
            return Err("The document changed while reading it.".into());
        }
        String::from_utf16(&buffer[..read]).map_err(|_| "Can't decode the Notepad document.".into())
    }

    pub(super) fn append(&self, text: &str, guard: &Guard<'_>) -> Result<(), String> {
        let original = self.document(guard)?;
        let normalized = text
            .replace("\r\n", "\n")
            .replace('\r', "\n")
            .replace('\n', "\r\n");
        let encoded: Vec<_> = normalized.encode_utf16().chain([0]).collect();
        if original.encode_utf16().count() + encoded.len() - 1 > MAX_DOCUMENT {
            return Err("The appended document would exceed the text limit.".into());
        }
        self.check(guard)?;
        // Move to the current end. Never replace the user's selection or whole file.
        self.message(EM_SETSEL, i32::MAX as usize, i32::MAX as isize)?;
        let selection = self.message(EM_GETSEL, 0, 0)?;
        let at = selection & 0xffff;
        if at != (selection >> 16) || at < original.replace("\r\n", "\n").encode_utf16().count() {
            return Err("The text selection changed. Stopped before appending.".into());
        }
        self.check(guard)?;
        self.message(EM_REPLACESEL, 1, encoded.as_ptr() as isize)?;
        let actual = self.document(guard)?;
        if actual.replace("\r\n", "\n") != format!("{original}{normalized}").replace("\r\n", "\n") {
            return Err(
                "Could not verify the appended text. Inspect Notepad before retrying.".into(),
            );
        }
        Ok(())
    }

    pub(super) fn scroll(&self, down: bool, guard: &Guard<'_>) -> Result<(), String> {
        self.check(guard)?;
        let first = self.message(EM_GETFIRSTVISIBLELINE, 0, 0)?;
        guard()?;
        self.message(EM_LINESCROLL, 0, if down { 5 } else { -5 })?;
        self.check(guard)?;
        let after = self.message(EM_GETFIRSTVISIBLELINE, 0, 0)?;
        if (down && after <= first) || (!down && after >= first) {
            return Err("No scroll movement detected. The document may be at its limit.".into());
        }
        Ok(())
    }

    pub(super) fn ensure_clean(&self, guard: &Guard<'_>) -> Result<(), String> {
        self.check(guard)?;
        let mut title = [0u16; 512];
        let count = unsafe { GetWindowTextW(self.root, &mut title) } as usize;
        if count == 0
            || count >= title.len() - 1
            || title[..count].contains(&(b'*' as u16))
            || self.message(EM_GETMODIFY, 0, 0)? != 0
        {
            return Err("Save any pending changes yourself before closing Notepad.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
