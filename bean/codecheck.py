"""GIFTZ syntax checks and small, deterministic executable examples.

Python parses the source, but never executes its bytecode. A numeric interpreter
accepts only an allowlisted AST with scalar values and per-request budgets.
"""

from __future__ import annotations

import ast
import math
import operator


class _OutsideSubset(Exception):
    pass


class _Limit(Exception):
    pass


_BINARY = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
    ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod, ast.Pow: operator.pow,
}
_UNARY = {ast.Not: operator.not_, ast.UAdd: operator.pos, ast.USub: operator.neg}
_COMPARE = {
    ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt,
    ast.GtE: operator.ge, ast.Eq: operator.eq, ast.NotEq: operator.ne,
}
_BUILTINS = {"min": min, "max": max, "abs": abs, "round": round}
_STRUCTURE = {
    ast.Module, ast.FunctionDef, ast.arguments, ast.arg, ast.Return, ast.If, ast.IfExp,
    ast.Assign, ast.Assert, ast.Constant, ast.Name, ast.Load, ast.Store, ast.BinOp,
    ast.UnaryOp, ast.BoolOp, ast.And, ast.Or, ast.Compare, ast.Call,
}
_ALLOWED = _STRUCTURE | _BINARY.keys() | _COMPARE.keys() | _UNARY.keys()


def _number(value):
    if type(value) not in (int, float, bool):
        raise _OutsideSubset("Only real numbers and booleans are supported.")
    if ((type(value) is int and value.bit_length() > 1024)
            or (type(value) is float and not math.isfinite(value))):
        raise _Limit("Numeric range exceeded.")
    return value


def _validate(tree: ast.Module) -> tuple[dict, list]:
    """Reject unsupported syntax anywhere, including branches the tests never visit."""
    functions = {}
    examples = []
    for statement in tree.body:
        if isinstance(statement, ast.FunctionDef) and not examples:
            fn = statement
            if fn.name in functions or fn.name in _BUILTINS or fn.name.startswith("_"):
                raise _OutsideSubset("Use distinct public function names.")
            args = fn.args
            if (fn.decorator_list or getattr(fn, "type_params", []) or args.defaults or args.posonlyargs
                    or args.kwonlyargs or args.kwarg or args.vararg or len(args.args) > 12):
                raise _OutsideSubset("Use undecorated functions with up to 12 positional parameters.")
            for annotation in [fn.returns, *(a.annotation for a in args.args)]:
                if annotation and not (isinstance(annotation, ast.Name) and annotation.id in {"int", "float", "bool"}):
                    raise _OutsideSubset("Only int, float and bool annotations are supported.")
            functions[fn.name] = fn
        elif isinstance(statement, ast.Assert) and not statement.msg:
            examples.append(statement)
        else:
            raise _OutsideSubset("Use function definitions followed by plain assert examples.")
    if not functions or not examples:
        raise _OutsideSubset("Include at least one function and a top-level assert example.")
    if len(functions) > 32 or len(examples) > 64:
        raise _OutsideSubset("Use at most 32 functions and 64 examples.")
    callable_names = functions.keys() | _BUILTINS.keys()
    for node in ast.walk(tree):
        if type(node) not in _ALLOWED:
            raise _OutsideSubset(f"{type(node).__name__} is outside the numeric subset.")
        if isinstance(node, ast.FunctionDef) and functions.get(node.name) is not node:
            raise _OutsideSubset("Nested function definitions are disabled.")
        if isinstance(node, ast.Assert) and node not in examples:
            raise _OutsideSubset("Place assertions at the top level.")
        if isinstance(node, ast.Constant):
            _number(node.value)
        if isinstance(node, ast.Call):
            if (not isinstance(node.func, ast.Name) or node.func.id not in callable_names
                    or node.keywords or len(node.args) > 12):
                raise _OutsideSubset("Only direct positional calls to defined functions and abs/min/max/round are supported.")
        if isinstance(node, ast.Assign):
            if len(node.targets) != 1 or not isinstance(node.targets[0], ast.Name):
                raise _OutsideSubset("Use a single local variable for each assignment.")
        if isinstance(node, ast.arg) and node.arg in callable_names:
            raise _OutsideSubset("A parameter cannot shadow a callable.")
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store) and node.id in callable_names:
            raise _OutsideSubset("A variable cannot shadow a callable.")
    return functions, examples


