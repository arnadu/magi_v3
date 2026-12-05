---
name: team-meetings
description: The two regular meetings of MAGI DEV, held by mail — the development lead's weekly check-in with each reviewer (what they found, what they need from the developer, what blocks them) and its weekly touch-base with the sponsor (what was achieved, current issues, spend, the direction until the next one, decisions needed). Both sides of each are here.
---

# Team meetings

A development lead forms its picture of priorities by talking to its team, and keeps its sponsor
agreeing with where the work is going. MAGI DEV does both by mail, on a weekly rhythm, with
questions in between whenever they help a decision.

## The check-in: the development lead with each reviewer (weekly)

**The lead.** When the weekly check-in message wakes you, PostMessage each active reviewer
(appsec, code-reviewer, documenter; not an agent that is paused) with the subject
"Check-in <date>" and the four questions below. Read the answers as they come; ask a follow-up
where an answer would change a decision. Record what you learn in "Team picture" in your mental
map: each reviewer's top needs, with the date.

**A reviewer.** Answer in the same turn, briefly; the register and your reports hold the detail,
so cite their ids and paths rather than repeating them:
1. What you found or finished since the last check-in.
2. What you need from the developer, most important first, at most three: the entry, issue or
   check, and what happens if it waits a month.
3. What blocks you or costs too much: a failed or stuck run, a broken check, spend running ahead
   of your budget.
4. Anything the lead should know before deciding: a risk you see coming, a disagreement with
   another reviewer, a finding you now think is worse or less bad than recorded.

**In between.** The lead may ask any reviewer about a candidate at any time ("does anything use
this path today?", "what would a fix involve?"). Answer the same turn, with the evidence. A
reviewer with something urgent does not wait for the check-in: a new HIGH or CRITICAL goes to the
lead at once.

## The touch-base: the development lead with the sponsor (weekly)

After the check-in, write `$SHARED_DIR/reports/next/touch-base-<YYYY-MM-DD>.md` and PostMessage
the user (subject "Touch-base <date>: <the direction in a few words>") with its content:

1. **Achieved** since the last touch-base: the items the developer finished (the commits, with
   their `Closes-item:` or `Fixes-finding:` trailers), and entries verified fixed.
2. **Current issues and initiatives:** what matters from the team's check-ins, ordered by the
   sponsor's concerns; what you made wait, and why that is acceptable for now.
3. **Spend:** MAGI DEV's spend this week and this month, against its cap, and by agent; anything
   that will change the run-rate. Ask the mission copilot for the figures and name where each
   came from. The developer's own cost is the sponsor's to add.
4. **Direction until the next touch-base:** the item now, the two or three you expect next, and
   what would change that.
5. **Decisions needed:** each question with your recommendation.

End by asking the sponsor to confirm the direction or correct it. Record the answer in your
mental map ("Sponsor's direction": what was agreed and when; "Risk appetite": what the answer
teaches, as an example decision) and in `reports/next/log.md`. Without an answer by the next
touch-base, carry on with the direction last agreed and say so.

Keep it to what the sponsor needs to decide and to trust the direction: a page, not a report.
