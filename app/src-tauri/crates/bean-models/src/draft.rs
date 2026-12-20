//! GIFTZ project export accepts one deliberately small subset of Rust.
//! Nothing here invokes an external parser, formatter, compiler, or generated code.

use crate::Result;
use syn::{BinOp, Block, Expr, FnArg, ItemFn, Lit, Pat, ReturnType, Stmt, Type, UnOp, Visibility};

mod sandbox;
pub use sandbox::{sandbox_check, sandbox_signature, SandboxCheck, SandboxSignature};

const LIMIT: usize = 2048;
const FORMAT: &str = "Provide a single function as plain Rust or one Rust code fence.";
const SUBSET: &str = "Only a single scalar Rust function with arithmetic, comparisons and conditionals is supported.";

fn extract(response: &str) -> Result<&str> {
    if response.len() > LIMIT || !response.is_ascii() {
        return Err("Rust draft must contain at most 2048 ASCII bytes.".into());
    }
    let trimmed = response.trim();
    let source = if let Some(fenced) = trimmed.strip_prefix("```") {
        let (language, body) = fenced.split_once('\n').ok_or(FORMAT)?;
        if !language.trim().is_empty() && !language.trim().eq_ignore_ascii_case("rust") {
            return Err(FORMAT.into());
        }
        body.strip_suffix("\n```").ok_or(FORMAT)?.trim()
    } else {
        trimmed
    };
    // Limit the parser's recursion before accepting arbitrary model output.
    // The accepted subset has no strings, comments, attributes or raw identifiers.
    let mut punctuation = 0;
    let mut nesting: usize = 0;
    if source.contains("//") || source.contains("/*") {
        return Err(SUBSET.into());
    }
    for b in source.bytes() {
        if b.is_ascii_alphanumeric() || b" _\t\r\n".contains(&b) {
            continue;
        }
        punctuation += 1;
        match b {
            b'(' | b'{' => nesting += 1,
            b')' | b'}' => nesting = nesting.checked_sub(1).ok_or(FORMAT)?,
            _ if b".,:;+-*/%!=<>&|^".contains(&b) => (),
            _ => return Err(FORMAT.into()),
        }
        if punctuation > 96 || nesting > 12 {
            return Err("Rust draft exceeds the syntax budget.".into());
        }
    }
    Ok(source)
}

fn integer(name: &str) -> bool {
    matches!(
        name,
        "i8" | "i16"
            | "i32"
            | "i64"
            | "i128"
            | "isize"
            | "u8"
            | "u16"
            | "u32"
            | "u64"
            | "u128"
            | "usize"
    )
}

fn scalar(ty: &Type) -> bool {
    let Type::Path(path) = ty else { return false };
    path.qself.is_none()
        && path.path.get_ident().is_some_and(|id| {
            let name = id.to_string();
            integer(&name) || matches!(name.as_str(), "bool" | "f32" | "f64")
        })
}

fn block_ok(body: &Block, args: &[String]) -> bool {
    match body.stmts.as_slice() {
        [Stmt::Expr(Expr::Return(ret), _)] => ret.expr.as_ref().is_some_and(|v| expr_ok(v, args)),
        [Stmt::Expr(value, None)] => expr_ok(value, args),
        _ => false,
    }
}

fn expr_ok(expr: &Expr, args: &[String]) -> bool {
    match expr {
        Expr::Path(path) => {
            path.qself.is_none()
                && path
                    .path
                    .get_ident()
                    .is_some_and(|id| args.iter().any(|arg| id == arg))
        }
        Expr::Lit(value) => match &value.lit {
            Lit::Bool(_) => true,
            Lit::Int(lit) => lit.suffix().is_empty() || integer(lit.suffix()),
            Lit::Float(lit) => matches!(lit.suffix(), "" | "f32" | "f64"),
            _ => false,
        },
        Expr::Paren(p) => expr_ok(&p.expr, args),
        Expr::Unary(u) => matches!(u.op, UnOp::Not(_) | UnOp::Neg(_)) && expr_ok(&u.expr, args),
        Expr::Binary(b) => {
            matches!(
                b.op,
                BinOp::Add(_)
                    | BinOp::Sub(_)
                    | BinOp::Mul(_)
                    | BinOp::Div(_)
                    | BinOp::Rem(_)
                    | BinOp::And(_)
                    | BinOp::Or(_)
                    | BinOp::BitXor(_)
                    | BinOp::BitAnd(_)
                    | BinOp::BitOr(_)
                    | BinOp::Shl(_)
                    | BinOp::Shr(_)
                    | BinOp::Eq(_)
                    | BinOp::Lt(_)
                    | BinOp::Le(_)
                    | BinOp::Ne(_)
                    | BinOp::Ge(_)
                    | BinOp::Gt(_)
            ) && expr_ok(&b.left, args)
                && expr_ok(&b.right, args)
        }
        Expr::If(branch) => {
            expr_ok(&branch.cond, args)
                && block_ok(&branch.then_branch, args)
                && branch
                    .else_branch
                    .as_ref()
                    .is_some_and(|(_, other)| match other.as_ref() {
                        Expr::Block(block) => block.label.is_none() && block_ok(&block.block, args),
                        Expr::If(_) => expr_ok(other, args),
                        _ => false,
                    })
        }
        _ => false,
    }
}

