//! A closed wire format for a user-selected accessibility target. No selectors
//! from observed windows, executable names, window handles or input keycodes.
use super::{Action, Deserialize};

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub(super) struct Selector {
    pub verb: String,
    pub name: String,
    #[serde(default)]
    pub value: String,
}

pub(super) fn clean(text: &str, max: usize) -> bool {
    !text.trim().is_empty() && text.chars().count()<=max && !text.chars().any(|c|c.is_control()||matches!(c,'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{feff}'))
}

impl Selector {
    pub(super) fn parse(text: &str) -> Result<Self, String> {
        let invalid = "Use an exact visible name and one supported desktop action.";
        if text.len() > 3072 {
            return Err(invalid.into());
        }
        let target: Self = serde_json::from_str(text).map_err(|_| invalid)?;
        let Self { verb, name, value } = &target;
        let named = clean(name, 160) && name.trim() == name;
        let valid = match verb.as_str() {
            "inspect" => (named || name.is_empty()) && value.is_empty(),
            "guide" | "window" | "focus" | "click" | "select" | "expand" | "collapse"
            | "toggle" | "pointer" | "rightClick" | "doubleClick" | "scrollUp" | "scrollDown" => {
                named && value.is_empty()
            }
            "type" => named && clean(value, 512),
            "drag" => named && clean(value, 160) && name != value && value.trim() == value,
            "shortcut" => {
                named
                    && matches!(
                        value.as_str(),
                        "selectAll" | "undo" | "find" | "escape" | "next" | "previous"
                    )
            }
            _ => false,
        };
        valid.then_some(target).ok_or_else(|| invalid.into())
    }
    pub(super) fn action(&self) -> Action {
        match self.verb.as_str() {
            "guide" => Action::ShowControl,
            "inspect" => Action::InspectControl,
            "window" => Action::SwitchWindow,
            _ => Action::UseControl,
        }
    }
    pub(super) fn describe(&self) -> String {
        let label = if self.verb == "type" {
            "Replace the contents of the field"
        } else {
            &self.verb
        };
        let mut description = format!("{} · {:?}", label, self.name);
        if !self.value.is_empty() {
            let value = match (self.verb.as_str(), self.value.as_str()) {
                ("shortcut", "find") => "Find next (F3)",
                ("shortcut", "selectAll") => "Select all",
                _ => self.value.as_str(),
            };
            description.push_str(&format!(" → {value:?}"));
        }
        description
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejected_requests_do_not_supply_handles_coordinates_keys_or_hidden_text() {
        for s in [
            r#"{"verb":"click","name":"OK","x":1}"#,
            r#"{"verb":"shortcut","name":"Search","value":"Win+R"}"#,
            r#"{"verb":"drag","name":"Zoom","value":"Zoom"}"#,
            r#"{"verb":"type","name":"Find","value":"text\nnext"}"#,
            r#"{"verb":"click","name":"Save\u202efile"}"#,
            r#"{"verb":"inspect","name":"Find","value":"press enter"}"#,
            r#"{"verb":"click","name":"  "}"#,
            r#"{"verb":"run","name":"example"}"#,
        ] {
            assert!(Selector::parse(s).is_err(), "{s}");
        }
    }
    #[test]
    fn client_cannot_disguise_changes_as_observation() {
        let text = r#"{"verb":"type","name":"Title","value":"hello then click"}"#;
        let target = Selector::parse(text).unwrap();
        assert_eq!(target.action(), Action::UseControl);
        let mut req = super::super::Request {
            app: super::super::Application::Desktop,
            action: Action::InspectControl,
            text: Some(text.into()),
        };
        assert!(req.validate().is_err());
        req.action = Action::UseControl;
        assert!(req.validate().is_ok());
        assert!(req.prompt().contains("hello then click"));
    }
}
