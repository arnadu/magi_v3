# MAGI V3 Roadmap

<!-- Generated from docs/roadmap.json by config/teams/software-factory/skills/product-roadmap/scripts/roadmap.py; edit the JSON, not this file. -->

Updated 2026-12-08 by the product manager (for now the developer, Claude Code, acting for the sponsor). Status: draft: restructured on 2026-12-06 around user journeys, with the sponsor; the journeys' details and the order are still to review.

## Vision

Teams of AI agents that run long-horizon missions on their own: writing and running code, browsing the web, processing data, coordinating with each other and publishing work products, within limits and approvals the operator controls.

## Strategy

MAGI reaches a minimum viable product by running several flagship missions and improving the platform until each of them works well. The missions are chosen to show the range of what the platform can do, and to explore requirements in different uses. Each mission's user journey shows where the platform hurts or falls short; a deliverable built for one mission goes into the platform and serves the others.

The sponsor's concerns, in order, weigh every choice: (1) contain spend; (2) no fundamental security flaw in the architecture that only re-engineering could fix; (3) code quality, against the slop of ai-written code; (4) user adoption: user experience, essential functionality, ai alignment.

## How to read this

Each flagship mission has a **journey**: what its user does, step by step, and whether each step works, works with pain, or is missing. The **roadmap** is one ordered list of **deliverables**, cut into **sprints**; the order is the priority. Each deliverable says what is built, why, why it sits where it does, how to check it, and the journey steps it fixes (mission and step number). Its tags are its nature, when it is needed (a time range from the day it was judged, and the date that gives) and its difficulty (S: a day or less; M: 2 to 5 days; L: 1 to 3 weeks). Each sprint has a target end date; a deliverable needed before its sprint ends is listed under "Dates that don't hold". Every open issue is placed once: in a deliverable, left to the development lead, or fixed and to close. What each past sprint built: [docs/implementation-history.md](docs/implementation-history.md).

## Sprints

| Sprint | Aim | Deliverables | Target end | Status |
|---|---|---|---|---|
| **30** | The Software Factory reviews before merge and directs the developer; one gate for every model call | 1 to 7 | 2027-01-15 | running |
| **28h** | Spend first, then the live missions' pains and operational hardening needed within three months | 8 to 18 | 2027-02-26 | next |
| **28i** | Agents that keep to their role, their method and their files, and drift that is seen | 19 to 27 | 2027-04-09 | planned |
| **28j** | Reliability remainder: the six-month hardening items | 28 to 35 | 2027-05-07 | planned |
| **31** | The governance engine, built on meteo, for the Software Factory's tollgates | 36 to 41 | 2027-06-11 | planned |
| **34** | Designing and launching a mission (an MVP priority) | 42 to 47 | 2027-07-16 | planned |
| **32** | The API gateway, built on Gold Digest | 48 to 51 | 2027-08-20 | planned |
| **33** | The Software Factory on its own installation | 52 to 54 | 2027-08-27 | planned |
| **29** | Missions with sensitive personal data | 55 to 56 | 2027-09-17 | planned |
| **35** | Science and rich work products | 57 to 59 | 2027-10-01 | planned |
| **36** | Oversight and security assurance | 60 to 62 | 2027-10-15 | planned |
| **37** | Users beyond the browser, and several users in one mission | 63 to 65 | 2027-11-12 | planned |
| **post-mvp** | After the minimum viable product | 66 to 71 | — | later |

### Dates that don't hold

Deliverables needed before their sprint's target end: either the order or the need is wrong, and the sponsor decides which.

- review-before-merge: needed by 2027-01-07 (1 month from 2026-12-07), but sprint 30 ends 2027-01-15: 8 days late
- positives-reach-reviewers: needed by 2027-01-13 (1 month from 2026-12-13), but sprint 30 ends 2027-01-15: 2 days late
- model-call-gate: needed by 2027-01-07 (1 month from 2026-12-07), but sprint 30 ends 2027-01-15: 8 days late
- decisions-inbox: needed by 2027-06-07 (6 months from 2026-12-07), but sprint 31 ends 2027-06-11: 4 days late
- copilots-ask-first: needed by 2027-06-07 (6 months from 2026-12-07), but sprint 31 ends 2027-06-11: 4 days late
- stage-gates: needed by 2027-06-07 (6 months from 2026-12-07), but sprint 31 ends 2027-06-11: 4 days late
- agents-know-rules: needed by 2027-06-07 (6 months from 2026-12-07), but sprint 31 ends 2027-06-11: 4 days late
- budgets-by-objective: needed by 2027-06-08 (6 months from 2026-12-08), but sprint 31 ends 2027-06-11: 3 days late

## The journeys

### Gold trader (Gold Digest)

*An analyst, a quant and a trader manage a paper-trading allocation of the user's savings into gold.* Flagship, since 2026-06-28.

- **The user:** An individual investor who wants to understand the forces behind the gold market and to manage a long-term allocation to it. It is paper trading: no recommendation needs approval.
- **The team:** The analyst keeps the investor profile and writes the market brief; the quant builds long-term valuation models; the trader manages the paper book and has no web access.
- **A typical week:** The data factory refreshes the team's sources every day in a background job. The analyst publishes a weekly brief from economic data (FRED), market data and news. The quant gives a long-term valuation reading. The trader adjusts the book within its allowed band and reports profit and loss.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | You describe your finances and risk appetite; the analyst keeps your investor profile | works |  |
| 2 | Each week: a market brief, a long-term valuation, and the trader's book with profit and loss | works |  |
| 3 | You leave it alone for weeks | pain | Email alerts to the operator [13]; No schedule is lost silently [17]; Machine memory is watched [31] |
| 4 | Week after week, the analyst and the trader follow the decision-making methodology you agreed with them | pain | The gold team's methodology is held in its instructions [11]; Instructions that hold: agents keep to their role and method over weeks [22]; Drift from an agent's role, method or objectives is detected [25] |
| 5 | You check what it costs | pain | One gate for every model call [3]; Browsing goes through the gate [8]; Spend across missions on one page [10] |
| 6 | The team keeps its data sources up to date, and adds new ones | pain | The data factory skill covers routine news and web collection [21]; The copilots steer missions toward automation, at creation and through their lifetime [23]; Data sources through the gateway [48] |
| 7 | You find the team's briefs, analyses and data in the shared folder | pain | Agents keep their files organised, and the mission copilot holds them to it [24] |

**Step 3.** *What goes wrong.* Nothing reaches you unless you open the mission's cockpit: 5 days were lost silently at the spend cap (22 to 26 August 2026, #41; the alert now reaches the cockpit, not you). The daemon restarts uncleanly around scheduled wake-ups (#31). The quant's commands are cancelled intermittently (#65). The machine ran out of memory.

**Step 4.** *What happens.* The analyst and the trader each have a documented methodology: which factors and market information they weigh before a recommendation or a position. *What goes wrong.* On several occasions both drifted away from it, focusing on a subset of the factors or of the market information. The mission copilot did not detect the drift; the sponsor noticed it and re-directed the team by hand each time. The sponsor attributes it to instructions too weak to hold over weeks: the system prompts, the objectives and tasks, and the mental maps do not keep the methodology in front of the agents. (Dates of the occurrences: to add.) *What good looks like.* Each brief and each position shows that every factor of the methodology was weighed, or says why one was not. When an agent drifts, the platform notices it and tells the agent's supervisor or the operator, before the operator has to.

**Step 5.** *What goes wrong.* Browsing's own model calls are not counted, and reflection spend is missing from the usage figures: on 2026-12-06, $67 of this mission's $413 lifetime cost was outside the per-turn records.

**Step 6.** *What happens.* The data factory (platform skill `data-factory`) fetches each series in a background job and keeps it in the mission's shared folder: prices (yfinance), macro data (FRED, IMF, World Bank) and news (GDELT, NewsAPI). The analyst added a commentary fetcher of its own for market commentary. Agents maintain the factory and add sources themselves. A source that needs a login is reached through the daemon, which holds the credential: the agents and their jobs never see it. The weekly institutional scan (banks' gold targets) is done by hand with web tools: up to 2026-12-06 the analyst ran 267 Research calls, 182 page fetches and 129 web searches. *What goes wrong.* GDELT, one of the news sources, often times out, and its usefulness is in doubt (the sponsor, 2026-12-06). A source behind a login or a paywall needs platform code: the daemon's credential handling is built per provider (FRED, FMP and NewsAPI today, in `data-provider-proxy.ts`). And giving agents a protected resource is a governance question the Software Factory raises too: who grants the access, under which policy, with what record. *What good looks like.* Routine collection from known sources is automated, with scraping where a source has no API; the web is searched only to find new sources or to obtain or verify a specific fact. Adding a source behind a login or a paywall is a configuration change, granted under a policy the operator approves, with the credential never exposed and every use recorded.

**Step 7.** *What goes wrong.* Files are not kept in order: work products, drafts and versions accumulate in the same folders, so you cannot tell what is current, and the agents lose track of what they have already produced (the sponsor, 2026-12-06). (How many files: to measure when the mission is resumed.) *What good looks like.* Each folder has one purpose and an index of what it holds; one current file per document, its history in git; you and the agents find any work product's current state in a minute.

### Meteorology textbook

*A team educates the user through a whole course in meteorology and, with them, writes a textbook. It explores whether agents can work in science: explain complex physical theories skilfully, tie many pieces of theory together, research the literature, present the history of ideas, build models, and check the facts.* Flagship, since 2026-07-30.

- **The user:** The sponsor, as a pupil and co-author. Meteorology was chosen because it brings many angles together over a very long history: statistics and data science, thermodynamics, radiation, fluid dynamics, turbulence; and models at every scale, from the radiative-convective equilibrium of a vertical column to the global circulation and the long-term climate.
- **The team:** The pedagogue leads the user: it knows the subject and is expert in explaining it. The research assistant searches the scientific literature for the pedagogue, so that the reading does not pile up in the pedagogue's context. The data scientist does all the coding: each lesson comes with scripts, Jupyter notebooks, or Streamlit or Gradio apps. The editor enforces the sponsor's editorial guidance for the textbook.
- **A typical week:** The course was agreed first: modules in a logical order. Each module starts with a discussion of its outline into chapters; then the team and the user work chapter by chapter. Activity recorded from 2026-08-02 to 2026-11-22.
- **Note:** The governance engine is built here first; the need for it comes from the Software Factory. The mission is also the playground for notebooks and apps.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | You agree the whole course with the pedagogue: modules in a logical order of presentation | works |  |
| 2 | For each module, you discuss its outline into chapters, then work chapter by chapter | works |  |
| 3 | The pedagogue leads you through the discovery of each topic, and offers leads you did not know to ask about | pain | The meteorology pedagogue leads and the editor engages [19]; Instructions that hold: agents keep to their role and method over weeks [22] |
| 4 | The research assistant researches the literature for the pedagogue, keeping it out of the pedagogue's context *(to confirm)* | works |  |
| 5 | Each lesson comes with scripts, notebooks or apps you run | works since 2026-11 |  |
| 6 | The plots are readable | pain | Figures are checked for readability before anyone sees them [20] |
| 7 | The textbook has illustrations of atmospheric phenomena, such as the sequence of clouds as a mid-latitude front passes | missing | Scientific illustrations for the textbook [57] |
| 8 | The editor makes the textbook engaging, enforcing your editorial guidance | pain | The meteorology pedagogue leads and the editor engages [19]; Instructions that hold: agents keep to their role and method over weeks [22] |
| 9 | The pedagogue directs the other three | pain | Supervisor's view of the team [6] |
| 10 | A chapter goes from draft, to the editor's review, to your approval, to the textbook | pain | Agents keep their files organised, and the mission copilot holds them to it [24] |
| 11 | Requests for your decision reach you | pain | The decisions inbox [36] |
| 12 | You resume the mission after weeks suspended | pain | Mission status is always true [16] |

**Step 3.** *What goes wrong.* The pedagogue reacts to your questions and rarely opens what you do not already know (the sponsor, 2026-12-06). Its prompt already says to introduce topics proactively and to offer two or three next steps: the instruction is there and does not hold, the same weakness as the gold team's drift from its methodology. *What good looks like.* Each session ends with leads: what comes next in the course, a phenomenon worth looking at, a technique or a piece of history you would not have found alone.

**Step 4.** *What happens.* Measured up to 2026-12-06: the research assistant ran 244 web searches, 58 Research calls and 71 page fetches. The pedagogue also searched itself (58 searches, 21 Research calls, 36 fetches), so part of the reading still lands in its context.

**Step 5.** *What happens.* The data scientist builds them. Notebooks (JupyterLab) and Gradio apps are served from the mission since November 2026. *What goes wrong.* Streamlit is not one of the three kinds of app the platform serves (notebook, Gradio, website). Whether it is needed is to confirm.

**Step 6.** *What goes wrong.* The agents sometimes produce plots that are hard to read (the sponsor, 2026-12-06). They do look at them: up to 2026-12-06 the data scientist called InspectImage 120 times, the pedagogue 159, the editor 53. But InspectImage answers with the mission's vision model, a small one (google/gemini-2.5-flash-lite), and no prompt says what a readable plot is. Which of the two is the cause is to verify. *What good looks like.* Every figure is checked against a short readability list (labels, units, legend, font size, colours) by a model able to judge it, and fixed before anyone sees it.

**Step 7.** *What goes wrong.* Image generation exists since 2026-11-13 (CreateImage and the `illustration` skill) but was never used on this mission: no CreateImage call, and no prompt mentions it. Whether generated images can be scientifically accurate is untried. *What good looks like.* Illustrations that are correct in their science, checked by the editor, in the textbook's style.

**Step 8.** *What goes wrong.* The editor is stuck in fact-checking rather than making the textbook engaging (the sponsor, 2026-12-06). Its prompt ranks narrative and structure first and scientific accuracy second: again, the instruction is there and does not hold.

**Step 9.** *What goes wrong.* It cannot see their tasks, progress or spend.

**Step 10.** *What happens.* The agents govern this themselves: the editor reviews each draft, the pedagogue revises, and you approve. No platform gate is needed for it (the sponsor, 2026-12-06). *What goes wrong.* The files are not kept in order. At one point many drafts sat in the same folder, and you could not tell what was what; the agents probably lose track of what they have already produced too. The sponsor sees the same on many other missions (2026-12-06). Nothing in the platform tells agents how to organise their files, though the shared folder is already versioned by git at every turn, so copies kept as drafts are not needed. (How many files: to measure when the mission is resumed.) *What good looks like.* Each folder has one purpose and an index of what it holds; a chapter has one current file, its history in git rather than in copies; you can find any chapter's current state in a minute, and so can the agents.

