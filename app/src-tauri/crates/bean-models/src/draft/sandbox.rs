//! Interpret a single test case over an already bounded AST. No code generation,
//! external calls, mutable bindings or iteration in the input language.
use super::{parse_validated, Result, SUBSET};
use serde::Serialize;
use syn::{BinOp, Block, Expr, FnArg, Lit, Pat, ReturnType, Stmt, Type, UnOp};

const TYPES: &str = "Test cases support only type-correct i32 and bool expressions.";
const MATH: &str = "Integer overflow, invalid shift or division by zero.";

#[derive(Debug, Serialize)]
pub struct SandboxSignature {
    pub parameters: Vec<String>,
    pub returns: String,
}

#[derive(Debug, Serialize)]
pub struct SandboxCheck {
    pub actual: String,
    pub passed: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Value {
    Int(i32),
    Bool(bool),
}

use Value::{Bool, Int};

impl Value {
    fn typed(ty: &Type) -> Result<Self> {
        if let Type::Path(p) = ty {
            if p.path.is_ident("i32") {
                return Ok(Int(0));
            }
            if p.path.is_ident("bool") {
                return Ok(Bool(false));
            }
        }
        Err(TYPES.into())
    }

    fn name(self) -> &'static str {
        match self {
            Int(_) => "i32",
            Bool(_) => "bool",
        }
    }

    fn input(self, raw: &str) -> Result<Self> {
        if raw.len() > 32 {
            return Err("A test value exceeds 32 bytes.".into());
        }
        match self {
            Int(_) => raw
                .trim()
                .parse()
                .map(Int)
                .map_err(|_| "Enter a decimal i32.".into()),
            Bool(_) => raw
                .trim()
                .parse()
                .map(Bool)
                .map_err(|_| "Enter true or false.".into()),
        }
    }

    fn binary(self, op: &BinOp, other: Self, active: bool) -> Result<Self> {
        use BinOp::*;
        // Inactive operands still need type checking. Substitute safe operands
        // before checked arithmetic so untaken branches cannot cause errors.
        match (self, other) {
            (Int(a), Int(b)) => {
                let (a, b) = if active { (a, b) } else { (0, 1) };
                let n = match op {
                    Add(_) => a.checked_add(b),
                    Sub(_) => a.checked_sub(b),
                    Mul(_) => a.checked_mul(b),
                    Div(_) => a.checked_div(b),
                    Rem(_) => a.checked_rem(b),
                    Shl(_) => a.checked_shl(b as u32),
                    Shr(_) => a.checked_shr(b as u32),
                    BitXor(_) => Some(a ^ b),
                    BitAnd(_) => Some(a & b),
                    BitOr(_) => Some(a | b),
                    _ => return compare(a, op, b),
                };
                Ok(Int(n.ok_or(MATH)?))
            }
            (Bool(a), Bool(b)) => match op {
                And(_) | BitAnd(_) => Ok(Bool(a & b)),
                Or(_) | BitOr(_) => Ok(Bool(a | b)),
                BitXor(_) => Ok(Bool(a ^ b)),
                _ => compare(a, op, b),
            },
            _ => Err(TYPES.into()),
        }
    }
}

fn compare<T: Ord>(a: T, op: &BinOp, b: T) -> Result<Value> {
    Ok(Bool(match op {
        BinOp::Eq(_) => a == b,
        BinOp::Ne(_) => a != b,
        BinOp::Le(_) => a <= b,
        BinOp::Lt(_) => a < b,
        BinOp::Ge(_) => a >= b,
        BinOp::Gt(_) => a > b,
        _ => return Err(TYPES.into()),
    }))
}

fn literal(lit: &Lit, negative: bool) -> Result<Value> {
    match lit {
        Lit::Bool(b) if !negative => Ok(Bool(b.value)),
        Lit::Int(i) if matches!(i.suffix(), "" | "i32") => {
            // The positive token in -2147483648 exceeds i32::MAX by one.
            let n = i.base10_parse::<i64>().map_err(|_| TYPES)?;
            i32::try_from(if negative { -n } else { n })
                .map(Int)
                .map_err(|_| TYPES.into())
        }
        _ => Err(TYPES.into()),
    }
}