class _NumericInterpreter:
    def __init__(self, functions):
        self.functions = functions
        self.steps = 0
        self.stack = []
        self.calls = 0

    def step(self):
        self.steps += 1
        if self.steps > 10000:
            raise _Limit("The 10,000-step budget was exceeded.")

    def call(self, name, values):
        if name in _BUILTINS:
            if name == "round" and len(values) == 2 and (type(values[1]) is not int or abs(values[1]) > 18):
                raise _Limit("Rounding precision must be an integer between -18 and 18.")
            return _number(_BUILTINS[name](*values))
        if name in self.stack or len(self.stack) >= 12:
            raise _Limit("Recursive or deeply nested calls are disabled.")
        fn = self.functions[name]
        if len(values) != len(fn.args.args):
            raise TypeError(f"Wrong argument count for {name}.")
        frame = {arg.arg: value for arg, value in zip(fn.args.args, values)}
        self.calls += 1
        self.stack.append(name)
        try:
            value = self.block(fn.body, frame)
            if value is None:
                raise ValueError(f"{name} did not return a number or boolean.")
            return value
        finally:
            self.stack.pop()

    def block(self, statements, frame):
        for stmt in statements:
            self.step()
            if isinstance(stmt, ast.Return) and stmt.value is not None:
                return self.expression(stmt.value, frame)
            if isinstance(stmt, ast.Assign):
                frame[stmt.targets[0].id] = self.expression(stmt.value, frame)
            elif isinstance(stmt, ast.If):
                branch = stmt.body if self.expression(stmt.test, frame) else stmt.orelse
                value = self.block(branch, frame)
                if value is not None:
                    return value
            else:
                raise _OutsideSubset("Only assignments, if/else and numeric returns are supported.")
        return None

    def expression(self, node, frame):
        self.step()
        if isinstance(node, ast.Constant):
            return _number(node.value)
        if isinstance(node, ast.Name):
            if node.id not in frame:
                raise ValueError(f"Unknown local name {node.id[:64]}.")
            return frame[node.id]
        if isinstance(node, ast.Call):
            return self.call(node.func.id, [self.expression(arg, frame) for arg in node.args])
        if isinstance(node, ast.IfExp):
            return self.expression(node.body if self.expression(node.test, frame) else node.orelse, frame)
        if isinstance(node, ast.UnaryOp):
            return _number(_UNARY[type(node.op)](self.expression(node.operand, frame)))
        if isinstance(node, ast.BinOp):
            a = self.expression(node.left, frame)
            b = self.expression(node.right, frame)
            if isinstance(node.op, ast.Pow) and (type(b) is not int or abs(b) > 64):
                raise _Limit("Exponents must be integers between -64 and 64.")
            return _number(_BINARY[type(node.op)](a, b))
        if isinstance(node, ast.BoolOp):
            for part in node.values:
                value = self.expression(part, frame)
                if bool(value) == isinstance(node.op, ast.Or):
                    return value
            return value
        if isinstance(node, ast.Compare):
            left = self.expression(node.left, frame)
            for op, part in zip(node.ops, node.comparators):
                right = self.expression(part, frame)
                if not _COMPARE[type(op)](left, right):
                    return False
                left = right
            return True
        raise _OutsideSubset("Unsupported expression.")


def check(source: str) -> dict:
    """Return syntax and test evidence without importing or running generated modules."""
    result = {"syntax_ok": False, "executed": False, "passed": 0, "total": 0, "ok": False}
    if type(source) is not str or not source.strip() or len(source) > 16384:
        return dict(result, message="Provide between 1 and 16,384 characters of Python source.")
    try:
        tree = ast.parse(source, filename="<GIFTZ>", mode="exec")
        if sum(1 for _ in ast.walk(tree)) > 1800:
            return dict(result, message="Source exceeds the 1,800-node validation budget.")
        # Catches contextual syntax errors (e.g. return outside a function).
        # The resulting code object is immediately discarded.
        compile(tree, "<GIFTZ>", "exec", dont_inherit=True, optimize=0)
    except SyntaxError as error:
        return dict(result, message=f"Syntax error at line {error.lineno}: {error.msg}")
    except (UnicodeError, ValueError, OverflowError, RecursionError, MemoryError):
        return dict(result, message="Python could not safely parse this source.")
    result["syntax_ok"] = True
    try:
        functions, examples = _validate(tree)
    except (_OutsideSubset, _Limit) as error:
        return dict(result, message=f"Syntax checked only. {error}")
    result["total"] = len(examples)
    interpreter = _NumericInterpreter(functions)
    for example in examples:
        calls = interpreter.calls
        try:
            value = interpreter.expression(example.test, {})
            if calls == interpreter.calls:
                return dict(result, message=f"Line {example.lineno} did not exercise a defined function.")
            result["executed"] = True
            if not value:
                return dict(result, message=f"Assertion failed at line {example.lineno}.")
            result["passed"] += 1
        except (_Limit, _OutsideSubset, ArithmeticError, TypeError, ValueError, RecursionError) as error:
            result["executed"] = interpreter.calls > 0
            return dict(result, message=f"Example at line {example.lineno} stopped. {str(error)[:140]}")
    return dict(result, ok=True, message=f"Passed {len(examples)} example(s) in the restricted numeric interpreter.")
