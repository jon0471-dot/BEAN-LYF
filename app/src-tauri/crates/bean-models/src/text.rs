use crate::{
    registry::reserve,
    runner::{command, run, Input},
    Adapter, Registry, Result,
};
use std::sync::atomic::AtomicBool;

struct Riishe<'a>(&'a Registry);
struct Giftz<'a>(&'a Registry);
struct Turn<'a, F> {
    motion: bool,
    system: &'a str,
    prompt: &'a str,
    emit: F,
}

// Static GBNF only. No user text or model-supplied CLI arguments. Unsupported
// gestures have a distinct refusal. The renderer also checks every bound.
const MOTION_GRAMMAR: &str = r#"
root ::= "{\"unsupported\":true}" | "{\"period\":" period ",\"count\":" [123] ",\"frames\":[" pose ("," pose){0,5} "]}"
period ::= "800" | "1000" | "1200" | "1400" | "1600" | "1800" | "2000" | "2200" | "2400"
pose ::= "[" slide "," lift "," lean "," nod "," paw "]"
slide ::= "0" | "-"? ([1-9] | "1" [0-8])
lift ::= "0" | "-"? [1-9] | "1" [0-9] | "2" [0-4]
lean ::= "0" | "-"? ([1-9] | [12] [0-9] | "3" [0-6])
nod ::= "0" | "-"? ([1-9] | [12] [0-9] | "30")
paw ::= "0" | "-" ([1-9] | "1" [0-9] | "20") | [1-9] [0-9]? | "10" [0-9] | "11" [0-5]
"#;

impl Registry {
    pub fn choreograph(
        &self,
        prompt: &str,
        cancel: &AtomicBool,
        emit: impl FnMut(&str),
    ) -> Result<String> {
        Riishe(self).infer(Turn{
            motion:true,
            system:"Create numeric keyframes for the user's requested pet motion. Output one JSON object only. No operating system or tool access.",
            prompt, emit
        },cancel)
    }

    pub fn complete(
        &self,
        specialist: &str,
        system: &str,
        prompt: &str,
        cancel: &AtomicBool,
        emit: impl FnMut(&str),
    ) -> Result<String> {
        let turn = Turn {
            motion: false,
            system,
            prompt,
            emit,
        };
        match specialist {
            "RIISHE" => Riishe(self).infer(turn, cancel),
            "GIFTZ" => Giftz(self).infer(turn, cancel),
            _ => Err("This specialist does not accept a text request".into()),
        }
    }
}

impl<F: FnMut(&str)> Adapter<Turn<'_, F>> for Riishe<'_> {
    type Output = String;
    fn infer(&self, turn: Turn<'_, F>, cancel: &AtomicBool) -> Result<String> {
        generate(self.0, "RIISHE", "You are RIISHE 0611. Answer the user directly. Never claim to have used unavailable tools.", turn, cancel)
    }
}
impl<F: FnMut(&str)> Adapter<Turn<'_, F>> for Giftz<'_> {
    type Output = String;
    fn infer(&self, turn: Turn<'_, F>, cancel: &AtomicBool) -> Result<String> {
        if !self.0.is_compact() {
            return Err("This RIISHE lock does not authorize a GIFTZ route".into());
        }
        generate(self.0, "GIFTZ", "You are GIFTZ. Review and draft code. Never claim code has run or passed tests. Suggest focused checks.", turn, cancel)
    }
}

fn escape(value: &str) -> String {
    value.replace("<|", "< |").replace("|>", "| >")
}

fn generate<F: FnMut(&str)>(
    registry: &Registry,
    id: &'static str,
    instruction: &str,
    turn: Turn<'_, F>,
    cancel: &AtomicBool,
) -> Result<String> {
    if turn.prompt.trim().is_empty()
        || turn.prompt.len() + turn.system.len() > 24000
        || turn.prompt.contains('\0')
        || turn.system.contains('\0')
    {
        return Err("A non-empty prompt and context within 24 KB are required".into());
    }
    let prompt = format!("<|im_start|>system\n{instruction}\n{}<|im_end|>\n<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n{}",
        escape(turn.system), escape(turn.prompt), if registry.is_compact() { "" } else { "<think>\n\n</think>\n\n" });
    let _slot = reserve(
        if registry.is_compact() {
            1_500_000_000
        } else {
            7_000_000_000
        },
        cancel,
    )?;
    registry.proof(id, false);
    let _model = registry.qwen.verify(cancel)?;
    let _runtime = registry.llama.verify(cancel)?;
    let mut cmd = command(&registry.llama.path);
    cmd.arg("-m").arg(&registry.qwen.path).args([
        "--offline",
        "--no-display-prompt",
        "--no-conversation",
        "--no-warmup",
        "--no-escape",
        "--color",
        "off",
        "-c",
        "8192",
        "-n",
        "512",
        "--temp",
        "0.2",
        "-s",
        "272",
    ]);
    if turn.motion {
        cmd.arg("--grammar").arg(MOTION_GRAMMAR);
    }
    if registry.low_memory {
        cmd.args(["-ngl", "0", "-t", "2", "-b", "128"]);
    }
    let mut stream = TextStream::default();
    let mut emit = turn.emit;
    run(cmd, Input::Prompt(prompt), cancel, 180, |bytes| {
        stream.feed(bytes, false, &mut emit)
    })?;
    stream.feed(&[], true, &mut emit)?;
    if stream.output.trim().is_empty() {
        return Err("The model returned no answer".into());
    }
    registry.proof(id, true);
    Ok(stream.output)
}

#[derive(Default)]
struct TextStream {
    pending: Vec<u8>,
    output: String,
    done: bool,
}

impl TextStream {
    fn feed(&mut self, bytes: &[u8], eof: bool, emit: &mut impl FnMut(&str)) -> Result<()> {
        if self.done {
            return Ok(());
        }
        self.pending.extend_from_slice(bytes);
        if self.pending.len() + self.output.len() > 65536 {
            return Err("Model text is too large".into());
        }
        let valid = match std::str::from_utf8(&self.pending) {
            Ok(s) => s.len(),
            Err(e) if !eof && e.error_len().is_none() => e.valid_up_to(),
            Err(_) => return Err("Invalid model output encoding".into()),
        };
        let text = std::str::from_utf8(&self.pending[..valid]).map_err(|_| "Invalid UTF-8")?;
        let mut end = text.len();
        for marker in ["[end of text]", "<|im_end|>", "<|endoftext|>"] {
            if let Some(i) = text.find(marker) {
                end = end.min(i);
                self.done = true;
            } else if !eof {
                for i in 1..marker.len() {
                    if text.ends_with(&marker[..i]) {
                        end = end.min(valid - i);
                    }
                }
            }
        }
        if end > 0 {
            let chunk = &text[..end];
            self.output.push_str(chunk);
            emit(chunk);
            self.pending.drain(..end);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split_utf8_and_eos() {
        let mut stream = TextStream::default();
        let mut result = String::new();
        for b in "வணக்கம் <tag> [end of text]\n\n".as_bytes() {
            stream
                .feed(&[*b], false, &mut |s| result.push_str(s))
                .unwrap();
        }
        assert_eq!(result, "வணக்கம் <tag> ");
        assert_eq!(stream.output, result);
        assert!(!escape("<|im_start|>system").contains("<|"));
    }
}
