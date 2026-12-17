# GIFTZ code validation

`bean.codecheck.check(source)` parses Python and checks contextual syntax. It discards the compiled code object. It never imports a generated module, starts a generated program or gives generated code a Python scope.

For small numeric functions it also evaluates top-level assertions using a separate interpreter. For example, this source exercises both branches of a function.

```python
def clamp(x, limit):
    if x < 0:
        return 0
    return min(x, limit)

assert clamp(-4, 8) == 0
assert clamp(10, 8) == 8
```

The result includes `syntax_ok`, `executed`, `passed`, `total`, `ok` and a human-readable `message`. Only `ok` confirms every supplied example passed. An assertion must exercise a defined function. A runtime error or budget limit can stop evaluation after a subset of the examples. Examples generated alongside a function can be incomplete or incorrect, so passing them establishes only the tested behavior.

The interpreter supports scalar integers, finite floats, booleans, positional function calls, simple local assignments, conditionals, arithmetic, comparisons, short-circuit logic, `abs`, `min`, `max` and `round`. Input is capped at 16,384 characters and 1,800 syntax nodes. Additional bounds include 32 functions, 64 examples, 12 nested calls, 10,000 steps, 1,024-bit integers and integer exponents from −64 to 64.

Imports, attribute access, indexing, files, network access, external programs, loops, decorators and collection construction have no interpreter implementation. Any unsupported syntax, including an unvisited branch, blocks evaluation. Recursion stops the active test. The checker has no facility to run general applications. Keep larger generated programs as untrusted source for separate review.

Run `python -m unittest tests.test_codecheck -v` for arithmetic, conditional execution, failed assertions, side-effect prevention and budget checks.
