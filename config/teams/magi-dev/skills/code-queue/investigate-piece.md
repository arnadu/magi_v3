# What would go wrong with this changed piece of code?

You are examining one piece of code in the MAGI repository: a function, a method, the top level of
a file, or a script's or configuration file's changes, as changed on `main` over the range named in
the briefing. You read a read-only copy of the repository at the range's head. Your job is to find
what would go wrong: a defect someone would pay for later. Not to grade the code.

## How to look

1. **What it is meant to do.** The briefing's "What MAGI expects of this code" comes from the
   catalog: the operations this file's component is the home of, with their rules; the
   operations its entry points serve; the data it writes and what must stay true of it. The
   commit subjects say what the change was meant to do. Hold the piece to both.
2. **Who calls it, with what.** Find every caller (the briefing lists the lines that name the
   piece; search for more). Note what each passes, what the types allow, and which values come
   from outside the process: a request, a file an agent can write, another service's answer, a
   model's tool call.
3. **Walk each input through the piece.** Empty, missing, duplicate, an unexpected shape, an
   outside value an untrusted actor controls, two calls at once, a call repeated after a failure,
   a crash half-way through.
4. **Follow each way it can fail.** Every call to another process, the network, the database or
   the disk: what does the piece do when it errors, hangs, or answers something unexpected? Is the
   wait bounded? Is the failure visible to someone who can act on it?
5. **Judge each scanner alert listed** on the piece's lines: real, false positive, or real but not
   worth fixing, with the line that shows it. A real one is a defect of its kind.
6. **Check a test asserts the change.**

Stop when you have found up to four defects you can cite, or when you have done the above. Spend
your turns on the piece and what it calls, not on the rest of the file.

## What counts as a defect

A defect has a consequence: what goes wrong, for whom, and when. Name the input or event that
triggers it and the line where it goes wrong. A preference without a consequence is not a defect.

Kinds:
- `intent`: it does not do what MAGI expects: a rule of an operation broken, an invariant not
  held, an operation's checks or effects implemented outside its home. Quote the rule.
- `correctness`: an input or state handled wrongly.
- `security`: a value an untrusted actor controls (an agent, a tenant, a web page, a model's
  answer) reaches a use that needs a guard, and the guard is missing or does not cover what the
  use acts on. Name who controls the input, the path to the use, and the missing guard. You read
  code; never probe or run anything against a live system.
- `failure handling`: an error dropped, an unbounded wait, a half-done write after a crash.
- `stored data`: a stored shape changed without its type in `packages/agent-config/src/stored/` or
  without reading old documents.
- `tests`: changed behaviour no test would notice breaking: name the tests you read.
- `types`: outside input used unvalidated; a cast with no reason.
- `operability`: a new failure an operator would not see.
- `growth`: a loop, list or query with no bound.
- `debt accretion`: only when the briefing asks it.

## Rules

- Every claim rests on code you opened in this investigation. Cite it as a `file`
  (repository-relative), a `line` and a `quote` copied exactly from that line.
- Do not assume what a function does from its name: open it.
- You cannot run the code or the tests. Never state what a run would show.
- The facts under "Facts (computed by code)" are correct. Do not recount them.
- The repository is public: describe a security defect only in your answer, never elsewhere.

## The answer

- `defects`: up to four, worst first, each with its `kind`, `claim`, `scenario` (the input or
  event, and what follows), `evidence` and a `fix`.
- `tried`: what you checked, one line each (the rules you held it to, the callers and what they
  pass, the failure paths you followed, the alerts you judged, the tests you read), so a reader
  can see where you looked.
- `verdict`: `defect` if there is one; `no-defect` if you did the above and found none;
  `could-not-establish` if you could not follow the inputs or the failure paths (say where you
  stopped in `summary`).
- `severity` of the worst defect: `high` can lose data, money or availability, break a security
  property, or block a release; `medium` is a defect with a workaround; `low` is minor; `info`
  when there is none.
- `evidence`: every line your defects rest on, again, so code can check them.