/// Extract and statically check one Rust draft. This is a source review gate.
/// A successful check makes no claim about type correctness or runtime behaviour.
pub fn validate_rust_draft(response: &str) -> Result<String> {
    Ok(parse_validated(response)?.0.into())
}

fn parse_validated(response: &str) -> Result<(&str, ItemFn)> {
    let source = extract(response)?;
    let function: ItemFn = syn::parse_str(source).map_err(|_| FORMAT)?;
    let sig = &function.sig;
    if !function.attrs.is_empty()
        || !matches!(function.vis, Visibility::Inherited | Visibility::Public(_))
        || sig.asyncness.is_some()
        || sig.unsafety.is_some()
        || sig.abi.is_some()
        || sig.variadic.is_some()
        || sig.generics.lt_token.is_some()
        || sig.generics.where_clause.is_some()
        || sig.inputs.len() > 8
        || !matches!(&sig.output, ReturnType::Type(_,ty) if scalar(ty))
    {
        return Err(SUBSET.into());
    }
    let mut names = Vec::with_capacity(sig.inputs.len());
    for input in &sig.inputs {
        let FnArg::Typed(arg) = input else {
            return Err(SUBSET.into());
        };
        let Pat::Ident(name) = arg.pat.as_ref() else {
            return Err(SUBSET.into());
        };
        let label = name.ident.to_string();
        if name.by_ref.is_some()
            || name.subpat.is_some()
            || name.mutability.is_some()
            || !scalar(&arg.ty)
            || names.contains(&label)
        {
            return Err(SUBSET.into());
        }
        names.push(label);
    }
    if !block_ok(&function.block, &names) {
        return Err(SUBSET.into());
    }
    Ok((source, function))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_one_supported_function() {
        let sample = "pub fn square(x: i32) -> i32 { x * x }";
        for input in [
            sample.to_owned(),
            format!("```Rust\r\n{sample}\r\n```"),
            format!("```\n{sample}\n```"),
        ] {
            assert_eq!(validate_rust_draft(&input).unwrap(), sample);
        }
        for input in [
            "fn min(a:i32,b:i32)->i32{if a<b {a} else {b}}",
            "fn even(n:usize)->bool { return (n % 2usize) == 0; }",
            "const fn half(x:f32)->f32 { -x / 2.0 }",
        ] {
            validate_rust_draft(input).unwrap();
        }
    }

    #[test]
    fn rejects_side_effects_hidden_content_and_ambiguous_exports() {
        for sample in [
            "unsafe fn f()->i32 { 0 }",
            "extern fn f()->i32 { 0 }",
            "fn f()->i32 { unsafe { 0 } }",
            "fn f()->i32 { include!(source) }",
            "fn f()->i32 { std::process::exit(0) }",
            "fn f()->i32 { f() }",
            "fn f(x:i32)->i32 { x.abs() }",
            "fn f(x:Foo)->i32 { x + 1 }",
            "fn f()->i32 { X }",
            "fn f(x:i32,x:i32)->i32 { x }",
            "fn f()->i32 { 1foo }",
            "fn f()->i32 { 0 } fn g()->i32 { 1 }",
            "#[test] fn f()->i32 { 0 }",
            "fn f()->i32 { loop {} }",
            "fn f()->i32 { /* hidden */ 0 }",
            "```rust\nfn f()->i32 { 0 }\n```\nextra",
            "```cpp\nfn f()->i32 { 0 }\n```",
            "fn f(x:i32)->i32 { x += 1 }",
            "fn f()->i32 { std::i32::MIN }",
            "fn f()->i32 { if true { 1 } else { g() } }",
            "fn f()->i32 { \u{202e}0 }",
        ] {
            assert!(validate_rust_draft(sample).is_err(), "{sample}");
        }
    }

    #[test]
    fn bounds_parser_work_before_recursing() {
        for input in [
            "x".repeat(LIMIT + 1),
            format!("fn f()->bool {{ {}true }}", "!".repeat(512)),
            format!("fn f()->i32 {{ {}0{} }}", "(".repeat(64), ")".repeat(64)),
        ] {
            assert!(validate_rust_draft(&input).is_err());
        }
    }
}