**Step 11.** *What goes wrong.* They arrive in the control cockpit, not the mission's (#87).

**Step 12.** *What goes wrong.* It came back down because its volume record had drifted (#62). Recovery tooling shipped; the cause of the drift is open and left to the lead.

### Household economist

*A team advises the user on the whole economy of their household: budgeting, tax, long-term planning, and how their investments perform. It never acts.* Flagship, since 2026-08-11.

- **The user:** A person who wants to understand and steer their household's finances. All decisions and actions stay theirs.
- **The team:** Today one steward, doing the budgeting. The vision is a team covering budgeting, tax, long-term planning and investment monitoring.
- **A typical week:** To write with the sponsor.
- **Note:** Growing the team depends on the platform's security: the user must be able to share sensitive financial data.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | Budgeting: you give your expenses; the steward shows where the money goes | works |  |
| 2 | You try scenarios in an app the steward built | works since 2026-11 |  |
| 3 | Tax: the team prepares and explains your tax position | missing | The household team grows [56] |
| 4 | Long-term planning: retirement, large purchases, savings targets | missing | The household team grows [56] |
| 5 | Investments: the team monitors how they perform | missing | Data sources through the gateway [48]; The household team grows [56] |
| 6 | You share sensitive financial data, and it stays private | missing | Sensitive personal data protected: encrypted at rest, kept from the model providers [55] |
| 7 | The team reads your accounts directly *(to confirm)* | missing | Data sources through the gateway [48]; Grants and an egress policy [49]; The credential broker [51] |

**Step 6.** *What goes wrong.* The hosting and the database can read mission data, and model providers may keep it.

### Software Factory

*A team of agents that runs the whole software development life cycle of MAGI on its own, from animating a community of users to production support. It explores and demonstrates what agents can do on a complex, real-world task. Very ambitious, perhaps beyond today's models; approached in increments, starting with agents that neither write to GitHub nor reach a running installation.* Flagship, since 2026-11-10.

- **The user:** The sponsor: provides the factory's budget and oversees its direction of travel. The developer (today Claude Code, from outside the mission) works on what the factory picks.
- **The team:** Modelled on how a human software team is organised (the diagrams and the station-by-station status are in docs/software-factory.md and docs/plans/software-factory-requirements.md). Today: an application security architect, a code reviewer, a documenter and a QA lead; a product manager and a development lead are designed.
- **A typical week:** The target operating model. Prerequisites: MAGI is installed for a user, who launches and manages missions there and reports issues through GitHub; the Software Factory runs as a separate installation, with privileged access to GitHub and to the user's installation, charged with production support and with the continuing development. Today the factory runs as a mission on the dev installation, reads the repository only, and its hourly jobs triage security alerts and review every change into one register, with a daily brief.
- **Note:** What it taught so far: a lot of automation was needed, and more functionality is needed still. Deterministic scripts must check the facts and keep the models honest: despite (or because of) precise instructions to check things, the models accepted or missed deficiencies they should not have. Renamed from MAGI DEV on 2026-12-07 (the sponsor's decision), so that a model does not confuse the factory with the MAGI it builds. The running mission keeps its id, magi-dev-1.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | You receive regular reports on progress and issues | pain | The development lead at work [7]; Email alerts to the operator [13] |
| 2 | You validate decisions about priorities | missing | The developer's mail address (done); One register of work, one ordered list [4]; The product manager at work [5]; Supervisor's view of the team [6]; The development lead at work [7]; The decisions inbox [36]; Mission policy and stage gates (the tollgates) [38]; Agents know their rules [39]; Committee decisions [40] |
| 3 | You validate changes to the factory's own way of working | pain | An agent added to a running mission can use the team's shared folders (done); Supervisor's view of the team [6]; The development lead at work [7]; Configuration changes while the mission runs [26]; The decisions inbox [36] |
| 4 | You validate changes to the catalog, the statement of what MAGI is meant to do | pain | The product manager at work [5]; Traceability: the code checked against the product catalog [35]; The decisions inbox [36]; Mission policy and stage gates (the tollgates) [38] |
| 5 | You set the factory's budget and see what it spends against it | pain | One gate for every model call [3]; Spend across missions on one page [10]; Budgets by objective and task, per day, week or month [41] |
| 6 | Your team reviews every change before it reaches your missions, and keeps one register of findings, its claims checked by code | pain | Reviewers that check what they claim (done); The register of work: one event log, and every reviewer writing to it (done); Every change reviewed before it reaches main [1]; Every positive answer reaches its reviewer, a bad citation marked rather than dropped [2] |
| 7 | Its hourly jobs run day and night | pain | Job failures reach you [14]; Mission status is always true [16]; No schedule is lost silently [17]; The control copilot recovers a mission [32] |
| 8 | You see what each sub-agent did (Investigate, Research), down to the model call | missing | Sub-agents' transcripts in the cockpit [9] |
| 9 | Agents write to GitHub and act on production only through formal tollgates you control | missing | The decisions inbox [36]; Mission policy and stage gates (the tollgates) [38]; Agents know their rules [39]; Committee decisions [40]; Data sources through the gateway [48]; Grants and an egress policy [49]; A read-only operations API [52]; GitHub read connector [53]; The Software Factory's own installation [54] |
| 10 | The documenter opens its own documentation pull requests | missing | The documenter's pull requests [50] |

**Step 1.** *What happens.* A daily brief is written in the mission's shared folder; the reviewers' reports and the findings register sit beside it. *What goes wrong.* You read them in the mission, by hand, among many reports; nobody presents the progress, the issues and the spend to you at a rhythm you agreed. *What good looks like.* The development lead touches base with you at an agreed rhythm: what was achieved, the issues, the spend, the direction; and anything urgent reaches you without your looking.

**Step 2.** *What goes wrong.* Today you and the developer decide by hand from the reports and the roadmap; no agent prepares the decision, and nothing routes a decision between the agents or decides which ones need you. *What good looks like.* A decision about priorities passes through gates inside the team first: the product manager's order, the development lead's pick, the reviewers consulted on what concerns them, a committee where several agents must agree. Only the decisions the policy reserves to you reach you, each with its reasons and the alternatives; you agree or redirect, and every decision is recorded.

**Step 3.** *What happens.* The factory is a work in progress, like any human organisation that adapts through experience: its roles, prompts, skills and checks change often. *What goes wrong.* Every change is made by the developer in the template and copied into the running mission by hand: the mission is suspended, its configuration rewritten through a script, then resumed. No agent proposes a change to the way the factory works, and none is asked for your approval. *What good looks like.* The development lead proposes changes to how its team works, from its review of the team's results and cost; you approve them; they apply without stopping the mission.

**Step 4.** *What happens.* Why the catalog exists: the factory's reviewers must compare what MAGI is meant to do with what the code does, and their first runs could not. Intent was scattered across the specification, decisions, plans, issues and conversations, so an agent inferred it from the code and wrong code looked like the requirement; the agents recalled facts instead of looking them up, could not tell what they had not covered, and kept no memory that stayed true (ADR-0036). Prompting harder did not help. How it works: the catalog is an explicit, versioned statement of intent, approved by you on 2026-11-19. It names the actors, the entities with their states, transitions and invariants (what must always be true, such as `mission.capped`), the operations each actor may ask for with their rules and the one component that implements each, the journeys, and the components with the data stores each owns (docs/product/, generated from packages/agent-config/src/baseline/). The code cites its ids: every entry point declares the operation it serves, and a test that enforces an invariant names it. Deterministic scans (`npm run trace`) join code and catalog by these ids and report where they disagree; the reviewers judge each disagreement, either a finding against the code or a question about the intent. Your part: the catalog is written from intent, never quietly edited to match the code. Anyone may propose a change (a reviewer through a finding, the developer in a commit); you approve every one, and a choice between alternatives is recorded in an ADR. *What goes wrong.* Approvals happen in conversation with the developer, who proposes changes in commits (for example 2026-11-24, approved in conversation). The reviewers' questions about intent sit in the findings register among the defects. Nothing gathers the pending catalog changes and puts them to you, and no agent owns the catalog's side of the product. *What good looks like.* The product manager keeps the catalog's open questions with the roadmap and brings each proposed change to you with its reason and what it changes in the code; you approve or refuse through the decisions inbox; the approval is recorded, and the scans check the code against the new version.

**Step 5.** *What goes wrong.* Measured 2026-12-06: of the factory's $100 lifetime cost, $23 is outside the per-turn records that usage figures are built from.

**Step 6.** *What goes wrong.* Changes are reviewed after they are pushed: a push to main deploys dev, where your real missions run, and the factory reviews it afterwards. The code reviewer is switched off since it invented evidence, although its benchmark of 2026-12-07 found 4 of 7 known bugs with no invented citation. Appsec's alert triage, the documenter and the citation checks work. *What good looks like.* The developer pushes to a review branch; the factory reviews the change there; code refuses the merge to main without a clean verdict or your recorded override. Later the same verdict is a required check on a pull request (sprint 32).

**Step 7.** *What goes wrong.* Scheduled job runs were lost with no anomaly (17 November 2026, #115). The status is corrected only when someone opens the mission (#112).

**Step 8.** *What goes wrong.* Judging the review pipeline needs it (#118).

### AI News Digest

*A team produces a brief of AI-related news every day, interpreting the headlines in their broader, long-term context.* Flagship, since 2026-11-12.

- **The user:** A reader who wants the day's AI news with what it means over the long term.
- **The team:** Six analysts (incidents, regulation, deployment, industry, science and engineering, data), a fact-checker and an editor-in-chief.
- **A typical week:** To write with the sponsor.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | You design the team with the control copilot from scratch, then launch it | pain | The copilots steer missions toward automation, at creation and through their lifetime [23]; The machine fits the team [29]; Editable templates, designed with the control copilot [42] |
| 2 | The analysts browse the web at the same time | pain | Browser sessions are limited [15]; Machine memory is watched [31] |
| 3 | Every day the team gathers the AI news from many sources | works | The data factory skill covers routine news and web collection [21]; The copilots steer missions toward automation, at creation and through their lifetime [23] |
| 4 | The digest cycle starts every day at 6:00 | pain | No schedule is lost silently [17] |
| 5 | Each morning you read the digest: the day's AI news, each item set in its long-term context *(to confirm)* | works |  |
| 6 | You find each day's digest and the team's working files in the shared folder | pain | Agents keep their files organised, and the mission copilot holds them to it [24] |

**Step 1.** *What happens.* No template fitted, so the team (eight agents, their roles, objectives and sources) was designed in conversation with the control copilot on a draft mission. *What goes wrong.* It was difficult: there is no support for making a new template (the sponsor, 2026-12-06). Templates are read-only files in the repository; preparing a mission happens on a draft, which cannot be saved as a template, cloned, or fed skills from other missions. The copilot chose the smallest machine for a browsing-heavy team (#106). And it did not steer the design toward automated collection: the agents started by searching and browsing for news instead of building a collection pipeline. Probably the same setup as the one recorded in docs/plans/scenario-test-harness.md (about ten confirmations over five hours, the wrong name; November 2026): to confirm. *What good looks like.* You describe the mission; the control copilot drafts a template with you, starting from the closest existing template or mission, copying skills from others, sizing the machine, and designing the routine collection as automation from day one; you launch it with a name.

**Step 2.** *What goes wrong.* On 12 November 2026 about 64 browser processes ran the 1 GB machine out of memory (#104, #105).

**Step 3.** *What happens.* A data engineer runs the team's news pipeline on the data factory, with collection scripts it wrote itself: RSS feeds, the arXiv and Hacker News APIs, and the factory's news processing. The analysts, the fact-checker and the editor-in-chief are told to read the factory's catalog first, and to use Research or web search only for what the pipeline does not have. *What goes wrong.* Resolved, but late: at first the agents searched and browsed for news instead of building the pipeline, and it took the sponsor to steer them (the sponsor, 2026-12-06). The collectors are the mission's own: the platform's data factory has no RSS, arXiv or Hacker News adapter.

**Step 4.** *What goes wrong.* On 14 November 2026 the message was marked delivered and never arrived (#113).

**Step 5.** *What happens.* This is the mission's purpose. Whether the digest achieves it, and how well, is for the sponsor to say.

**Step 6.** *What goes wrong.* Files are not kept in order: work products, drafts and versions accumulate in the same folders, so you cannot tell what is current, and the agents lose track of what they have already produced (the sponsor, 2026-12-06). (How many files: to measure when the mission is resumed.) *What good looks like.* Each folder has one purpose and an index of what it holds; one current file per document, its history in git; you and the agents find any work product's current state in a minute.

### Tutor

*A tutor helps a student learn course materials, prepare for exams, and carry out projects, without doing the project for them.* Flagship, since 2026-09-07.

- **The user:** A student, with their course materials.
- **The team:** One tutor agent.
- **A typical week:** To write with the sponsor.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | You edit the tutor's draft yourself, then ask the copilot to review it before launch | pain | Editable templates, designed with the control copilot [42] |
| 2 | The tutor helps you learn the course materials *(to confirm)* | works |  |
| 3 | The tutor helps you prepare for exams *(to confirm)* | works |  |
| 4 | The tutor assists with your projects without doing them for you *(to confirm)* | works |  |

**Step 1.** *What goes wrong.* The copilot cannot read a draft (#47).

### Houseplant Grand Hotel

*A light-hearted luxury hotel for houseplants: brand, website and launch campaign, for the README's video. It showed the need for image generation and for websites served from a mission.* Demo, since 2026-11-11.

- **The user:** Someone discovering MAGI.
- **The team:** A creative director directs an experience designer and a campaign strategist.
- **A typical week:** Not applicable: a demo.

| # | The journey | State | What it needs |
|---|---|---|---|
| 1 | A creative director sets the brand and directs a designer and a strategist | works | Supervisor's view of the team [6] |
| 2 | Logo, illustrations, and a website you visit | works since 2026-11 |  |

## The roadmap

### Sprint 30: The Software Factory reviews before merge and directs the developer; one gate for every model call

**✅ Reviewers that check what they claim** · `reviewers-check-claims` · journey improvement · L
- **What is built.** appsec triages security alerts and the code reviewer every change through the review pipeline, within budgets; the documenter checks documentation; findings go to one register; a citation gate rejects references that do not exist; fixes are claimed in commits and verified by the finding's owner.
- **Why.** The reviews of 2026-11-22/23 rested on invented evidence.
- **Why here.** The first step of the Software Factory.
- **Check.** Done: Rebuilt 2026-11-24 to 12-04: appsec on alert triage (11-26), the daily brief (11-27), the code reviewer on the change review (12-02), fix claims (12-04).
- **Fixes.** Software Factory 6
- **Docs.** [0038-tasks-as-work-orders.md](docs/adr/0038-tasks-as-work-orders.md), [0039-sub-agent-budgets-and-records.md](docs/adr/0039-sub-agent-budgets-and-records.md), [0040-work-queues.md](docs/adr/0040-work-queues.md)

**✅ The developer's mail address** · `developer-address` · tactical · S to M
- **What is built.** Agents can mail `developer`. Admin-only routes read that mailbox and post from it. A script and a session-start hook show unread mail and the lead's pick at the start of a coding session.
- **Why.** Claude Code acts as the developer today, from outside the mission. It can read files there, but it can only write to agents by posing as the sponsor.
- **Why here.** Every signal of the development life cycle (the start, questions, ready, defects returned, the merge recommendation) goes through this address; first since 2026-12-08. The sponsor wants it before the lead is launched (2026-12-06). It comes first because it also serves the product manager: once a deliverable is chosen, the developer and the product manager refine its requirements together.
- **Temporary until.** The Software Factory has a coding agent: it takes the `developer` id, and the routes, script and hook are removed.
- **Check.** An agent mails `developer`; the mail shows at the start of the next session; the reply arrives from `developer`, not from the sponsor. Done 2026-12-08: the mission copilot of the live Software Factory mission received a mail from `developer` and replied to it, read through scripts/dev-mail.mjs (commits 431445d, 32732e2).
- **Fixes.** Software Factory 2
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)

**✅ The register of work: one event log, and every reviewer writing to it** · `work-register` · enabler · M
- **What is built.** The register's core from docs/plans/factory-backlog.md: one append-only event log (reports/register/events.jsonl), its schema (a Zod shape in packages/agent-config, generated as JSON Schema), items.py (append under a lock, replay, show, the moves and who may make them as a policy file), items of kind finding and deliverable with the life cycle's states. Today's findings and dismissals are converted into events, and every writer and reader moves at once: the reviewers' findings-register skill, fix_claims.py, the report gate, the daily brief, backlog.py and publish_status.py.
- **Why.** The review before merge records each defect as an item and asks the register whether a head may merge; built on today's Markdown entries it would be rebuilt weeks later.
- **Why here.** Brought forward from one-backlog on 2026-12-08: review-before-merge needs it, and building the review on today's records would do the work twice.
- **Check.** The 71 current entries replay to the same owner, severity and status as their Markdown files; a reviewer opens, verifies and closes an item through items.py; a move the policy forbids is refused; the brief and the report gate run on the event log.
- **Fixes.** Software Factory 6
- **Docs.** [factory-backlog.md](docs/plans/factory-backlog.md), [0043-factory-work-register.md](docs/adr/0043-factory-work-register.md)

**✅ An agent added to a running mission can use the team's shared folders** · `agents-join-running-mission` · bug fix · M to L
- **What is built.** ADR-0044, slice 1: the shared tree granted to the team's group (magi-shared) instead of to each agent by name, membership kept equal to the mission's configuration by the daemon at boot; one narrow root helper (magi-admin) that converts an existing mission once and reports, at every later boot, what the team cannot reach (an anomaly), confined to shared/ and never following a link. Drop folders carry no access list (F-088). Pool users left the mission image. The two repairs (restore withdrawn access, adopt a removed agent's files) were dropped by the sponsor on 2026-12-11: neither case has happened, an owner can undo its own withdrawal, and a root repair reachable from the control plane would add attack surface for an edge case; the boot report shows the case if it ever arises.
- **Why.** Adding an agent to a running mission is an ordinary operator action; today it yields an agent that cannot write the folders that existed before it joined, silently, and only each folder's owner can repair it (issue #121).
- **Why here.** Placed after work-register on 2026-12-08 by the sponsor: the development lead, added at a resume, cannot record its moves in the register, and the review before merge starts with those moves.
- **Harm so far.** Software Factory, 2026-12-08: the development lead, added at a resume, could not create reports/next/ or write the register; the mission copilot created reports/next/ by hand and each owning reviewer had to grant the lead access to what it owns.
- **Check.** In a mission whose shared folders already exist, an agent added at a resume reads and writes them (the register included); a link planted in shared/ is never followed by the helper; skills/_platform and skills/_team stay read-only; the boot report lists what the team cannot reach. Verified live 2026-12-11 on magi-dev-1 and meteo-textbook.
- **Fixes.** Software Factory 3
- **Issues.** [#121](https://github.com/arnadu/magi_v3/issues/121) An agent added to a running mission cannot use the shared folders that existed before it joined
- **Docs.** [0044-shared-access-by-membership.md](docs/adr/0044-shared-access-by-membership.md)

**✅ The catalog covers platform skills and the missions kept in the repository, each in its own scope** · `catalog-scopes` · enabler · M
- **What is built.** ADR-0045: every catalog entry has a scope (platform, skill:<name>, mission:<template>) taken from where it is written; skill and mission catalogs are YAML files (packages/skills/<name>/baseline.yaml, config/teams/<template>/baseline.yaml) validated by Zod shapes matching the platform's types; one loader, ids unique across scopes, references only from mission to skill to platform (tests); a component per mission configuration (team-<template>); one rendered page per skill and per mission. First moves: work-item and A-11 to skill:review-pipeline; Software Factory's catalog with its register item (from register-policy.json), its development life cycle as a journey, its roles and the sponsor's rules as invariants. Built 2026-12-12; what differs from the decision is in the ADR, "As built".
- **Why.** The catalog describes only the platform. A platform skill's rules (the work queue) are filed as platform entities, and Software Factory's rules (the register, the life cycle, who approves a merge) are in no catalog: no reviewer reads them as intent and no test names them.
- **Why here.** The sponsor decided it on 2026-12-11 after reviewing the factory's spend and changing two work-item invariants; it comes before review-before-merge, whose first commit writes the life cycle down, so that it is written into the factory's catalog.
- **Check.** docs/product has a page for skill:review-pipeline holding work-item and A-11, and one for mission:software-factory holding the register item, the life cycle and the sponsor's rules; a duplicate id or a reference from the platform to a mission fails a test.
- **Otherwise for.** The sponsor's decision of 2026-12-11 (ADR-0045).
- **Docs.** [0045-catalog-scopes.md](docs/adr/0045-catalog-scopes.md)

**1. Every change reviewed before it reaches main** · `review-before-merge` · improvement · needed within 1 month (by 2027-01-07) · M to L
- **What is built.** The development life cycle of docs/plans/review-before-merge.md: the developer works on a branch work/<item-id>; CI runs its gates on work/**; the mirror also fetches work/* branches; when the developer signals ready, the code queue reviews the branch's changed pieces and the code reviewer verifies the leads and approves; appsec and the documenter review what concerns them; every defect is a register item that blocks the merge; the lead and the developer recommend the merge and the sponsor approves it, recorded in the register; the developer's pre-push hook refuses a push to main whose head has no recorded approval. The procedures (CLAUDE.md, the reviewers' and the lead's skills) and each reviewer's spend caps go with it.
- **Why.** A push to main deploys dev, where the sponsor's own missions run, and every review today happens after that. Separation of duties before a change ships is the core control of change management.
- **Why here.** The sponsor moved it to the front on 2026-12-07; on 2026-12-08 it was redesigned around the development life cycle, after the developer's address and the register's core it needs.
- **Check.** A deliverable goes through the life cycle end to end: a work/ branch is reviewed when marked ready, its defects are items, a push to main is refused without the sponsor's recorded approval of that head and passes with it.
- **Fixes.** Software Factory 6
- **Depends on.** The developer's mail address, The register of work: one event log, and every reviewer writing to it, An agent added to a running mission can use the team's shared folders, The catalog covers platform skills and the missions kept in the repository, each in its own scope
- **Docs.** [review-before-merge.md](docs/plans/review-before-merge.md), [0043-factory-work-register.md](docs/adr/0043-factory-work-register.md)
- **Notes.** Every defect blocks (the sponsor, 2026-12-08), and the code reviewer approves: no verdict is computed by code alone. Its benchmark of 2026-12-07 (glm-5.2, $1.93) found 4 of 7 known bugs with no citation code could not find. Disputes go to the reviewer, then the sponsor; withdrawn defects are counted. The hook is replaced by a GitHub ruleset in sprint 32.

**2. Every positive answer reaches its reviewer, a bad citation marked rather than dropped** · `positives-reach-reviewers` · bug fix · needed within 1 month (by 2027-01-13) · S
- **What is built.** A positive answer whose citations do not all check out is no longer rejected: it reaches the owning agent as a lead, each citation that failed marked with the reason, and the agent reads the code and concludes as for any lead. The same for a re-check that finds a problem: its positive is a lead, not a negative. The citation check still runs on every answer and its results are kept with it.
- **Why.** The review pipeline rejects a whole positive answer when any one of its citations does not check out (a quote not found near its line, a file missing at the commit), and a rejected answer is never mailed to the agent: a real finding can be dropped because one supporting quote is wrong. A re-check's positive that fails the check leaves the first answer, a negative, standing.
- **Why here.** Asked by the sponsor on 2026-12-13, after the security fix it hid. Small, and every review until it lands can drop a real finding; placed right after review-before-merge, whose reviews rely on the same pipeline.
- **Invariants.** `work-item.positive-read`, `work-item.citations-checked`
- **Harm so far.** Measured 2026-12-13 from the two queues' records: 5 positive answers rejected over their lifetime (alert triage 1, code queue 4), against 7 and 64 kept. The alert-triage one was real: alert cs-123, an @path upload that followed symbolic links, found again by hand and fixed as F-089 (MD-012). The 4 in the code queue have not been read.
- **Refactoring expected.** No: it changes what a failed citation leads to. The queue rebuild in one-backlog replaces how outcomes are stored.
- **Check.** A positive answer with one quote that does not check out reaches the agent's mail marked so; the 4 rejected code-queue answers are read and concluded.
- **Fixes.** Software Factory 6
- **Docs.** [0040-work-queues.md](docs/adr/0040-work-queues.md)

**3. One gate for every model call** · `model-call-gate` · bug fix · needed within 1 month (by 2027-01-07) · M to L
- **What is built.** One module is the only code allowed to call a model. Every call names who pays (mission, agent, and the turn or job). The module checks the limit before the call, and records the call and its cost after it, in one ledger that every figure reads. A test fails if any other code calls a model. Every call names the objective and task that pay as well as the mission and agent, so budgets by objective and task can be enforced at the gate later.
- **Why.** There is no gate; metering is a convention each caller must follow. Three places call a model (the agent loop, a helper for tool-side calls, the image client) and the browsing library calls one on its own. Each caller passes its own meter, and the meter is optional: a caller that passes none runs unmetered, silently. There are five ways to build a meter, spend is written to two ledgers by different paths (which is how reflection spend went missing from one), the limit is checked separately for turns and for jobs, and no test stops new code from calling a model directly.
- **Why here.** Moved to the front on 2026-12-07, right after review-before-merge: spend is the sponsor's first concern and the gate is needed within a month; in 28h it would have landed about nine weeks late. Before: Cost control of a running mission is the sponsor's paramount risk, and later deliverables build on this code: sub-agents' transcripts read the same call records, and the gateway will issue per-job model keys. So it comes before them.
- **Invariants.** `llm-call.recorded`, `llm-call.cost-counted`, `agent.spend-limit`, `agent.within-budget`, `mission.capped`
- **Harm so far.** No cap bypassed that we know of. Measured 2026-12-06: usage figures built from per-turn records understate spend by 17.5% ($176 of $1,002 recorded): Gold Digest $67 of $413, meteo $58 of $284, the Software Factory $23 of $100.
- **Refactoring expected.** Yes: this is the refactoring. It replaces the per-caller meters and the two ledgers.
- **Check.** For any mission, the one ledger's total equals the lifetime cost and every usage figure; a planted direct call fails the build.
- **Fixes.** Gold trader (Gold Digest) 5 · Software Factory 5
- **Issues.** [#93](https://github.com/arnadu/magi_v3/issues/93) [SCH-3] Reflection LLM spend is missing from usage figures built from agentTurnStats
- **Notes.** After a short design note (an ADR), written when the work starts.

**4. One register of work, one ordered list** · `one-backlog` · enabler · needed within 3 months (by 2027-03-07) · M
- **What is built.** The rest of the one register: deliverables and issues become items (the roadmap keeps the product story); one ordered list whose order the product manager owns with the sponsor, with an expedite lane the lead may use under a written rule; the pick as the item in progress; time limits by severity; the daily brief, the lead's list and the roadmap page as views; the review jobs' leads enter the register as unverified items and each job's working state becomes one queue file; the product manager's and the lead's skills.
- **Why.** A walk-through of the lead's procedure on 2026-12-07 found about a dozen kinds of record and two orderings stitched together: the register and the roadmap did not refer to each other, and the brief called MD-002 'act now' although the same work (F-026) was scheduled in sprint 31.
- **Why here.** The product manager and the development lead are built on it. Its core moved to work-register on 2026-12-08.
- **Check.** Every open finding and issue has a placement or a closing reason; the lead's list, the brief and the roadmap page are generated from the register; a move the policy forbids is refused by items.py and flagged by the hourly check.
- **Fixes.** Software Factory 2
- **Depends on.** The register of work: one event log, and every reviewer writing to it
- **Docs.** [factory-backlog.md](docs/plans/factory-backlog.md)

**5. The product manager at work** · `product-manager` · journey improvement · needed within 3 months (by 2027-03-07) · S
- **What is built.** The agent is added to the Software Factory. It keeps this roadmap true: it places every new issue, checks each status against the commits, prepares the order for the sponsor's decision without ever presenting a proposal as decided, reviews the flagship missions' journeys with the sponsor, one mission at a time, and keeps them current from what users and missions report, and refines a chosen deliverable's requirements with the developer. It writes nothing to the repository or to GitHub; the sponsor and the developer publish its version.
- **Why.** The roadmap is kept by hand and drifts: image generation was still listed as next weeks after it shipped.
- **Why here.** The lead picks from the product manager's order, so the product manager comes first. It needs nothing new in the platform, and watching it work will show how the lead should reason.
- **Check.** The roadmap in the mission passes its check with every open issue placed; the sponsor receives its first review.
- **Fixes.** Software Factory 2 · Software Factory 4
- **Depends on.** The developer's mail address, One register of work, one ordered list
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)
- **Notes.** The agent is designed (config/teams/software-factory.yaml); this is its launch.

**6. Supervisor's view of the team** · `supervisor-view` · enabler · needed within 3 months (by 2027-03-07) · M
- **What is built.** Tools that let an agent read the objectives, measures, tasks, spend and mental maps of the agents that report to it, and only those. A platform skill, `supervision`, for both sides. The configuration refuses supervisor loops.
- **Why.** An agent sees only its own objectives and tasks. Reading another agent's is the mission copilot's alone, so no agent can manage a team.
- **Why here.** The sponsor decided on 2026-12-05 that the development lead is not launched without it. It then serves every team with a lead.
- **Invariants.** `agent.no-teammate-control`
- **Check.** On meteo, the pedagogue reads the editor's tasks and spend; an agent with no reports is refused; a team where A supervises B and B supervises A does not load.
- **Fixes.** Meteorology textbook 9 · Houseplant Grand Hotel 1 · Software Factory 2 · Software Factory 3
- **Issues.** [#95](https://github.com/arnadu/magi_v3/issues/95) [CST-4] Team config allows supervisor cycles and self-supervision, causing endless supervisor mail ping-pong
- **Notes.** The invariant says a supervisor works with its reports 'through the mailbox only'. Reading their records is new, so the catalog needs a change, proposed with the work.

**7. The development lead at work** · `development-lead` · journey improvement · needed within 3 months (by 2027-03-07) · S
- **What is built.** The agent is added to the Software Factory. It picks the one item the developer works on next, weighing the roadmap's next deliverable against the reviewers' findings by the sponsor's four concerns. It manages the reviewers: it meets them, reviews their results against their cost, and gives them work. It touches base with the sponsor on what was achieved, the issues, the spend and the direction.
- **Why.** Today the sponsor does this by hand, from many reports.
- **Why here.** It is the last step of the Software Factory's triage, and every later deliverable is picked through it.
- **Check.** The pick file names one item with its reasons; the daily brief shows it; the sponsor receives the first touch-base.
- **Fixes.** Software Factory 2 · Software Factory 1 · Software Factory 3
- **Depends on.** The developer's mail address, The product manager at work, Supervisor's view of the team, One register of work, one ordered list
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)
- **Notes.** Designed; this is its launch.

### Sprint 28h: Spend first, then the live missions' pains and operational hardening needed within three months

**8. Browsing goes through the gate** · `browsing-through-gate` · bug fix · needed within 3 months (by 2027-03-07) · S or M
- **What is built.** The browsing library's own model calls reach the gate: either they are routed through a local proxy that passes them to it (M), or each BrowseWeb call is charged a flat estimated cost (S). The gate's design note chooses.
- **Why.** The browsing library makes its own model calls, which are neither recorded nor counted, so the spend cap does not see them.
- **Why here.** It is the last model call outside the gate.
- **Invariants.** `llm-call.recorded`, `llm-call.cost-counted`
- **Harm so far.** Measured 2026-12-06: 39 direct BrowseWeb calls since July (Gold Digest 28, meteo 6, AI News Digest 5), plus an unknown number inside 708 Research runs, on the cheap vision model: probably a few dollars. No further analysis planned.
- **Refactoring expected.** None beyond the gate.
- **Check.** One BrowseWeb call adds its cost to the ledger and counts against the agent's cap.
- **Fixes.** Gold trader (Gold Digest) 5
- **Depends on.** One gate for every model call
- **Issues.** [#77](https://github.com/arnadu/magi_v3/issues/77) BrowseWeb (Stagehand) LLM calls are not metered — no usage surface found in Stagehand v3 agent()
- **Notes.** High in principle, low by the harm seen.

**9. Sub-agents' transcripts in the cockpit** · `sub-agent-transcripts` · journey improvement · needed within 3 months (by 2027-03-07) · M
- **What is built.** The cockpit shows the transcript of every sub-agent run (Investigate, Research, the image sub-agent), whether started from a turn or from a job, and opens the model call behind each step: model, tokens, cost, request and response.
- **Why.** The sponsor cannot judge the Software Factory's review pipeline, or see what an Investigate run did and cost, without it.
- **Why here.** The sponsor asked for it in this sprint (2026-12-06). It follows the gate because it reads the same call records.
- **Check.** From a turn that ran Investigate, the cockpit opens the sub-agent's transcript and one of its model calls.
- **Fixes.** Software Factory 8
- **Depends on.** One gate for every model call
- **Issues.** [#118](https://github.com/arnadu/magi_v3/issues/118) Cockpit: every sub-agent's transcript, down to each LLM call
- **Notes.** Some refactoring possible.

**10. Spend across missions on one page** · `spend-across-missions` · journey improvement · needed within 3 months (by 2027-03-07) · to scope
- **What is built.** The operator sees, for each of their missions, what was spent against its cap, on one page. To scope: what the mission list already shows.
- **Why.** The operator cannot see spend across missions, and the copilots cannot explore it.
- **Why here.** After the gate, so that the page reads the one ledger.
- **Check.** To write once scoped.
- **Fixes.** Gold trader (Gold Digest) 5 · Software Factory 5
- **Depends on.** One gate for every model call

**11. The gold team's methodology is held in its instructions** · `gold-methodology-held` · mission · needed within 3 months (by 2027-03-07) · S to M
- **What is built.** For the analyst and the trader: the methodology becomes a checklist they apply to every brief and every position, kept in a protected region of their mental maps, restated in their objectives with a measure (the share of briefs that weigh every factor), and given as the done-when of their weekly tasks. Each brief and each position ends with the checklist, factor by factor.
- **Why.** Both agents drifted from their agreed methodology several times, weighing only part of the factors or of the market information, and the sponsor had to re-direct them by hand. The sponsor attributes it to the prompts, objectives, tasks and mental maps.
- **Why here.** Moved from 28i into 28h on 2026-12-07: a live mission is hurt now and the fix is small; in 28i it would have landed a month late. Before: The sponsor's decision of 2026-12-06: cheap, on the mission's configuration only, and it acts on a drift the sponsor sees now. Its lessons go into the agent-design skill before the platform's drift detection is designed.
- **Check.** For four weeks, every brief and every position on Gold Digest ends with the methodology's checklist, factor by factor, and the sponsor has not had to re-direct the team.
- **Fixes.** Gold trader (Gold Digest) 4
- **Notes.** Work on the mission's configuration, not the platform. Its lessons belong in the agent-design skill, so every mission gains from them.

**12. Edit one objective without rewriting the tree** · `edit-one-objective` · improvement · needed within 3 months (by 2027-03-07) · S to M
- **What is built.** An EditObjective tool changes one objective's fields, and EditObjectiveTree reports what changed besides what was asked.
- **Why.** Changing one field means sending the whole objectives tree back, and a model retyping it drifts: it has corrupted the Software Factory's objectives twice.
- **Why here.** Moved from 28i into 28h on 2026-12-07: small, needed within three months, and the copilot's other fixes for the gold team rely on it. Before: The sponsor's decision of 2026-12-07: the copilots must edit objectives reliably for the agents' discipline (objectives with measures) to hold.
- **Check.** A copilot changes one KPI's target with one call; nothing else in the tree changes, and the tool reports what changed.
- **Otherwise for.** Instructions that hold rest on objectives with measures, which copilots must be able to edit safely.

**13. Email alerts to the operator** · `email-alerts` · journey improvement · needed within 3 months (by 2027-03-07) · M
- **What is built.** The quick win only: the platform, and agents, can send an email to the operator's registered address when a mission needs them (in error, at its cap, a failed job). The broader experience is the deliverable 'The operator beyond the browser'.
- **Why.** In August 2026, Gold Digest lost 5 days at its spend cap before the operator noticed. Nothing reaches the operator outside the cockpit.
- **Why here.** The cheapest way to stop a silent outage.
- **Check.** Forcing a mission to its cap sends the email within minutes.
- **Fixes.** Gold trader (Gold Digest) 3 · Software Factory 1
- **Notes.** A new outside service (email) and its secret.

**14. Job failures reach you** · `job-failures-reach-operator` · journey improvement · needed within 3 months (by 2027-03-07) · S to M
- **What is built.** A failed background job mails the agent that submitted it and shows in the cockpit.
- **Why.** A failed job leaves its status on the mission's volume: no mail, nothing in the cockpit.
- **Why here.** The Software Factory's work runs in jobs.
- **Check.** A job that exits non-zero produces the mail and a cockpit entry.
- **Fixes.** Software Factory 7
- **Issues.** [#3](https://github.com/arnadu/magi_v3/issues/3) Background job failures not surfaced to operator UI

**15. Browser sessions are limited** · `browser-sessions-limited` · bug fix · needed within 3 months (by 2027-03-07) · M
- **What is built.** A cap on concurrent browsers per machine; every browser is closed, leftovers included.
- **Why.** Each browsing agent starts its own browser, and some browser processes are left behind.
- **Why here.** It took a mission down.
- **Harm so far.** One mission down on 2026-11-12: about 64 browser processes on a 1 GB machine.
- **Refactoring expected.** None expected.
- **Check.** Eight agents browsing at once never exceed the cap; no browser process survives its session.
- **Fixes.** AI News Digest 2
- **Issues.** [#105](https://github.com/arnadu/magi_v3/issues/105) Limit concurrent browser sessions per mission machine and always close them
- **Notes.** It took a mission down once.

**16. Mission status is always true** · `mission-status-true` · bug fix · needed within 3 months (by 2027-03-07) · M
- **What is built.** The status is checked against the machine on a timer, and an unplanned stop shows as an error, not as suspended.
- **Why.** The status is corrected only when someone opens the mission, and an unplanned stop shows as suspended.
- **Why here.** Every other alert depends on a true status.
- **Invariants.** `mission.status-follows-machine`
- **Harm so far.** The Software Factory and meteo have both shown a status that did not match their machine.
- **Refactoring expected.** None expected: the reconcile operation exists as a script.
- **Check.** Stopping a machine by hand turns the mission to 'error' within minutes, with nobody opening it.
- **Fixes.** Meteorology textbook 12 · Software Factory 7
- **Issues.** [#112](https://github.com/arnadu/magi_v3/issues/112) Mission status is only reconciled with the machine when someone opens the mission, and an unplanned stop shows as suspended

**17. No schedule is lost silently** · `no-schedule-lost` · bug fix · needed within 3 months (by 2027-03-07) · M to L
- **What is built.** A message counts as delivered only once it is in the mailbox; a missed or late run raises an anomaly.
- **Why.** A schedule can be marked delivered without reaching the mailbox, and a missed job run leaves no trace.
- **Why here.** Unattended missions rest on their schedules.
- **Invariants.** `message.wakes`
- **Harm so far.** A daily digest not delivered on 2026-11-14; the Software Factory's scan jobs skipped twice on 2026-11-17, with no anomaly.
- **Refactoring expected.** To assess: the delivery fixes of 1 to 4 December 2026 may have removed part of the cause; verify first.
- **Check.** Skipping a run by force produces an anomaly naming the schedule.
- **Fixes.** Gold trader (Gold Digest) 3 · Software Factory 7 · AI News Digest 4
- **Issues.** [#113](https://github.com/arnadu/magi_v3/issues/113) Scheduled message delivery gap: control plane marks "delivered" but message never reaches agent mailbox, [#115](https://github.com/arnadu/magi_v3/issues/115) Scheduled job runs lost silently; delivery tick late for all missions
- **Notes.** Also breaks the delivery operation's rule 'each occurrence delivered once'.

**18. A rehearsed database restore** · `restore-rehearsed` · improvement · needed within 6 months (by 2027-06-07) · S
- **What is built.** A written runbook with recovery targets, rehearsed once.
- **Why.** The cluster has backups, but no restore runbook, and no recovery time measured.
- **Why here.** Moved from 29 into 28h on 2026-12-07: a backup never restored is not known to work, the rehearsal is small, and in 29 it would have landed two months late. Before: The sponsor's decision of 2026-12-07: the household mission's path; a prerequisite for every mission with sensitive personal data.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Needed before paying tenants.
- **Issues.** [#70](https://github.com/arnadu/magi_v3/issues/70) Write and rehearse the MongoDB restore runbook (RTO/RPO) before onboarding paying tenants

### Sprint 28i: Agents that keep to their role, their method and their files, and drift that is seen

**19. The meteorology pedagogue leads and the editor engages** · `meteo-roles-held` · mission · needed within 6 months (by 2027-06-07) · S to M
- **What is built.** On the meteorology mission: the pedagogue's leading (leads at the end of each session, the course's next steps, history and techniques the pupil would not find alone) and the editor's priority (an engaging textbook, by the sponsor's editorial guidance, before fact-checking) restated as objectives with measures, recurring tasks and protected mental-map regions, by the pattern of roles-that-hold.
- **Why.** The pedagogue reacts instead of leading, and the editor fact-checks instead of making the textbook engaging, though their prompts say otherwise.
- **Why here.** Moved from 35 into 28i on 2026-12-07: it is the meteo instance of roles that hold, and in 35 it would have landed three months late. Before: The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Meteorology textbook 3 · Meteorology textbook 8

**20. Figures are checked for readability before anyone sees them** · `readable-figures` · improvement · needed within 6 months (by 2027-06-07) · S to M
- **What is built.** First, find the cause: replay a few of meteo's unreadable plots through InspectImage with the mission's vision model and with a stronger one. Then: a readability list for figures (labels, units, legend, font size, colours) in the platform skills agents use for plotting, and, if the model is the cause, a vision model able to judge figures for InspectImage.
- **Why.** The meteorology agents look at their plots (332 InspectImage calls) and still deliver some that are hard to read. The vision model is a small one, and nothing says what to check.
- **Why here.** Moved from 35 into 28i on 2026-12-07: needed within six months, and it is the same discipline as checking one's own work. Before: The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Meteorology textbook 6

**21. The data factory skill covers routine news and web collection** · `gathering-skill` · improvement · needed within 6 months (by 2027-06-07) · to assess
- **What is built.** The platform skill `data-factory` grows into the toolkit each mission uses to automate its own collection, inside the mission: adapters for feeds (RSS), arXiv, Hacker News and similar APIs; a scraping helper for sources with no API; deduplication; and a record of each source's reliability and failures, so an unreliable source (GDELT times out often) is noticed and replaced. Each mission still runs its own factory, isolated from the others.
- **Why.** Gold Digest and AI News Digest gather a lot of news and commentary every day, and each built its own collectors (AI News Digest's RSS, arXiv and Hacker News scripts; Gold Digest's commentary fetcher) because the skill has none. Both still lean on web research for routine reading, which costs more, is less reliable, and with browsing took AI News Digest's machine down.
- **Why here.** Moved from 35 into 28i on 2026-12-07: it is the platform half of automation first, needed within six months. Before: The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** AI News Digest 3 · Gold trader (Gold Digest) 6
- **Notes.** The sponsor, 2026-12-06: no platform-wide gathering service; each mission runs isolated, and the platform improves the skill. Not yet checked: both missions' daily collection schedules show as cancelled in the database, and their machines are suspended, so whether the pipelines run today is to verify.

**22. Instructions that hold: agents keep to their role and method over weeks** · `roles-that-hold` · improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** A pattern, written into the agent-design skill and the mission copilot's instructions, for making an agent's role and method hold over weeks: the role's few essential behaviours restated as objectives with a measure, as the done-when of recurring tasks, and in a protected region of the mental map; a self-check at the end of each work product; and the mission copilot checking the measures and correcting the drift. Drawn from the Gold Digest and meteorology cases, and applied to them.
- **Why.** On three missions agents drift from instructions they have: the gold analyst and trader from their methodology; the meteorology pedagogue, told to lead, reacts; the editor, told to put narrative first, fact-checks; agents gather by hand what scripts should collect. The prompts say the right thing and it does not hold.
- **Why here.** The sponsor's decision of 2026-12-06. It follows the gold team's methodology, which it generalises.
- **Check.** The pattern is in the agent-design skill and the mission copilot's instructions; on Gold Digest and meteo, the measures show the role's essential behaviours held for four weeks.
- **Fixes.** Meteorology textbook 3 · Meteorology textbook 8 · Gold trader (Gold Digest) 4
- **Notes.** The general form of gold-methodology-held (which comes first in sprint 28i and teaches it) and of automation-first; drift-detected is the platform's check on it.

**23. The copilots steer missions toward automation, at creation and through their lifetime** · `automation-first` · journey improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** The principle, written where agents and copilots act on it: routine work from known sources is automated (scheduled scripts, scraping where there is no API); web search is for finding new sources or for obtaining or verifying a specific fact. The control copilot designs a new mission around it (a collection pipeline from day one, and the agent who owns it); the mission copilot checks each agent's use of web tools against it through the mission's life and corrects the drift; the agent-design skill says how to write it into prompts, objectives, tasks, mental-map regions and mission skills. Applied first to Gold Digest and AI News Digest.
- **Why.** AI News Digest's agents first searched and browsed for news instead of building the pipeline they have now; the sponsor had to steer them. On Gold Digest the analyst ran 267 Research calls, 182 page fetches and 129 web searches; on AI News Digest the fact-checker 168 Research calls and 117 searches. Neither copilot steered the team toward automation.
- **Why here.** The sponsor's decision of 2026-12-06: with the gold team's methodology and instructions that hold, the agents' discipline is fixed together.
- **Check.** On Gold Digest and AI News Digest, for two weeks, routine reading comes from the factory and web tools are used for new sources and specific facts; the mission copilot reports any drift.
- **Fixes.** AI News Digest 1 · AI News Digest 3 · Gold trader (Gold Digest) 6
- **Notes.** Shares its cause with gold-methodology-held (instructions that do not hold over weeks) and drift-detected (nothing notices the drift). The data factory skill's new adapters (gathering-skill) complement it; it starts with the factory as it is.

**24. Agents keep their files organised, and the mission copilot holds them to it** · `files-kept-organised` · improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** Three parts. (1) A platform skill on keeping a workspace in order, with its essentials in every agent's system prompt: one purpose per folder; an index file per folder of work products (what each file is, its status); one current file per document, with its history in git (the shared folder is committed at every turn) rather than in draft copies; drafts and scratch work in the agent's own workdir, finished work in the shared folder; a mental-map region listing what the agent has produced. (2) Automation that detects disorder: a check, run on a schedule, that reports a folder where files accumulate, names that look like versions of one document (draft, v2, final), files no index mentions, or files untouched for long; reported to the mission copilot. (3) The mission copilot's instructions: act on those reports, ask the owner to tidy up, and check after.
- **Why.** On meteo, drafts piled up in one folder until the sponsor could not tell what was what, and the agents likely lose track of what they produced; the sponsor sees the same on Gold Digest and AI News Digest, among others. No platform skill or prompt says how to organise files.
- **Why here.** The sponsor's decision of 2026-12-06: disorder is seen on three flagships.
- **Check.** On meteo, Gold Digest and AI News Digest, every folder of work products has its index; the disorder check reports nothing for two weeks, or its reports were acted on.
- **Fixes.** Meteorology textbook 10 · Gold trader (Gold Digest) 7 · AI News Digest 6
- **Notes.** Fits the pattern of roles-that-hold: an instruction backed by a measure (the disorder check) and by the mission copilot. The check must stay inside each mission (missions run isolated). Its operation is new for the catalog, proposed with the work.

**25. Drift from an agent's role, method or objectives is detected** · `drift-detected` · journey improvement · needed within 6 months (by 2027-06-07) · M to L
- **What is built.** A mission can declare, for an agent, the methodology its work must follow. The mission copilot (or the agent's supervisor, with the supervisor's view of the team) checks the agent's work products against it on a schedule, and tells the operator when factors stop being weighed, with the evidence. It may take the form of an independent auditor agent, outside the mission's team, that checks missions for behaviour inconsistent with their objectives and reports to the operator (merged from 'An independent auditor agent', accepted risks A-006 to A-008).
- **Why.** On Gold Digest the mission copilot did not notice that the analyst and the trader had drifted from their methodology; the sponsor did, several times. Nothing in the platform compares an agent's work with what it agreed to do.
- **Why here.** Moved from 36 into 28i on 2026-12-07: the gold team's drift is a pain now, and detection belongs with the instructions that should prevent it; after the supervisor's view. Before: The sponsor's decision of 2026-12-07: watching agents and the platform, once the governance engine exists.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Gold trader (Gold Digest) 4
- **Depends on.** Supervisor's view of the team
- **Notes.** Merged with auditor-agent (the sponsor, 2026-12-07).

**26. Configuration changes while the mission runs** · `config-changes-while-running` · improvement · needed within 6 months (by 2027-06-07) · M to L
- **What is built.** The daemon reads an agent's configuration (prompt, tools, skills, model, limits) when its turn starts, not once at boot; the configuration route accepts those changes while the mission runs, and an edit to an agent's mental map waits until its turn ends. Changes to the roster (adding or removing an agent) still need a suspend: they create OS users, folders and access rights.
- **Why.** Every configuration change needs the mission suspended (PUT /api/missions/:id/config answers 409 otherwise): the daemon loads the configuration once at boot and hands that snapshot to 32 of its modules (models and prices, the spend cap, agents' OS users, the mailbox's roster, the job runner, the schedules, each turn). This is code debt: a decision made at boot from a copy, where the platform's rule is to read the stored truth at decision time. Changing how the Software Factory works means a suspend, a rewrite by script and a resume; a copilot that corrects an agent's drift waits for the same.
- **Why here.** The sponsor's decision of 2026-12-07: the copilots must be able to correct an agent's instructions while the mission runs, which 28i's other deliverables depend on.
- **Refactoring expected.** Yes: the boot-time snapshot is replaced by reads at decision time, module by module; the roster stays a boot-time decision.
- **Check.** Change an agent's prompt and a limit on a running mission: the agent's next turn uses them; a mental-map edit sent during a turn applies after it; adding an agent is refused until the mission is suspended.
- **Fixes.** Software Factory 3

**27. The mission copilot edits other agents' mental maps** · `copilot-edits-mental-maps` · improvement · needed within 6 months (by 2027-06-07) · S
- **What is built.** The mission copilot can edit a teammate's mental map, protected regions included.
- **Why.** Correcting an agent's mental map needs the operator.
- **Why here.** The sponsor's decision of 2026-12-06: the mission copilot needs it to correct an agent's drift, with the other deliverables on agents' discipline in this sprint.
- **Check.** The mission copilot changes a field in a teammate's protected mental-map region; the change is recorded with who made it.
- **Otherwise for.** An operator request.
- **Issues.** [#114](https://github.com/arnadu/magi_v3/issues/114) Mission copilot should be able to edit other agents' mental maps (including protected regions)

### Sprint 28j: Reliability remainder: the six-month hardening items

**28. Old conversation history is deleted** · `history-deleted` · improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** Messages already compacted are removed after a retention period.
- **Why.** Compaction only marks messages; nothing deletes them. On 2026-09-20 the collection held 302 MB of a 512 MB limit (to re-measure).
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Part of containing running costs.
- **Check.** The collection stops growing on a mission that compacts; the storage alert stays quiet.
- **Otherwise for.** The sponsor's concern about spend: the database bill, and a full database stops every mission.
- **Issues.** [#54](https://github.com/arnadu/magi_v3/issues/54) conversationMessages grows without bound and is now the main driver of Atlas storage
- **Notes.** Agents search old messages, so what may be deleted is a decision.

**29. The machine fits the team** · `machine-fits-team` · improvement · needed within 6 months (by 2027-06-07) · S
- **What is built.** Sizing guidance in the mission-design skill, and a check at draft time that warns when a browsing-heavy team gets the smallest machine.
- **Why.** Nothing tells the copilot or the operator that browsing-heavy teams need more memory.
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Cheap, and it prevents the incident of 2026-11-12 from recurring at creation.
- **Check.** A draft with three browsing agents on 1 GB shows a warning before launch.
- **Fixes.** AI News Digest 1
- **Issues.** [#106](https://github.com/arnadu/magi_v3/issues/106) Size the mission machine to the team: guidance and a draft-time check

**30. Database trouble is visible, and the daemon restarts** · `database-trouble-visible` · bug fix · needed within 6 months (by 2027-06-07) · S to M
- **What is built.** The cockpit shows 'reconnecting' while the database is unreachable; a daemon that cannot reach the database exits, so the machine restarts it.
- **Why.** The daemons retry silently, and a daemon can hang instead of exiting when the database is unreachable during a dispatch pass (audit RES-2).
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Small, with the other reliability fixes.
- **Harm so far.** None seen.
- **Refactoring expected.** None expected.
- **Check.** With the database cut off, the cockpit says so and the daemon restarts instead of hanging.
- **Otherwise for.** An audit finding on resilience.
- **Issues.** [#4](https://github.com/arnadu/magi_v3/issues/4) MongoDB Change Stream reconnect is silent — no operator indicator, [#88](https://github.com/arnadu/magi_v3/issues/88) [RES-2] Daemon can hang instead of exiting when MongoDB is unreachable during a dispatch pass

**31. Machine memory is watched** · `machine-memory-watched` · improvement · needed within 6 months (by 2027-06-07) · S to M
- **What is built.** The whole machine's free memory and pressure are sampled, with an alert.
- **Why.** Only the daemon's own memory is monitored; a machine can thrash with no alert.
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Two missions have run out of memory.
- **Check.** A machine short of memory raises the alert before it thrashes.
- **Fixes.** Gold trader (Gold Digest) 3 · AI News Digest 2
- **Issues.** [#104](https://github.com/arnadu/magi_v3/issues/104) Monitor the mission machine's memory and pressure, not only the daemon's RSS

**32. The control copilot recovers a mission** · `copilot-recovers-mission` · journey improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** For a mission in error, the control copilot diagnoses, then may run the known-good restore without waiting for a confirmation, within a recovery budget the platform counts.
- **Why.** A mission in error waits for the operator.
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: After the status is true, since it acts on the error status.
- **Check.** A mission in error comes back without the operator, or the operator gets the copilot's diagnosis.
- **Fixes.** Software Factory 7
- **Depends on.** Mission status is always true
- **Issues.** [#111](https://github.com/arnadu/magi_v3/issues/111) Control copilot: recover a mission in error on its own, within a recovery budget

**33. Upgrade records survive a crash** · `upgrade-records-survive` · bug fix · needed within 6 months (by 2027-06-07) · S to M
- **What is built.** Runtime records are corrected against the real machines on a timer, and an upgrade interrupted by a crash still expires.
- **Why.** The reconcile function is never called, and a crash between two writes can leave an upgraded, more expensive machine running with no end.
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Small, with the other reliability fixes.
- **Invariants.** `machine.upgrade-bounded`
- **Harm so far.** No occurrence seen.
- **Refactoring expected.** None expected.
- **Check.** A crash in the middle of an upgrade leaves no upgraded machine running without an end.
- **Otherwise for.** An audit finding on resilience, and the sponsor's concern about spend.
- **Issues.** [#89](https://github.com/arnadu/magi_v3/issues/89) [RES-4] reconcileSegments is never called: runtime segments are not corrected against live Fly state, [#90](https://github.com/arnadu/magi_v3/issues/90) [RES-5] Crash between resize recording and the final upgrade write leaves an upgraded machine running with no expiry

**34. Held schedules reported at the resume** · `held-schedules-reported` · improvement · needed within 6 months (by 2027-06-07) · S
- **What is built.** When a mission is resumed, an automated message tells the operator and the mission copilot which held schedules ran. For information only.
- **Why.** Since 2026-11-30 a suspend holds its schedules and runs them once at the resume, and nothing tells the operator which ones ran.
- **Why here.** Moved from 28h into 28j on 2026-12-07: needed within six months, after 28h's three-month items. Before: Nothing urgent: last in the sprint.
- **Check.** Resuming a mission with two held schedules produces one message naming both.
- **Otherwise for.** The sponsor's request of 2026-12-06.
- **Issues.** [#110](https://github.com/arnadu/magi_v3/issues/110) Tell the operator when a schedule wakes a suspended mission
- **Notes.** Issue #110 is to be reworded to say this (a GitHub write the sponsor confirms).

**35. Traceability: the code checked against the product catalog** · `traceability-remainder` · enabler · needed within 6 months (by 2027-06-07) · to assess · 🔄 in-progress
- **What is built.** T3: the trace's reports reach the reviewers and a run is measured against known answers. T4: ADR rules with what they govern and what enforces them, and dependency rules checked by dependency-cruiser.
- **Why.** Reviewers judged code against commit messages, not against what MAGI is meant to do.
- **Why here.** Moved from 30 into 28j on 2026-12-07, to keep sprint 30 to what is needed within a month or three. Before: In progress since sprint 30t; it feeds the catalog step of the Software Factory's journey.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Software Factory 4
- **Docs.** [0036-product-and-architecture-baselines.md](docs/adr/0036-product-and-architecture-baselines.md), [traceability.md](docs/practices/traceability.md)
- **Notes.** Was sprint 30t. T1 (every entry point declares its operation) and T2 (npm run trace) done 2026-11-16.

### Sprint 31: The governance engine, built on meteo, for the Software Factory's tollgates

**36. The decisions inbox** · `decisions-inbox` · journey improvement · needed within 6 months (by 2027-06-07) · M
- **What is built.** One list in the mission's cockpit of everything awaiting the operator, replacing the cards in chat.
- **Why.** Requests arrive as cards inside chats, in the control cockpit even when they concern a single mission.
- **Why here.** The first step of the governance engine: it works over today's pending actions.
- **Check.** A request from a mission's agent appears in that mission's inbox.
- **Fixes.** Meteorology textbook 11 · Software Factory 9 · Software Factory 2 · Software Factory 3 · Software Factory 4
- **Issues.** [#87](https://github.com/arnadu/magi_v3/issues/87) ProposeAction confirmations for mission-scoped actions should happen in the mission cockpit, not the control cockpit
- **Docs.** [software-factory-requirements.md#governance-engine-deliverable-e](docs/plans/software-factory-requirements.md#governance-engine-deliverable-e)

**37. Copilots ask before they pause, resume or cancel, and every change records who asked** · `copilots-ask-first` · bug fix · needed within 6 months (by 2027-06-07) · M
- **What is built.** A copilot's pause, resume or schedule cancellation becomes a request the operator confirms, and the caller's identity is recorded with every change.
- **Why.** The mission copilot can pause agents or change the spend cap on its own, and every pause and resume is recorded as 'operator' whoever asked.
- **Why here.** It uses the inbox.
- **Invariants.** `platform.changes-audited`
- **Harm so far.** None seen.
- **Refactoring expected.** None expected.
- **Check.** The mission copilot's pause creates a request; the record names the copilot, not 'operator'.
- **Otherwise for.** The sponsor's concern about architecture.
- **Depends on.** The decisions inbox
- **Findings.** F-026 (confirmation gates for pause, resume and schedule cancellation); CR-014 (every pause and resume is recorded as 'operator')

**38. Mission policy and stage gates (the tollgates)** · `stage-gates` · enabler · needed within 6 months (by 2027-06-07) · L
- **What is built.** A mission's policy file says which actions need whose approval and which stages work passes; the platform enforces it, routing each decision through the gates inside the team and on to the operator only where the policy says so. A mission without a policy behaves as today.
- **Why.** Nothing enforces that work passes a review or an approval before it moves on. The Software Factory needs formal tollgates before its agents may write to GitHub or act on production.
- **Why here.** The Software Factory is the reason: its agents may write to GitHub or touch production only through tollgates the sponsor controls. The gates are built and tried on meteo first, where stages already exist by convention and the agents govern themselves well (the sponsor, 2026-12-06), before the Software Factory relies on them.
- **Check.** On meteo, with a policy declared, a chapter cannot enter the `textbook` folder without the operator's recorded approval; the Software Factory's first tollgate uses the same policy engine.
- **Fixes.** Software Factory 9 · Software Factory 2 · Software Factory 4
- **Depends on.** The decisions inbox
- **Docs.** [software-factory-requirements.md#governance-engine-deliverable-e](docs/plans/software-factory-requirements.md#governance-engine-deliverable-e)

**39. Agents know their rules** · `agents-know-rules` · journey improvement · needed within 6 months (by 2027-06-07) · S
- **What is built.** A governance section in each agent's prompt and a managed region of its mental map say what it may do alone and what it must ask for.
- **Why.** Agents do not know which of their actions need approval.
- **Why here.** Follows the policy.
- **Check.** An agent asks for approval instead of trying and failing.
- **Fixes.** Software Factory 9 · Software Factory 2
- **Depends on.** Mission policy and stage gates (the tollgates)

**40. Committee decisions** · `committee-decisions` · journey improvement · needed within 12 months (by 2027-12-07) · M
- **What is built.** When several agents decide together: independent votes, dissent kept, and one brief for the operator.
- **Why.** A tollgate in the Software Factory may need several agents to decide together (for instance, the security architect and the code reviewer on a change before it reaches production), and a group decision among agents has no procedure.
- **Why here.** Last in the governance engine: it builds on the stage gates. The Software Factory is its reason; it may be tried on meteo, where the pedagogue and the editor already decide together.
- **Check.** Two the Software Factory agents vote on a tollgate independently; dissent is kept; the operator gets one brief with both views.
- **Fixes.** Software Factory 9 · Software Factory 2
- **Depends on.** Mission policy and stage gates (the tollgates)

**41. Budgets by objective and task, per day, week or month** · `budgets-by-objective` · improvement · needed within 6 months (by 2027-06-08) · M to L
- **What is built.** The operator sets daily, weekly or monthly budgets on objectives and tasks; a request to raise one goes up the chain of supervisors, each giving its opinion, before it reaches the operator's decisions inbox; the model-call gate refuses a call past the budget of the objective or task that pays for it; the cockpit shows spend against each. A platform capability for every mission. Built on what exists: each turn's cost is attributed to tasks and objectives (ADR-0019) and both carry a budgetUsd that agents see but nothing enforces.
- **Why.** Today the only limits are per turn, per agent's lifetime and per mission: none is per period, and none follows the work. The sponsor, 2026-12-08: tight caps per reviewer contain a runaway for now, but missions need budgets by objective or task, per period.
- **Why here.** In the governance sprint, after the stage gates and the decisions inbox (the sponsor, 2026-12-08): a budget increase goes through the chain of supervisors for a favourable opinion before it reaches the operator. After the model-call gate, its enforcement point.
- **Check.** A task with a daily budget stops its agent's calls for it once the day's spend reaches the budget, resumes the next day, and the cockpit shows the spend against the budget.
- **Fixes.** Software Factory 5
- **Depends on.** One gate for every model call, Mission policy and stage gates (the tollgates), The decisions inbox

### Sprint 34: Designing and launching a mission (an MVP priority)

**42. Editable templates, designed with the control copilot** · `editable-templates` · journey improvement · needed within 12 months (by 2027-12-08) · L
- **What is built.** Decision 6 of the catalog review (docs/plans/catalog-review.md, 2026-11-19): a template store; the operator or the control copilot creates a template blank, by cloning one, or from a running mission, and edits all of it (parameters, roster, objectives, each agent's prompt, tasks, mental map, tools and skills, copying skills from any template or mission); a launch asks only for a unique name and copies the template. Drafts disappear. The preset templates stay in the repository and are loaded into the store at installation. An ADR first, revising ADR-0021. The control copilot reads and edits all of a template, including what the operator changed by hand, so it can review a template before launch (it can write a draft's configuration today and cannot read it back). The control copilot guides the operator through the design, with a form-based view of the configuration beside the conversation (merged from 'Mission builder').
- **Why.** Designing a new mission is a key step of the user journey, and the MVP must support it (the sponsor, 2026-12-06). Building AI News Digest from scratch was difficult: templates are read-only files in the repository, changed only by a deploy, and preparation happens on a draft mission that cannot become a template, be cloned, or take skills from other missions. On Tutor, the operator edited the draft by hand and asked the copilot to review it before launch; the copilot had no way to read it (#47).
- **Why here.** After governance since 2026-12-08: the sponsor ranks governance higher. The sponsor's decision of 2026-12-07: designing and launching a mission is an MVP priority, so this sprint comes before the governance engine.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** AI News Digest 1 · Tutor 1
- **Issues.** [#47](https://github.com/arnadu/magi_v3/issues/47) Copilot cannot read draft mission config — no tool to inspect draft state before launch
- **Docs.** [catalog-review.md](docs/plans/catalog-review.md), [journeys.md](docs/product/journeys.md)
- **Notes.** Restated from 6 to 12 months on 2026-12-08, when the sponsor ranked governance above editable templates and sprint 31 moved before 34. Journeys J-02 (launch from a template) and J-21 (design a template with the control copilot) in the product catalog.

**43. Operator stories replayed as tests** · `operator-stories-as-tests` · enabler · needed within 12 months (by 2027-12-07) · L
- **What is built.** A test runner that plays an operator's story against the real copilots. The test stands in for the operator: it sends the request, confirms each card, and answers questions with scripted replies. At the end it checks the resulting state, never the wording, and measures friction (cards, operator messages, time). A scripted-model version runs on every push, the real-model version nightly. The same runner later measures research quality and scores the Software Factory's reviewers against known answers.
- **Why.** In November 2026 setting up a mission through the control copilot took about ten confirmations over five hours and left the mission with the wrong name. Every part worked alone; the failures were between the parts, where no test looks.
- **Why here.** The sponsor's decision of 2026-12-07: designing and launching a mission is an MVP priority, so this sprint comes before the governance engine.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** The sponsor's concern about code quality.
- **Issues.** [#45](https://github.com/arnadu/magi_v3/issues/45) Build a real evaluation harness (eval/) for research-quality/citation/agent-collaboration outcomes
- **Docs.** [scenario-test-harness.md](docs/plans/scenario-test-harness.md)
- **Notes.** About 7 days in 5 steps (its plan).

**44. Onboarding and a usage dashboard** · `onboarding-usage-dashboard` · journey improvement · needed within 12 months (by 2027-12-08) · to assess
- **What is built.** To be defined.
- **Why.** A new operator has no guided start, and no dashboard of their usage.
- **Why here.** The sponsor's decision of 2026-12-07: designing and launching a mission is an MVP priority, so this sprint comes before the governance engine.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (OPS-4); the journey step it serves is to identify.
- **Notes.** Restated from 6 to 12 months on 2026-12-08, when the sponsor ranked governance above editable templates and sprint 31 moved before 34. Scoped out of 28h on 2026-11-09.

**45. New models without hand-made entries (pi-ai 1.x)** · `new-models` · improvement · needed: to assess · to assess
- **What is built.** MAGI runs on pi-ai 1.x, or validates models against OpenRouter's live catalog.
- **Why.** Every model released since July is refused unless added to the platform by hand.
- **Why here.** The sponsor's decision of 2026-12-07: designing and launching a mission is an MVP priority, so this sprint comes before the governance engine.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (AGENT-4); the journey step it serves is to identify.

**46. Agents' private folders in the Files tab** · `private-folders-in-files` · improvement · needed within 12 months (by 2027-12-08) · S
- **What is built.** The Files tab shows each agent's private folder, read-only; the server already provides it.
- **Why.** The Files tab shows only the shared folder.
- **Why here.** Moved from 30 into 34 on 2026-12-07, with the other cockpit work, to keep sprint 30 short. Before: The sponsor's decision of 2026-12-07: small cockpit gaps, done with the current sprint.
- **Check.** The Files tab lists each agent's private folder, read-only, and opens a file in it.
- **Otherwise for.** An operator request.
- **Issues.** [#116](https://github.com/arnadu/magi_v3/issues/116) Mission cockpit Files tab cannot show agents' private folders
- **Notes.** Restated from 6 to 12 months on 2026-12-08, when the sponsor ranked governance above editable templates and sprint 31 moved before 34.

**47. A form to create a schedule** · `schedule-form` · improvement · needed within 12 months (by 2027-12-08) · S
- **What is built.** A form in the Schedule tab: recipients from the roster, subject, body, a one-off time or a cron.
- **Why.** The operator can create a schedule only through a copilot.
- **Why here.** Moved from 30 into 34 on 2026-12-07, with the other cockpit work, to keep sprint 30 short. Before: The sponsor's decision of 2026-12-07: small cockpit gaps, done with the current sprint.
- **Check.** The Schedule tab creates a one-off and a recurring schedule, validated as a copilot's would be.
- **Otherwise for.** An operator request (product decision Q-03).
- **Issues.** [#108](https://github.com/arnadu/magi_v3/issues/108) Cockpit: the operator cannot create a schedule by hand
- **Notes.** Restated from 6 to 12 months on 2026-12-08, when the sponsor ranked governance above editable templates and sprint 31 moved before 34.

### Sprint 32: The API gateway, built on Gold Digest

**48. Data sources through the gateway** · `gateway-data-sources` · enabler · needed within 12 months (by 2027-12-07) · L
- **What is built.** A gateway process under its own identity, a generic `ApiCall` tool, and one connector file per source. FRED first, then FMP and NewsAPI; the old proxies are removed.
- **Why.** Agents add open data sources to the data factory themselves, but a source behind a login or a paywall needs platform code: the daemon's credential handling is built per provider (FRED, FMP, NewsAPI). Giving agents protected resources is also a governance question, the same one the Software Factory raises before its agents may write to GitHub or touch production; so the gateway comes after the governance engine and uses its policies. Agents' programs also have no egress policy.
- **Why here.** Built on Gold Digest, whose data factory already uses the three keyed providers.
- **Check.** Gold Digest's data refresh runs with the per-provider code gone; adding a keyed source is a connector file, not code.
- **Fixes.** Household economist 5 · Household economist 7 · Software Factory 9 · Gold trader (Gold Digest) 6
- **Depends on.** Mission policy and stage gates (the tollgates)
- **Docs.** [software-factory-requirements.md#external-api-access-deliverable-g](docs/plans/software-factory-requirements.md#external-api-access-deliverable-g)
- **Notes.** Absorbs the earlier 'generic operator-managed secret registry'.

**49. Grants and an egress policy** · `grants-egress` · enabler · needed within 12 months (by 2027-12-07) · M to L
- **What is built.** Which agent may call which source, and which addresses agents' programs may reach, by policy (one engine with the stage gates).
- **Why.** Any agent program can reach any address on the internet.
- **Why here.** Follows the first source.
- **Check.** An agent without the grant is refused; a program calling an unlisted address is blocked.
- **Fixes.** Software Factory 9 · Household economist 7
- **Depends on.** Data sources through the gateway

**50. The documenter's pull requests** · `documenter-pull-requests` · journey improvement · needed within 12 months (by 2027-12-07) · M
- **What is built.** The documenter opens documentation pull requests through its own GitHub App, limited to documentation paths, never merging.
- **Why.** The documenter's fixes are diffs in reports, applied by hand.
- **Why here.** The gateway's first write to GitHub, behind the tollgates.
- **Check.** A documentation pull request appears, opened by the documenter.
- **Fixes.** Software Factory 10
- **Depends on.** Data sources through the gateway, Mission policy and stage gates (the tollgates)

**51. The credential broker** · `credential-broker` · enabler · needed within 12 months (by 2027-12-07) · L
- **What is built.** Short-lived credentials made per use, once something needs them (the Software Factory's GitHub App tokens, per-job model keys).
- **Why.** Long-lived keys are the only credentials.
- **Why here.** Last: it arrives when there is something to mint.
- **Check.** A job runs with a key that expires when it ends.
- **Fixes.** Household economist 7
- **Depends on.** Grants and an egress policy

### Sprint 33: The Software Factory on its own installation

**52. A read-only operations API** · `ops-api-read` · enabler · needed within 12 months (by 2027-12-07) · M
- **What is built.** Status, health, anomalies and logs of production, for the Software Factory's own service identity, separate from the admin key.
- **Why.** The Software Factory sees production only through the admin key.
- **Why here.** The Software Factory's first view of production.
- **Check.** The Software Factory reports on a production mission without the admin key.
- **Fixes.** Software Factory 9
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)

**53. GitHub read connector** · `github-read-connector` · enabler · needed within 12 months (by 2027-12-07) · M
- **What is built.** Issues and discussions read through the gateway.
- **Why.** Agents read issues through the public page.
- **Why here.** Reuses the gateway.
- **Check.** The product manager lists issues without the public page.
- **Fixes.** Software Factory 9
- **Depends on.** Data sources through the gateway

**54. The Software Factory's own installation** · `factory-installation` · journey improvement · needed within 12 months (by 2027-12-07) · S
- **What is built.** A separate deployment for the Software Factory, created like the beta environment, with community, planning and monitoring reports.
- **Why.** The Software Factory runs on the dev installation it reviews.
- **Why here.** Needs the two before it.
- **Check.** The Software Factory runs there and dev is free of it.
- **Fixes.** Software Factory 9
- **Depends on.** A read-only operations API, GitHub read connector, Old conversation history is deleted
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)

### Sprint 29: Missions with sensitive personal data

**55. Sensitive personal data protected: encrypted at rest, kept from the model providers** · `data-encrypted-at-rest` · enabler · needed within 12 months (by 2027-12-07) · L
- **What is built.** Application-level encryption of mission data, and LLM routing that limits provider retention.
- **Why.** A mission that handles sensitive personal data cannot run while the hosting and the database can read it and model providers may keep it. The household economist is the first such mission; the deliverable is a prerequisite for any mission with sensitive data. Fly and MongoDB can read mission data at rest.
- **Why here.** The sponsor's decision of 2026-12-07: the household mission's path; a prerequisite for every mission with sensitive personal data.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Household economist 6
- **Docs.** [0026-sensitive-data-encryption-direction.md](docs/adr/0026-sensitive-data-encryption-direction.md)
- **Notes.** Re-scoped 2026-11-09: under the single-tenant assumption the per-tenant credential half is no longer needed, and credential storage moves to the gateway's broker (GOV-2.3). The sponsor, 2026-12-06: broader than the household mission, a prerequisite for every mission with sensitive personal data. Needs a research pass first (ADR-0026).

**56. The household team grows** · `household-team` · mission · needed within 12 months (by 2027-12-07) · to scope
- **What is built.** Agents and skills for tax, long-term planning and investment monitoring, beside the steward's budgeting.
- **Why.** The household economist is one steward doing budgeting; the vision is a team advising on the whole household economy.
- **Why here.** The sponsor's decision of 2026-12-07: the household mission's path; a prerequisite for every mission with sensitive personal data.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Household economist 3 · Household economist 4 · Household economist 5
- **Depends on.** Sensitive personal data protected: encrypted at rest, kept from the model providers
- **Notes.** Depends on the platform's security: the user must be able to share sensitive financial data.

### Sprint 35: Science and rich work products

**57. Scientific illustrations for the textbook** · `scientific-illustrations` · journey improvement · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** Try image generation on a real case, the sequence of clouds as a mid-latitude front passes, and judge its scientific accuracy with the editor. Then, by the result: guidance in the `illustration` skill for scientific diagrams (what to specify, how to check the science), or an alternative for diagrams that must be exact (drawn as vector graphics by the data scientist).
- **Why.** The textbook needs drawings of atmospheric phenomena; image generation shipped in November 2026 and has not been tried for science.
- **Why here.** The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Fixes.** Meteorology textbook 7

**58. Interactive apps: what was left for later** · `apps-leftovers` · improvement · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** An outbound firewall for apps, a per-user loopback rule, and per-app memory limits.
- **Why.** Apps have no outbound firewall (Gradio's share, tunnels), an agent's own server outside the app range is reachable by its teammates, and apps have no memory limits.
- **Why here.** The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (AGENT-5); the journey step it serves is to identify.
- **Docs.** [0037-interactive-apps.md](docs/adr/0037-interactive-apps.md)

**59. Process documents past the automatic limit** · `process-more-documents` · improvement · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** A ProcessMore(artifactId) tool resumes past the limit.
- **Why.** Document processing stops at fixed limits: PDF pages beyond the vision cap, nested ZIPs, chart-only sheets.
- **Why here.** The sponsor's decision of 2026-12-07: the quality of what agents produce, for meteo, Gold Digest and AI News Digest.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (AGENT-6); the journey step it serves is to identify.

### Sprint 36: Oversight and security assurance

**60. Close the security gaps the catalog names** · `security-catalog-gaps` · bug fix · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** Each security catalog gap below is closed or its invariant changed by decision.
- **Why.** The code does not yet do what the catalog's security invariants say: the proxy forwards routes only copilots need, ownership has two homes, secrets are not redacted from records, anomaly text reaches the copilots unmarked, and the copilots' shells have no settled reach.
- **Why here.** The sponsor's decision of 2026-12-07: watching agents and the platform, once the governance engine exists.
- **Harm so far.** To assess per gap; see the catalog gaps.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (GOV-3); the journey step it serves is to identify.
- **Notes.** The development lead may pick any of them as a fix.

**61. Security testing and detection plan** · `security-testing-plan` · enabler · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** A test plan from appsec (configuration checks in CI, repository tests that try to defeat each guard, scripted probes run by the operator) and detections per trust boundary. Agents never probe live systems.
- **Why.** Guards are reviewed but not tested against attack, and few attacks would be detected.
- **Why here.** The sponsor's decision of 2026-12-07: watching agents and the platform, once the governance engine exists.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (GOV-5); the journey step it serves is to identify.
- **Docs.** [security-assurance-plan.md](docs/plans/security-assurance-plan.md)

**62. Fly access for the copilots and the Software Factory** · `fly-access-for-copilots` · enabler · needed within 12 months (by 2027-12-07) · to assess
- **What is built.** Read-only access scoped below that token, once tokens can be limited and approvals governed.
- **Why.** The copilots cannot see why a machine fails while Fly holds the evidence, but the only token reaches every tenant's machines and root shells.
- **Why here.** The sponsor's decision of 2026-12-07: watching agents and the platform, once the governance engine exists.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** Carried over from the first roadmap (GOV-6); the journey step it serves is to identify.

### Sprint 37: Users beyond the browser, and several users in one mission

**63. Connectors: users reach their missions through other channels than the browser** · `operator-beyond-browser` · journey improvement · needed within 12 months (by 2027-12-07) · L or more
- **What is built.** To design: connectors between a mission and the channels its users already use, so that they can follow and steer it without opening the cockpit. Candidates: email in both directions (a mission writes to its user, and the user's reply reaches the mission's mailbox), chat applications, a phone. Each connector says who the user is on that channel, what a mission may send, what the user may ask through it, and how a message from it is authenticated. The email alerts of sprint 28h are the first, one-way step.
- **Why.** Today the web cockpit is the only way to interact with a mission: a user who is not looking at it misses what the mission needs (Gold Digest lost 5 days at its spend cap in August 2026), and cannot answer it from where they are.
- **Why here.** The sponsor's decision of 2026-12-07: a sprint of its own, with several users in one mission and the phone layout.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** The sponsor's request of 2026-12-06 and 2026-12-07; the journeys' steps are to write.
- **Depends on.** Email alerts to the operator

**64. Several users in one mission** · `multi-user-missions` · journey improvement · needed within 12 months (by 2027-12-07) · L
- **What is built.** To design: more than one person works with the same mission. Every message carries who sent it, so agents know which user they answer and the record says who asked for what; the cockpit and the connectors show each user's own messages and the mission's. To decide with the sponsor: whether all users are equal, or some have permissions others do not (changing the configuration, raising the spend cap, approving a decision, only reading).
- **Why.** A mission has one owner today, and its messages say only 'user'. A team working together, or a sponsor and an operator sharing a mission, cannot be told apart, by the agents or in the record.
- **Why here.** The sponsor's decision of 2026-12-07: with the connectors, since both change who talks to a mission and through what.
- **Check.** To write when the sprint is planned in detail.
- **Otherwise for.** The sponsor's request of 2026-12-07; the journeys' steps are to write.
- **Notes.** Touches identity and authorisation (every route's owner check, the mailbox's sender, the copilots' identity, which is shared across users today), so it needs an ADR and a threat-model update. The governance engine's policies (sprint 31) are where per-user permissions would live.

**65. A phone layout for the cockpit** · `phone-layout` · improvement · needed within 12 months (by 2027-12-07) · M
- **What is built.** The cockpit's columns adapt to a phone's width.
- **Why.** The cockpit overflows at phone width.
- **Why here.** The sponsor's decision of 2026-12-07: with the other ways users reach their missions.
- **Check.** The cockpit's mission pages are usable at a phone's width, with no horizontal scrolling.
- **Otherwise for.** An operator request; may belong to 'The operator beyond the browser'.
- **Issues.** [#57](https://github.com/arnadu/magi_v3/issues/57) Cockpit has no responsive/mobile layout — sidebar+main columns overflow at phone width

### Sprint post-mvp: After the minimum viable product

**66. Finished missions are archived, and suspended ones hold no machine** · `missions-archived` · improvement · needed: after the MVP · M · ⏸ parked
- **What is built.** Finished missions can be archived, and suspended ones do not hold machines.
- **Why.** Each suspended mission parks a stopped machine that counts against the machine limit, and nothing archives finished missions.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** The sponsor's concern about spend.
- **Issues.** [#71](https://github.com/arnadu/magi_v3/issues/71) Mission archive path: DELETE /missions/:id stays disabled, nothing reclaims finished missions, [#76](https://github.com/arnadu/magi_v3/issues/76) Suspended missions each park a stopped Fly machine, which counts against the org machine limit
- **Why parked.** Deferred 2026-10-16.

**67. The Software Factory's later phases** · `factory-later-phases` · enabler · needed: after the MVP · to assess
- **What is built.** The production Ops API's action tier (A), mission rollout and rollback (F), GitHub release control (B), a staging installation (C) and an in-VM sandbox (D).
- **Why.** The Software Factory cannot act on production, release, or test changes in isolation.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** Carried over from the first roadmap (DEV-3); the journey step it serves is to identify.
- **Docs.** [software-factory-requirements.md](docs/plans/software-factory-requirements.md)

**68. Idle missions sleep** · `idle-missions-sleep` · improvement · needed: after the MVP · to assess
- **What is built.** The platform stops an idle mission's machine and wakes it for its schedules and mail.
- **Why.** Since ADR-0042 a suspend is the operator's hold and nothing wakes it, so a mission whose schedules must run stays running, and paid for, between them.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** Carried over from the first roadmap (SPEND-2); the journey step it serves is to identify.
- **Docs.** [0042-suspend-holds.md](docs/adr/0042-suspend-holds.md)
- **Notes.** Worth it once machine time between runs is a visible share of the bill.

**69. Agents recall by meaning** · `recall-by-meaning` · improvement · needed: after the MVP · to assess
- **What is built.** To be defined by an investigation: embeddings and a vector index, what to embed, the cost per message, and whether recall improves on agents' own past queries. A RAG facility over a mission's collected data later, when a mission runs out of context on it.
- **Why.** Agents search their past by keywords only.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** Carried over from the first roadmap (AGENT-3); the journey step it serves is to identify.

**70. Multi-tenant billing** · `multi-tenant-billing` · enabler · needed: after the MVP · to assess · ⏸ parked
- **What is built.** Per-user keys or usage-based billing, and tenant isolation beyond a shared key.
- **Why.** All missions run on the platform's own keys, with no billing.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** Carried over from the first roadmap (TENANT-3); the journey step it serves is to identify.
- **Why parked.** Post-MVP.

**71. Keep a mission's history when it is destroyed** · `keep-history-on-destroy` · improvement · needed: after the MVP · to assess · ⏸ parked
- **What is built.** The history is pushed to a remote or extracted before the volume is deleted.
- **Why.** Destroying a mission deletes its volume and its git history.
- **Why here.** The sponsor's decision of 2026-12-07: needed once the platform grows or has tenants, not to prove it.
- **Check.** To write when it is scheduled.
- **Otherwise for.** Carried over from the first roadmap (TENANT-4); the journey step it serves is to identify.
- **Why parked.** Post-MVP, if audit requirements arise.

### Not in a sprint yet (not prioritised)

## The issue inventory

| # | Title | Labels | Goes to |
|---|---|---|---|
| [#3](https://github.com/arnadu/magi_v3/issues/3) | Background job failures not surfaced to operator UI | enhancement, deferred | 14 Job failures reach you |
| [#4](https://github.com/arnadu/magi_v3/issues/4) | MongoDB Change Stream reconnect is silent — no operator indicator | enhancement, deferred | 30 Database trouble is visible, and the daemon restarts |
| [#31](https://github.com/arnadu/magi_v3/issues/31) | Recurring daemon unclean-restart crashes correlate with scheduled message triggers — possible OOM from concurrent agent wakeups | bug, mission-copilot, investigation-needed | the lead (bug) |
| [#44](https://github.com/arnadu/magi_v3/issues/44) | Define risk-weighted test coverage thresholds and gate CI | enhancement, deferred | the lead (quality) |
| [#45](https://github.com/arnadu/magi_v3/issues/45) | Build a real evaluation harness (eval/) for research-quality/citation/agent-collaboration outcomes | enhancement, deferred | 43 Operator stories replayed as tests |
| [#47](https://github.com/arnadu/magi_v3/issues/47) | Copilot cannot read draft mission config — no tool to inspect draft state before launch | enhancement, ux | 42 Editable templates, designed with the control copilot |
| [#54](https://github.com/arnadu/magi_v3/issues/54) | conversationMessages grows without bound and is now the main driver of Atlas storage | enhancement, deferred | 28 Old conversation history is deleted |
| [#57](https://github.com/arnadu/magi_v3/issues/57) | Cockpit has no responsive/mobile layout — sidebar+main columns overflow at phone width | ux | 65 A phone layout for the cockpit |
| [#62](https://github.com/arnadu/magi_v3/issues/62) | Live incident: meteo-textbook mission down after resume — mission.volumeId had drifted to a nonexistent volume | bug | the lead (bug) |
| [#65](https://github.com/arnadu/magi_v3/issues/65) | Quant agent tool executor intermittently fails with "Command was canceled" — specific to one agent's OS user | bug, mission-copilot, investigation-needed | the lead (bug) |
| [#66](https://github.com/arnadu/magi_v3/issues/66) | Reflection summaries re-enter the agent context as user-role messages | deferred, security | the lead (security) |
| [#67](https://github.com/arnadu/magi_v3/issues/67) | Per-mission monitor token has no expiry; rotation of MONITOR_SIGNING_KEY is the only revocation path | deferred, security | the lead (security) |
| [#68](https://github.com/arnadu/magi_v3/issues/68) | Major dependency upgrades deferred from the audit sprint: Express 5, firebase | enhancement, deferred | the lead (quality) |
| [#69](https://github.com/arnadu/magi_v3/issues/69) | data-factory Python: dedupe the three adapters, pin requirements, add pip-audit to CI | enhancement, deferred | the lead (quality) |
| [#70](https://github.com/arnadu/magi_v3/issues/70) | Write and rehearse the MongoDB restore runbook (RTO/RPO) before onboarding paying tenants | enhancement, deferred | 18 A rehearsed database restore |
| [#71](https://github.com/arnadu/magi_v3/issues/71) | Mission archive path: DELETE /missions/:id stays disabled, nothing reclaims finished missions | enhancement, deferred | 66 Finished missions are archived, and suspended ones hold no machine |
| [#72](https://github.com/arnadu/magi_v3/issues/72) | Seed golden defects to measure the whole-repo /sprint-audit's recall | enhancement, deferred | the lead (quality) |
| [#74](https://github.com/arnadu/magi_v3/issues/74) | Shared domain package instead of importing control-plane types from the agent-runtime-worker barrel | enhancement, deferred | the lead (quality) |
| [#75](https://github.com/arnadu/magi_v3/issues/75) | Tighten mission.id in the shared Zod schema once stored ids are verified to conform | deferred, security | the lead (security) |
| [#76](https://github.com/arnadu/magi_v3/issues/76) | Suspended missions each park a stopped Fly machine, which counts against the org machine limit | enhancement, deferred | 66 Finished missions are archived, and suspended ones hold no machine |
| [#77](https://github.com/arnadu/magi_v3/issues/77) | BrowseWeb (Stagehand) LLM calls are not metered — no usage surface found in Stagehand v3 agent() | deferred | 8 Browsing goes through the gate |
| [#78](https://github.com/arnadu/magi_v3/issues/78) | Supply-chain remainder (CR-06): npm prune --omit=dev in images, CI image scan, scope the CI Fly token below org level | deferred, security | the lead (security) |
| [#87](https://github.com/arnadu/magi_v3/issues/87) | ProposeAction confirmations for mission-scoped actions should happen in the mission cockpit, not the control cockpit | enhancement, ux | 36 The decisions inbox |
| [#88](https://github.com/arnadu/magi_v3/issues/88) | [RES-2] Daemon can hang instead of exiting when MongoDB is unreachable during a dispatch pass | bug, deferred | 30 Database trouble is visible, and the daemon restarts |
| [#89](https://github.com/arnadu/magi_v3/issues/89) | [RES-4] reconcileSegments is never called: runtime segments are not corrected against live Fly state | bug, deferred | 33 Upgrade records survive a crash |
| [#90](https://github.com/arnadu/magi_v3/issues/90) | [RES-5] Crash between resize recording and the final upgrade write leaves an upgraded machine running with no expiry | bug, deferred | 33 Upgrade records survive a crash |
| [#91](https://github.com/arnadu/magi_v3/issues/91) | [RES-8] Slow uploads time out at the proxy (30 s) while the daemon keeps processing; a retry pays twice | bug, deferred | the lead (bug) |
| [#92](https://github.com/arnadu/magi_v3/issues/92) | [SCH-2] Daily report's "chronic upgrade" flag fires every day after a single upgrade | bug, deferred | fixed, to close |
| [#93](https://github.com/arnadu/magi_v3/issues/93) | [SCH-3] Reflection LLM spend is missing from usage figures built from agentTurnStats | bug, deferred | 3 One gate for every model call |
| [#94](https://github.com/arnadu/magi_v3/issues/94) | [SCH-6] Copilot save_session_config can drop the daemon-managed #my-objectives mental-map section | bug, deferred | the lead (bug) |
| [#95](https://github.com/arnadu/magi_v3/issues/95) | [CST-4] Team config allows supervisor cycles and self-supervision, causing endless supervisor mail ping-pong | bug, deferred, config-validation | 6 Supervisor's view of the team |
| [#96](https://github.com/arnadu/magi_v3/issues/96) | Sprint-28f audit: remaining Low-severity findings (65) | deferred | the lead (quality) |
| [#97](https://github.com/arnadu/magi_v3/issues/97) | [ML1] Delete the legacy objectives-store migration once no mission still needs it | deferred | the lead (quality) |
| [#104](https://github.com/arnadu/magi_v3/issues/104) | Monitor the mission machine's memory and pressure, not only the daemon's RSS | bug | 31 Machine memory is watched |
| [#105](https://github.com/arnadu/magi_v3/issues/105) | Limit concurrent browser sessions per mission machine and always close them | bug | 15 Browser sessions are limited |
| [#106](https://github.com/arnadu/magi_v3/issues/106) | Size the mission machine to the team: guidance and a draft-time check | enhancement | 29 The machine fits the team |
| [#108](https://github.com/arnadu/magi_v3/issues/108) | Cockpit: the operator cannot create a schedule by hand | enhancement, ux | 47 A form to create a schedule |
| [#109](https://github.com/arnadu/magi_v3/issues/109) | A paused agent is resumed by any restart of its mission | bug | fixed, to close |
| [#110](https://github.com/arnadu/magi_v3/issues/110) | Tell the operator when a schedule wakes a suspended mission | enhancement | 34 Held schedules reported at the resume |
| [#111](https://github.com/arnadu/magi_v3/issues/111) | Control copilot: recover a mission in error on its own, within a recovery budget | enhancement | 32 The control copilot recovers a mission |
| [#112](https://github.com/arnadu/magi_v3/issues/112) | Mission status is only reconciled with the machine when someone opens the mission, and an unplanned stop shows as suspended | bug | 16 Mission status is always true |
| [#113](https://github.com/arnadu/magi_v3/issues/113) | Scheduled message delivery gap: control plane marks "delivered" but message never reaches agent mailbox | bug, mission-copilot | 17 No schedule is lost silently |
| [#114](https://github.com/arnadu/magi_v3/issues/114) | Mission copilot should be able to edit other agents' mental maps (including protected regions) | enhancement | 27 The mission copilot edits other agents' mental maps |
| [#115](https://github.com/arnadu/magi_v3/issues/115) | Scheduled job runs lost silently; delivery tick late for all missions | bug | 17 No schedule is lost silently |
| [#116](https://github.com/arnadu/magi_v3/issues/116) | Mission cockpit Files tab cannot show agents' private folders | enhancement, ux | 46 Agents' private folders in the Files tab |
| [#117](https://github.com/arnadu/magi_v3/issues/117) | load_reference() in review.py crashes on overlayfs when status.json is briefly absent during magi-task git-mirror update | bug, mission-copilot | fixed, to close |
| [#118](https://github.com/arnadu/magi_v3/issues/118) | Cockpit: every sub-agent's transcript, down to each LLM call | enhancement, ux | 9 Sub-agents' transcripts in the cockpit |
| [#119](https://github.com/arnadu/magi_v3/issues/119) | Cockpit: status pill doesn't update on resume (no optimistic update) | bug, ux | fixed, to close |
| [#120](https://github.com/arnadu/magi_v3/issues/120) | Limits panel: raising the ceiling of a budget-paused mission leaves it paused, with no hint why | ux | the lead (bug) |
| [#121](https://github.com/arnadu/magi_v3/issues/121) | An agent added to a running mission cannot use the shared folders that existed before it joined | bug | ✅ An agent added to a running mission can use the team's shared folders |

**Left to the lead.** Defects, security and code quality rather than product: the development lead weighs them with the findings register.

**Fixed, to close.** Fixed on main between 2026-12-02 and 12-04; closing them is a GitHub write the sponsor confirms.

## Backlog: catalog gaps

Where the code does not yet do what the approved catalog says ([operations.md](docs/product/operations.md)). The trace reports each one until it is fixed, unless the catalog marks it `planned`.

| Gap | Catalog | Deliverable | What is missing |
|---|---|---|---|
| Spend for the copilots | `spend.report` | Spend across missions on one page | The control copilot has no tool to see or explore a mission's spend; neither copilot receives regular cost reports. One cost calculation behind every figure. |
| Configuration and spend in view | `platform.config-in-view, platform.spend-in-view` | Spend across missions on one page | The operator sees and edits every parameter, the platform's safety bounds included, and sees every cost against its limit: first work-queue budgets in the mission config and a Work queues card, background-job spend as its own line. |
| Keep the status in step with the machine | `mission.reconcile (planned), invariant mission.status-follows-machine` | Mission status is always true | No timer reconciles a mission's stored status with its machine; only scripts/reconcile-mission-state.mjs, by hand. |
| Cockpit controls | `agent.pause, agent.resume, file.read, spend.report` | Agents' private folders in the Files tab | No cockpit control to pause or resume an agent, to view an agent's workdir, or to see spend across one's missions (GET /api/usage has no caller); GET /api/models and the monitor's GET /mailbox have no caller either. |
| Configuration changes while the mission runs | `mission.change-config, invariant mental-map.edit-between-turns` | Configuration changes while the mission runs | PUT /api/missions/:id/config refuses unless the mission is suspended. |
| Editable templates | `template.* (planned)` | Editable templates, designed with the control copilot | See the deliverable. |
| Narrow the proxy | `sec.authenticated, sec.authorized` | Close the security gaps the catalog names | The proxy forwards every monitor route to the mission's owner, including routes that exist only for the copilots' tools and the control plane. |
| One home for mission ownership | `sec.authorized` | Close the security gaps the catalog names | mission-resource-routes.ts keeps its own copy of userFilter (mission-scope.ts). |
| Secrets kept out of records | `sec.secrets-not-recorded` | Close the security gaps the catalog names | Nothing redacts secrets before logs, conversations or model-call records are written. |
| Untrusted text in the copilots' inboxes | `sec.untrusted-text-labelled` | Close the security gaps the catalog names | Anomaly text relayed to the copilots is not marked as data (AN1). |
| The copilots' shells | `agent.shell (CC and MC rules)` | Close the security gaps the catalog names | An ADR and a threat-model update on what each copilot's shell may reach, its identity and its credential, before any code (decision 7). |

## Questions for the sponsor

- **Q-3** (2026-12-05): Sprint 28c was closed 'except CR-05'. What is CR-05, and is it still open?
- **Q-4** (2026-12-05): The post-MVP 'interactive HTML preview in Files' looks done (HTML previews in sandboxed iframes, TB-20). Can it be dropped?
- **Q-5** (2026-12-05): Traceability T3: does the code queue's catalog briefing (2026-12-02) count as part of it, or is T3 still owed as written?
- **Q-6** (2026-12-05): Onboarding and the usage dashboard: still wanted, and for whom?
- **Q-7** (2026-12-06): Household economist, step 7: would the team read the user's accounts directly?
- **Q-8** (2026-12-06): The journeys' details (typical weeks, what goes wrong, what good looks like) are drafts: to correct with the sponsor, mission by mission.
- **Q-9** (2026-12-06): The deliverables in no sprint are not prioritised yet (the sponsor's decision of 2026-12-06 to defer): to place at a later review.
- **Q-10** (2026-12-06): Meteorology step 5: is Streamlit needed, beside notebooks and Gradio apps? It is not one of the kinds of app the platform serves.

## History

| Sprint | What it built |
|---|---|
| 0 | Architecture freeze: six ADRs |
| 1 | Inner loop, persistence, CLI |
| 2 | Multi-agent: team config, mailbox, orchestration |
| 3 | Web tools: FetchUrl, InspectImage, SearchWeb; artifacts |
| 4 | Identity and workspace: OS users, ACLs, subprocess isolation |
| 5 | Agent skills |
| 6 | Persistent daemon, scheduled messages |
| 7 | BrowseWeb |
| 8 | Equity research MVP (gold-digest) |
| 9 | Context management: compaction, reflection, call log |
| 10 | Research tool |
| 11 | Dashboard UX |
| 12 | Data factory: Tool API, background jobs |
| 13 | Hardening: threat model, findings tracker, quality gates |
| 14 | Cloud: Fly.io execution and control planes |
| 15 | Developer onboarding, CI quality gate |
| 16 | Model selection (OpenRouter), templates |
| 17 | Concurrent dispatcher |
| 18 | Dashboard UI rewrite |
| 19 | Control-plane copilot, confirmed actions |
| 20 | Control plane UX: config editor, home screen, quick launch |
| 21 | In-session context management |
| 22 | Copilot unification, per-agent tool lists |
| 23 | Authentication and multi-user |
| 24 | Budget hardening and alignment signals |
| 25 | File I/O and artifacts |
| 26a-c | Outcome-oriented cockpit: objectives, cost tracking, structured config |
| 27 | UI consolidation: the MVP milestone |
| 28a | Reliability fixes from live use |
| 28b | Mission preparation, and a separate beta installation |
| 28c | Security fixes CR-01 and CR-02, daemon decomposition (CR-05 left open) |
| 28d | Live-bug fixes: spend cap, crash handlers, dispatch gap |
| 28e | Critical security fixes: BrowseWeb SSRF, keys out of jobs |
| 28f | Third-party audit remediation |
| 28g | Resource management: temporary upgrades, resource oversight |
| between | Image generation (ADR-0035), interactive apps (ADR-0037), agents' Python environments, one spend limit per agent covering its jobs |

The original pre-implementation sprint plans, including rejected designs, are in [docs/discarded/sprint-plans.md](docs/discarded/sprint-plans.md).