struct Case {
    args: Vec<(String, Value)>,
    returns: Value,
    body: Box<Block>,
}

impl Case {
    fn parse(source: &str) -> Result<Self> {
        let (_, function) = parse_validated(source)?;
        let mut args = Vec::new();
        for input in &function.sig.inputs {
            let FnArg::Typed(arg) = input else {
                return Err(TYPES.into());
            };
            let Pat::Ident(name) = arg.pat.as_ref() else {
                return Err(TYPES.into());
            };
            args.push((name.ident.to_string(), Value::typed(&arg.ty)?));
        }
        let ReturnType::Type(_, ty) = &function.sig.output else {
            return Err(TYPES.into());
        };
        let case = Self {
            args,
            returns: Value::typed(ty)?,
            body: function.block,
        };
        // Validate all branches before using any input data.
        if case.block(&case.body, false, true)?.name() != case.returns.name() {
            return Err(TYPES.into());
        }
        Ok(case)
    }

    fn block(&self, block: &Block, active: bool, tail: bool) -> Result<Value> {
        match block.stmts.as_slice() {
            [Stmt::Expr(Expr::Return(r), _)] if tail => {
                self.expr(r.expr.as_deref().ok_or(SUBSET)?, active, true)
            }
            [Stmt::Expr(expr, None)] => self.expr(expr, active, tail),
            _ => Err(SUBSET.into()),
        }
    }

    fn expr(&self, expr: &Expr, active: bool, tail: bool) -> Result<Value> {
        match expr {
            Expr::Path(p) => self
                .args
                .iter()
                .find(|(name, _)| p.path.is_ident(name.as_str()))
                .map(|(_, value)| *value)
                .ok_or_else(|| SUBSET.into()),
            Expr::Lit(l) => literal(&l.lit, false),
            Expr::Paren(p) => self.expr(&p.expr, active, tail),
            Expr::Unary(u) => {
                if let (UnOp::Neg(_), Expr::Lit(l)) = (&u.op, u.expr.as_ref()) {
                    return literal(&l.lit, true);
                }
                match (&u.op, self.expr(&u.expr, active, false)?) {
                    (UnOp::Not(_), Int(x)) => Ok(Int(!x)),
                    (UnOp::Not(_), Bool(x)) => Ok(Bool(!x)),
                    (UnOp::Neg(_), Int(x)) => Ok(Int(if active {
                        x.checked_neg().ok_or(MATH)?
                    } else {
                        0
                    })),
                    _ => Err(TYPES.into()),
                }
            }
            Expr::Binary(b) => {
                let left = self.expr(&b.left, active, false)?;
                let skip = matches!(
                    (&b.op, left),
                    (BinOp::And(_), Bool(false)) | (BinOp::Or(_), Bool(true))
                );
                let right = self.expr(&b.right, active && !skip, false)?;
                left.binary(&b.op, right, active)
            }
            Expr::If(branch) => {
                let Bool(test) = self.expr(&branch.cond, active, false)? else {
                    return Err(TYPES.into());
                };
                let yes = self.block(&branch.then_branch, active && test, tail)?;
                let (_, other) = branch.else_branch.as_ref().ok_or(SUBSET)?;
                let no = match &**other {
                    Expr::Block(block) => self.block(&block.block, active && !test, tail)?,
                    Expr::If(_) => self.expr(other, active && !test, tail)?,
                    _ => return Err(SUBSET.into()),
                };
                if yes.name() != no.name() {
                    return Err(TYPES.into());
                }
                Ok(if test { yes } else { no })
            }
            _ => Err(SUBSET.into()),
        }
    }
}

pub fn sandbox_signature(source: &str) -> Result<SandboxSignature> {
    let case = Case::parse(source)?;
    Ok(SandboxSignature {
        parameters: case
            .args
            .iter()
            .map(|(name, value)| format!("{name}: {}", value.name()))
            .collect(),
        returns: case.returns.name().into(),
    })
}

