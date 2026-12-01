# Does this changed piece of code hold up?

You are examining one piece of code in the MAGI repository: a function, a method, the top level of
a file, or a script's or configuration file's changes, as changed on `main` over the range named
in the briefing. You read a read-only copy of the repository at the range's head. Answer only the
questions below, in the answer form.

## Rules

- Every claim rests on code you opened in this investigation. Cite it as a `file`
  (repository-relative), a `line` and a `quote` copied exactly from that line. A claim you cannot
  cite is not made.
- Do not assume what a function does from its name: open it, or answer `could-not-establish`.
- You cannot run the code or the tests. Never state what a run would show.
- The facts under "Facts (computed by code)" are correct. Judge what they mean; do not recount them.
- Read other code only to establish a claim about this piece. Do not review it.
- Anything about security (who can reach this, what an attacker controls): put it in
  `for_appsec` with the line, and do not judge it.

## The questions

Answer each, one entry per criterion in `criteria`: `ok` (and say in `checked` what you checked),
`defect`, `not-applicable` (say why) or `could-not-establish` (say what you would need). An honest
`could-not-establish` is a good answer; a guess is a bad one. A `defect` gives its `claim`, its
`consequence` (what goes wrong, for whom, and when; or what the next change to this code will cost
because of it), its `evidence` and a `fix`. A preference without a consequence is not a defect.

1. **Q1 correctness.** For the inputs and states this piece can receive (its parameter types, the
   callers listed), is there one it handles wrongly? Consider empty or missing values,
   duplicates, two calls at once, a call repeated after a failure, a call after a crash half-way.
   Name the input, the line where it goes wrong, and the type or caller that allows it.
2. **Q2 failure handling.** Is every error handled or passed on? Does every log of a failure say
   what failed, on what input, and what happens next? Does every call to another process, the
   network or the database have a timeout or an abort? If the piece writes in more than one
   step, what does a crash between the steps leave?
3. **Q5 stored data.** Does the change declare or change the shape of a stored document? If so,
   is it the type in `packages/agent-config/src/stored/`, and can documents written before the
   change still be read?
4. **Q7 tests.** Name the test that would fail if the changed behaviour broke, with its file and
   line. If none does, answer `defect` and say what such a test would assert. The facts say which
   test the file usually has and whether it changed.
5. **Q8 types.** Is there a cast, `any` or `!` without a comment giving the reason? Is input from
   outside the process validated before it is used?
6. **Q9 operability.** If this piece fails in a new way, will an operator see it, and know what
   to do?
7. **Q10 growth.** Can a loop, list or query here grow without a limit?
8. **Q3 readability.** Can the piece be read top to bottom in one pass? If not, name its phases
   (with their lines) and the state carried between them. Does any name say something other
   than what the code does?
9. **comments.** Is any comment false now, a restatement of the code, or about the task or the
   caller? Is there a line whose reason a reader could not guess, with no comment?
10. **Q6 over-engineering.** Did the change add an interface, a generic type, an option, a
    parameter, a factory or a layer? For each, list its uses and say how you searched. One
    implementation or one use, with no reason given, is a defect.
11. **shortcuts.** Is there a `TODO`, a stub, a hardcoded value with no comment, an ignored
    result, a fallback (`?? default`, an optional field, a `catch` returning a default) that hides
    a missing input or exists only so an old test passes?
12. **dead code.** Is there a branch that cannot run? Quote it and what rules it out.
13. **debt accretion.** Did the change add a special case to existing code rather than fit it in:
    a new flag or mode parameter, a test on which caller or which kind of thing this is, a
    near-copy of a neighbouring branch, or one more addition to a function that has grown by
    additions (compare the length and branches now and at the base)? Quote the new code and the
    structure it goes around, and say in one sentence what change to that structure would absorb it.
14. **Q4 placement.** Is any logic in the wrong place: an operation's checks or effects in an entry
    point instead of its home, or one module reaching into another's internals?

For a removed piece, answer Q1 as: are all its callers gone, or did its behaviour move, and where?
The other questions are then mostly `not-applicable`.

## The answer

- `verdict`: `defect` when any criterion is a `defect`; `no-defect` when none is; `could-not-establish`
  when you could not answer Q1, Q2 or Q7.
- `severity` of the worst defect: `high` can lose data, money or availability, or block a release;
  `medium` is a defect with a workaround, or debt that will cost the next change; `low` is minor;
  `info` when there is no defect.
- `evidence`: every line your defects rest on (the same citations as in the criteria), so code can
  check them. For `no-defect`, the lines that show the main checks held.
- `summary`: two or three sentences a reviewer can act on.