pub fn sandbox_check(source: &str, arguments: &[String], expected: &str) -> Result<SandboxCheck> {
    let mut case = Case::parse(source)?;
    if arguments.len() != case.args.len() {
        return Err("Provide one value per parameter in declaration order.".into());
    }
    for ((_, slot), raw) in case.args.iter_mut().zip(arguments) {
        *slot = slot.input(raw)?;
    }
    let expected = case.returns.input(expected)?;
    let value = case.block(&case.body, true, true)?;
    Ok(SandboxCheck {
        actual: match value {
            Int(i) => i.to_string(),
            Bool(b) => b.to_string(),
        },
        passed: value == expected,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signature_and_check_use_typed_ordered_bindings() {
        let source = "pub fn sign(x:i32,positive:bool)->i32 { if positive { return x; } else if x == 0 { 0 } else { -x } }";
        let sig = sandbox_signature(source).unwrap();
        assert_eq!(sig.parameters, ["x: i32", "positive: bool"]);
        assert_eq!(sig.returns, "i32");
        for (x, positive, expected) in [
            ("5", "true", "5"),
            ("0", "false", "0"),
            ("5", "false", "-5"),
        ] {
            let check = sandbox_check(source, &[x.into(), positive.into()], expected).unwrap();
            assert!(check.passed);
            assert_eq!(check.actual, expected);
        }
        let check = sandbox_check(source, &["2".into(), "false".into()], "2").unwrap();
        assert!(!check.passed);
        assert_eq!(check.actual, "-2");
        for values in [
            vec![],
            vec!["1", "1"],
            vec!["true", "1"],
            vec!["1", "false", "0"],
            vec!["2147483648", "false"],
        ] {
            let args = values.into_iter().map(String::from).collect::<Vec<_>>();
            assert!(sandbox_check(source, &args, "1").is_err());
        }
        assert!(sandbox_check(source, &["1".into(), "true".into()], "true").is_err());
        assert!(sandbox_check("fn f()->i32{0}", &[], &"0".repeat(33)).is_err());
    }

    #[test]
    fn logical_operators_short_circuit_and_checked_math_reports_faults() {
        for (expr, expected) in [
            ("x != 0 && 10/x > 2", "false"),
            ("x == 0 || 10/x > 2", "true"),
            ("if x == 0 { true } else { 3 % x == 1 }", "true"),
            ("(x | 4) ^ 1 == 5 && !(x != 0)", "true"),
        ] {
            let source = format!("fn test(x:i32)->bool {{ {expr} }}");
            assert!(
                sandbox_check(&source, &["0".into()], expected)
                    .unwrap()
                    .passed
            );
        }
        for expr in [
            "1/0",
            "2%0",
            "2147483647+1",
            "-2147483648-1",
            "-2147483648/-1",
            "-2147483648%-1",
            "-(-2147483648)",
            "65536*65536",
            "1<<32",
            "1>>-1",
        ] {
            let source = format!("fn test()->i32 {{ {expr} }}");
            assert_eq!(sandbox_check(&source, &[], "1").unwrap_err(), MATH);
        }
        assert!(
            sandbox_check(
                "fn test()->i32 { return -2147483648i32; }",
                &[],
                "-2147483648"
            )
            .unwrap()
            .passed
        );
        assert!(sandbox_check("fn test()->bool { false & (1/0 > 2) }", &[], "false").is_err());
    }

    #[test]
    fn signature_rejects_unsupported_or_ill_typed_dead_branches_before_input() {
        for source in [
            "fn f(x:f32)->i32{0}",
            "fn f()->u32{1}",
            "fn f()->i32{false}",
            "fn f()->i32{if 1 {2} else {3}}",
            "fn f()->i32{if true {1} else {false}}",
            "fn f()->i32{if true {1} else {2u32}}",
            "fn f()->i32{if true {1} else {2.0}}",
            "fn f()->i32{if true {1} else {2147483648}}",
            "fn f()->bool{true || (false+true)}",
            "fn f()->bool{true || (1==false)}",
            "fn f()->i32{if true {1} else {call()}}",
            "fn f()->i32{if true {1} else {loop {}}}",
            "fn f()->i32{1+(if false {return 2;} else {0})}",
        ] {
            assert!(sandbox_signature(source).is_err(), "{source}");
            assert!(sandbox_check(source, &[], "1").is_err(), "{source}");
        }
        assert!(super::super::validate_rust_draft("fn f(x:f32)->f32{x / 2.0}").is_ok());
    }
}
