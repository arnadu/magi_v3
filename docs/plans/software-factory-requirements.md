# Software Factory — requirements

Status: **draft, under discussion** (started 2026-11-07). Roadmap: the Software Factory's journey
in [MAGI_V3_ROADMAP.md](../../MAGI_V3_ROADMAP.md).

Named MAGI DEV until 2026-12-07; renamed so that a model does not confuse the factory with the
MAGI it builds. Older documents (ADRs, the implementation history, the findings) keep the old
name. The running mission keeps its id, `magi-dev-1`.

## Goal

The picture of where this leads, station by station, with what exists today and who owns each
piece of automation: [the MAGI software factory](../software-factory.md).

A MAGI mission that runs the whole life-cycle of the MAGI platform: community, planning,
design, development, security, resilience and application support. The end state is an
autonomous mission; the user (the person or organization that owns the installation, called
the operator elsewhere in the repository) sets direction, budget and decision rights, and
approves what the policy says needs approval. It is also the flagship demonstration of MAGI for a software
audience.

Agent capability is not treated as the limiting factor. The work is in the controls (what each
agent may touch, for how long, who approves) and in the skills, team design and schedules that
make agents work well together. Quality is judged by results, as the user already judges
missions: tests first, CI as the gate, a reviewer that is not the author, approved releases.

## Assumptions

| # | Assumption | Consequence |
|---|---|---|
| A1 | **Mono-tenant.** One installation serves one organization (an enterprise or a family). It runs several teams and users, with no information-security boundary between them. | No per-tenant credential isolation (Sprint 29's CR-04 half), no cross-user privacy, no billing. The shared copilot OS identity (TB-15) becomes an accepted property. A multi-tenant SaaS later would reopen these. |
| A2 | Software Factory belongs to the same organization as the users' missions. | Support agents may read users' mission data. It still goes through an audited API, not raw database access: agents make mistakes, and mission content is untrusted text. |
| A3 | **Separate installations**, from phase 1. Software Factory runs on its own installation (its own Fly apps and database), not the production one. Phase 0 runs as an ordinary mission on the existing installation (see [Starting small](#starting-small-phase-0)). | Software Factory never holds a production deploy credential or database URI. A failure in either installation does not take down the other, and Software Factory can watch production from outside. |
| A4 | Code reaches production only through GitHub: Software Factory pushes, CI deploys. | Release control is mostly GitHub configuration: branch protection, required checks, a protected release environment. |
| A5 | Software Factory has one or more development and test environments, some inside its own VM, none sharing its database. | Three tiers: in-VM sandbox, staging installation, production. |
| A6 | At-rest encryption against the providers (Fly, Atlas) remains a separate goal (Sprint 29b). | Independent of Software Factory. |
| A7 | **The user sets direction and decides; agents configure and operate.** | Every capability is set up and maintained by agents (a manager agent, the copilot) under the governance engine; the user's part is decisions, plus confirmations an external service insists on (such as creating a GitHub App). |

## Topology

```
 Software Factory installation (own Fly apps, own DB)              GitHub                    Production installation
 ┌───────────────────────────────────┐   branches, PRs   ┌──────────────────┐ deploy ┌──────────────────────────┐
 │ Software Factory mission                  │ ────────────────▶ │ repo: protected  │──────▶ │ control plane + users'   │
 │  ├ in-VM sandbox (build, unit)    │                   │ main, required   │  (CI   │ missions                 │
 │  └ tools via proxies              │                   │ checks, release  │  holds │                          │
 │                                   │ ◀─── alerts ──────────────────────────────────│  Ops API: read tier +    │
 │                                   │ ──── ops calls ─────────────────────────────▶ │  approval-gated actions  │
 └───────────────────────────────────┘                   └────────┬─────────┘ token) └──────────────────────────┘
                                                                   │ deploy
                                                          ┌────────▼─────────┐
                                                          │ staging          │
                                                          │ installation     │
                                                          └──────────────────┘
```

## Platform deliverables

The objectives below reduce to eight platform capabilities. Everything else is mission
configuration (team, skills, schedules) that can be iterated without platform changes.

| # | Deliverable | Content | Existing base |
|---|---|---|---|
| A | **Production Ops API** | A service identity for Software Factory, separate from `CONTROL_API_KEY`, with short-lived tokens. A read tier with no approval: mission status and health, anomalies, logs (through the control plane), stats and spend, resource samples, a mission's files and transcripts. An action tier, each action under the governance engine (E): suspend, resume, rollout, rollback, fork a volume, raise a cap. Every call recorded in production's audit log. Production's hard anomalies and daily report reach Software Factory through the read tier, polled by Software Factory's gateway; a push to an authenticated inbound endpoint is the alternative if polling proves too slow. The single production interface for human support staff too. New trust boundary. Design direction: [Production access](#production-access-deliverable-a). | Missions API and copilot actions; anomaly relay; daily report |
| B | **GitHub release control** | A repository per mission. A GitHub App per role (author, reviewer, release) used only through G; agents never hold a token. A git proxy on loopback (a `PushBranch` tool first) that checks each pushed branch against the policy. GitHub rulesets: no direct push to `main`, a review from the reviewer App, the existing gates as required checks, merges through the merge queue, and a protected release environment whose required reviewer is the user at first. GitHub configuration declared, changed by agents through E, applied by the platform and drift-checked. Design: [Source control for project code](#source-control-for-project-code-deliverable-b). | GitHub proxy (issues only, one repo, `GITHUB_REPO`); CI gates |
| C | **Staging installation** | A full MAGI stack (control plane, missions app, database) that CI deploys release candidates to. Runs the full integration suite, OS-isolation tests included, and an end-to-end smoke test: launch a test mission, check it runs, resume it, roll it out. | `promote.sh --suffix` named environments |
| D | **In-VM sandbox** | Repository workspaces: a daemon-owned mirror, worktrees or shared-object clones per agent, shared package caches, disk quotas per agent. Build, lint, unit tests and lightweight integration tests against a local `mongod`, never Software Factory's own database. LLM calls from tests go through a Tool API proxy that speaks the provider API, metered against a test budget; no raw key in the sandbox. A cockpit dev server previewed through BrowseWeb, which needs a sanctioned exception to the loopback block. A bigger default machine shape. | Tool API metering for jobs (`createJobSpend`); machine shapes (28g) |
| E | **Governance engine** | Gates (tollgates) with deterministic triggers at platform chokepoints, typed decision forms with platform-computed facts, deciders assigned by policy with separation of duties, binding single-use approvals, stage enforcement on work items, and a governance section in every agent's prompt and mental map. Not specific to Software Factory: any mission can declare gates (a household-finance mission approving payments). Design direction: [Governance engine](#governance-engine-deliverable-e). | Copilot confirmation cards (`ProposeAction`); objectives store write validation; daemon-managed mental-map regions (`#my-objectives`); the `beforeLlmCall` gate; spend ceilings an agent cannot raise |
| F | **Mission rollout and rollback** | A deploy only changes the image for new machines; running missions pick it up on suspend and resume. Production needs a rollout action: canary mission first, health check, then the rest, with automatic rollback. Triggered through A. | In-place resume (#103) |
| G | **External API gateway** | The one way agents reach any external API: connector definitions, platform-held credentials, per-operation policy, approval-bound single-use capabilities, rate limits and budgets, audit, responses treated as untrusted, inbound events. Software Factory reaches A and GitHub (B) through it; so would any mission reaching a bank, a mailbox or a data provider. Design direction: [External API access](#external-api-access-deliverable-g). | Tool API proxies for FRED, FMP and NewsAPI (CR-04); GitHub proxy; `safe-http.ts`; LLM metering for jobs |
| H | **Egress policy for agent subprocesses** | An allow-list per mission or role for outbound network access from agents' `Bash` and jobs (for example the package registry; GitHub only through the git proxy). Today they can reach anything. Narrows exfiltration after a prompt injection in every mission, not only Software Factory. | BrowseWeb's egress-filtering proxy |

Rule for Software Factory's own installation: it runs the previous stable release and is upgraded only
after production has run a release cleanly for some days. The user, helped by an external coding
assistant, is the emergency fallback if Software Factory breaks itself.

## Production access (deliverable A)

**This is the industry's normal pattern, not an agent-specific design.** Mature online services
converge on three practices, whoever does application support:

1. **No standing access.** People sign in through the identity provider and receive credentials
   that last minutes or hours. Elevated roles need a request and an approval, and expire on their
   own. Long-lived personal keys and shared admin secrets are anti-patterns. Examples: AWS IAM
   Identity Center, Azure Privileged Identity Management, Teleport, HashiCorp Boundary, SSH
   certificates instead of keys.
2. **Predefined, audited actions instead of raw access.** Routine operations (restart, roll
   back, resize, rotate a key) are named runbook actions with typed parameters, permissions and an
   audit trail: Rundeck, AWS Systems Manager, internal admin tools, the deploy pipeline. A shell or
   database console on production is break-glass, logged and reviewed.
3. **Broad read access, narrow write access.** Dashboards, logs and traces are open to the
   support team; actions are not.

Service-to-service calls use workload identity instead of stored secrets. For example, GitHub
Actions proves its identity to a cloud provider with a short-lived OIDC token.

**The same mechanism serves human support staff and agents.** The Ops API is the single production
interface for both: people through the cockpit and CLI, Software Factory through G. The principles are
shared; the threats and the substitute for human judgement differ:

| | Human support staff | Agent |
|---|---|---|
| Who holds the credential | The person, on their own device, protected by MFA | The platform; the agent calls a proxied tool and never sees the token |
| Main threat | Phishing, a stolen laptop, mistakes under pressure | Prompt injection through what it reads (logs, users' mission data, community posts); mistakes at machine speed |
| Substitute for seniority | Role, seniority, on-call rota | The governance engine (E) and a track record |
| Unforeseen situations | Break-glass access, rarely used | Break-glass stays human, at least at first; the agent is limited to predefined actions |
| Volume | A few actions per incident | Possibly many: rate limits and per-action budgets |
| Accountability | The named person | The agent, its mission and the approver, recorded together |

Data read from production must never be able to authorize an action. Approval happens outside
anything the agent reads, which is why actions are predefined, typed and confirmed.

**Requirements:**
- **Identities.** People use their sign-in token (Firebase ID tokens already last an hour and
  refresh) plus a role. Software Factory uses a workload identity, ideally with no stored secret.
  Fly can issue OIDC tokens to machines, which would let production verify the caller is MAGI
  DEV's machine; to be confirmed.
- **Read tier.** A token of about an hour, renewed automatically.
- **Action tier.** An approval produces a single-use capability bound to one action and its
  parameters, valid for a few minutes. It cannot be reused, widened, or pointed at another
  mission. The same applies to a person requesting an elevated action.
- **Break-glass.** `CONTROL_API_KEY`, today a long-lived, all-powerful shared secret used for
  routine work, becomes break-glass only: kept, rarely used, every use alerted. Per-mission
  monitor tokens gain an expiry (#67).
- **One audit log.** Who acted (person, or agent and mission), who approved, what changed, the
  outcome.

### Effective configuration, readable by agents (added 2026-11-12)

In phase 0 the appsec agent could not tell whether an operator step (turning on CSP enforcement)
had been done: the documents said one thing, the deployment another, and only a person with
`flyctl` could look. Some of this is visible from outside (security headers, `/healthz`, TLS),
and the agents now probe it with `curl`. The rest needs the Ops API: A's read tier gains an
**effective-configuration** endpoint reporting each security-relevant setting's *state*, never
its value:
- CSP enforcing or report-only; the spend-cap ceiling and default cap; the template allowlist;
  the pinned mission image and when it was built;
- which secrets are set, and when each was last rotated (names and dates, never values);
- auth settings: session cookie flags, the admin key's presence, rate limits.

It turns "did the operator do it?" into a check an agent can run, feeds the release gate (G3)
and the appsec agent's drift checks, and gives the auditor agent something to compare the policy
against.

## External API access (deliverable G)

Production access is one case of a general need: agents calling APIs outside the platform with
a credential the agent must not hold, under rules the policy sets. The same need appears in
Software Factory (the production Ops API, GitHub, social channels, a status page), in research missions
(data providers, already proxied for FRED, FMP and NewsAPI after CR-04), and in personal
missions (a bank, a mailbox, a calendar). G is the one mechanism for all of them. It also
absorbs the post-MVP secret registry and the remaining CR-04 work, and replaces each proxy
being hand-built.

**Two sides.** A is a *server* MAGI builds in production. G is the *client* side in every
installation, used for A and for any third-party API. Software Factory calling production goes through
G on Software Factory's mission machine and arrives at A on the production installation.

**Two parts: the gateway on the mission machine, the broker on the control plane** (decided
2026-11-09). Missions stay self-contained, as in MAGI's original design, and root credentials
stay in one place:
- **The gateway** runs on each mission machine as its own process, under its own OS identity
  that neither the agents nor the daemon's sudo rule can reach. It does everything on the call
  path: connectors and the tools generated from them, the git proxy, the policy check (E), rate
  limits and budgets, audit, marking results untrusted. It is where the mission's egress policy
  (H) sends agents' traffic. It holds **short-lived credentials only**.
- **The credential broker** runs on the control plane and is the only reader of root
  credentials. It hands a mission's gateway a short-lived credential for an operation that
  mission's configuration allows, authenticating the gateway by the machine's own identity (Fly
  OIDC, to be confirmed) or a per-mission token like today's monitor token. It is off the call
  path: consulted only to issue or renew a credential.
- **Why not all central:** every external call would pass through the control plane, making it a
  dependency for all mission work; today running missions keep working while it is down or
  redeploying. **Why not all local:** root credentials would sit on every mission machine that
  needs them. The split is the common industry pattern: a local agent enforcing policy with
  temporary credentials from a central issuer (Vault Agent, SPIFFE/SPIRE, cloud instance
  credentials).
- **Static keys are the exception.** For a provider with no way to mint a short-lived
  credential, either the broker proxies that call centrally or the key sits in the gateway
  process: a per-connector choice recorded in the policy with its risk.
- **If the control plane is down,** calls continue until the gateway's current credentials
  expire (minutes to an hour). A fully compromised mission machine exposes its short-lived
  credentials for their remaining lifetime, never the keys that make them.
- **The control plane's role is therefore narrow:** the broker issues short-lived credentials,
  and the cockpit is where the user decides. Governance itself runs on the mission machine (see
  the governance engine's placement below).

**Few tools, data for the rest, skills for the know-how.** As a human engineer works with a few
general instruments (`curl`, a CLI), the provider's documentation and the team's runbooks, and is
limited by credentials and rules rather than by which buttons exist:

| Layer | What it is | How many |
|---|---|---|
| **Generic tools** (platform code) | One per kind of access: `ApiCall(connector, method, path, query, body)` for REST APIs; git through the git proxy; possibly a CLI route later | Two or three in total |
| **Connectors** (data) | Per provider: base URL, authentication, egress host, and an **operation catalogue** of method and path patterns, each marked read or action. Imported from the provider's OpenAPI description where one exists (GitHub, Fly's Machines API, the Atlas Admin API, OpenRouter) | One per provider |
| **Policy** (data) | Which agent may use which catalogue entries, on which targets, at which governance level, within which limits | Rows in the mission policy |
| **Skills** (know-how) | Which endpoints serve which task, worked examples, quirks, runbooks | As many as the work needs |
| **Credential adapters** in the broker (platform code) | How to mint a short-lived credential for each provider | About five |

Enforcement does not depend on the number of tools: the gateway matches every call against the
connector's catalogue and the policy, and refuses anything that matches no entry, so the generic
tool is not free-form where it matters. Request bodies are checked against the OpenAPI schemas.
Adding a provider means a connector, an adapter and skills; adding a task on an existing provider
is usually a skill, plus a policy line if it needs an operation not yet granted. Pseudo-code:
[Appendix: the gateway in pseudo-code](#appendix-the-gateway-in-pseudo-code).

**Real CLIs, where possible.** An agent can also use `flyctl`, the `atlas` CLI or `gh` as a human
would, with the CLI pointed at the gateway as its API endpoint and a placeholder token; the gateway
checks each request, swaps in the real credential and forwards it, as the git proxy does. This
needs each CLI to accept another API address over plain HTTP on the machine (otherwise the gateway
would have to intercept encrypted traffic), so it is checked per tool; `ApiCall` is the universal
route. A provider's MCP server can sit behind the gateway in the same way.

**A connector** is declared in configuration, never opened by an agent at run time:
- the endpoint and the egress rules (`safe-http.ts` pinning; no redirects outside the host);
- **the operation catalogue**: method and path patterns, each marked read or action, with body
  schemas where available;
- **the credential**: which broker adapter mints it, and which path parameter it is narrowed to;
  the adapter handles the provider's credential type:
  - a static API key;
  - OAuth 2.0 with the user's consent (mail, calendar, a bank);
  - workload identity (OIDC);
  - a token minted per session.

Which agents may use which operations is in the mission policy, not in the connector.

**The gateway does, for every call:**
1. **Custody.** It holds a short-lived credential from the broker, renews it, and attaches it to
   the request. Agents and their subprocesses never see it.
2. **Identity.** It records the calling agent and mission.
3. **Policy.** It asks the governance engine (E) whether the operation is autonomous, notify-after or
   approve-first.
4. **Approval.** Approve-first operations wait for a confirmation that yields a single-use
   capability bound to the parameters.
5. **Limits.** Rate limits and a budget per connector, operation and agent, including money
   for paid APIs.
6. **Audit.** Request, parameters, approver, outcome, and the response size or digest.
7. **Untrusted response.** The response is wrapped as untrusted content before it reaches the
   agent, and is size-capped.

**MCP.** Connectors can be MCP servers: the industry's standard way to expose tools to agents,
and many APIs already ship one. MCP standardises the tool interface but not custody, policy,
approval or audit. G is the layer that wraps an MCP server so agents can use it safely.

**Each provider has its own privilege model**, and a connector uses the narrowest, shortest-lived
credential the provider supports. To be confirmed per provider; what each is understood to offer:

| Provider | Scoped or short-lived credentials | Typical Software Factory uses |
|---|---|---|
| GitHub | An App per role; installation tokens last an hour; fine-grained repository permissions | Branches, pull requests, reviews, releases, issues |
| MongoDB Atlas | Service accounts with OAuth tokens; project roles (read-only through owner); temporary database users with an expiry date; access lists per key | Backups and restores, usage and alerts, temporary read access for diagnosis, staging databases |
| Fly.io | Tokens scoped to an app or an organization, with an expiry; deploy-only and read-only kinds | Staging installations, logs, capacity and quota checks; production changes go through A |
| OpenRouter | A provisioning key that creates and manages API keys, each with its own credit limit | Keys with a budget per environment or test run; credit monitoring |
| Firebase / Google Cloud | Service accounts with IAM roles; short-lived tokens by impersonation | User administration for the cockpit; staging projects |

**Two routes into production.** Operations on the product (a mission's status, a resume, a
rollout) go through the production Ops API (A), whose control plane already holds the provider
credentials. A connector straight to a provider (G) is for what the product does not expose:
infrastructure administration, backups and restores, quotas, costs, and building staging
environments. The first route is preferred whenever both exist.

**Inbound events.** Connectors can also receive: GitHub webhooks, Atlas alerts, Fly machine
events. G verifies each event's signature and delivers it to the mission as a mailbox wake-up.

### Secrets management

**How organizations do it with human staff.** Three generations, all still seen:
1. **Credentials handed to people**, kept in `~/.aws/credentials`, `.env` files or a shared
   password vault. The source of most credential leaks: keys committed to git, stolen laptops,
   keys that outlive a departure, no record of who used what.
2. **A secrets manager with injection.** Secrets live in a central store (HashiCorp Vault, AWS
   Secrets Manager, Google Secret Manager, Azure Key Vault, Doppler, Infisical, 1Password) that
   encrypts them, controls who reads each one, logs every read, keeps versions and rotates them.
   A wrapper injects a secret into one command for its lifetime (`doppler run`, `op run`,
   `vault exec`, `aws-vault exec`): never on disk, but visible to the command and to whoever can
   inspect it.
3. **Identity first, secrets as the exception** (current best practice):
   - people hold no long-lived keys; they sign in once (single sign-on with MFA) and tools
     obtain short-lived credentials from that identity (`aws sso login`, `gcloud auth login`,
     `gh auth login`, the Atlas CLI's login); elevated access is requested and expires;
   - **dynamic secrets**: the manager creates a credential on demand and destroys it afterwards
     (Vault's database engine creates a temporary database user per request);
   - **access proxies** (Teleport, StrongDM, Boundary) inject the credential into the connection,
     so the person never sees it;
   - the remaining long-lived secrets are the keys that make keys (a provider's admin or
     provisioning key) and break-glass credentials: kept in the manager, rotated, read only by
     the systems that mint short-lived credentials.

Two problems every design answers: **secret zero** (what lets a process read the secrets manager;
the modern answer is workload identity, a signed token proving which machine is calling) and the
**lifecycle** (an inventory of every secret, rotation, and revocation as the first step of any
incident).

**Transposed to agents: stricter than generation 2.** Agents never receive a secret, not even
injected into a command they control: an agent can inspect its own processes, and an injected
instruction can ask it to print its environment.

| Layer | Human practice | MAGI |
|---|---|---|
| Root credentials (Atlas admin, Fly organization, OpenRouter provisioning, GitHub App private keys, a Google service account) | In the secrets manager, read only by the minting systems | In a secrets store read only by the credential broker on the control plane. Never on a mission machine |
| Per-use credentials | Dynamic, short-lived | Minted per call or session where the provider allows: GitHub App tokens (1 h), Atlas service-account tokens and temporary database users, Fly tokens with an expiry, OpenRouter keys created with a credit limit for one task and deleted afterwards, Google tokens by impersonation |
| Delivery | Proxy injection, or injection into one command | **Proxy injection by default**: G's connectors for API calls, the git proxy for git. **Catalogue commands** where a CLI is unavoidable (`flyctl`, `atlas`, `firebase`): the platform runs a predefined command under its own OS identity with the credential injected, and returns the output marked untrusted; the agent chooses the command and its parameters, never the environment |
| Secret zero | Workload identity | The control plane proves its identity to the store by workload identity, if Fly's machine OIDC tokens work with the chosen store (to be confirmed); otherwise one bootstrap secret, as today's Fly secrets |
| People | Single sign-on and short-lived logins; break-glass in a password manager | The user and any human staff use their own provider logins, never a shared key. The break-glass `CONTROL_API_KEY` sits in a password manager, not a file |
| Lifecycle | Inventory, rotation, revocation | A secrets inventory kept by the platform; rotation and revocation are governed operations run by an operations agent through E; the appsec agent reviews the inventory |

**Egress policy (H) complements, not replaces, this.** A leaked key works from anywhere, so the
first defence is that agents never hold one. H narrows what an injected instruction can send out
and forces traffic through the gateway and git proxy, where policy and audit apply.

**Where MAGI stands.** The data-provider keys (FRED, FMP, NewsAPI) already follow proxy
injection: background jobs call the Tool API, which adds the key (CR-04). The gap: every mission
daemon receives the cluster-wide `MONGODB_URI` and LLM keys in its environment, and the control
plane's root credentials are Fly secrets in environment variables. Under the mono-tenant
assumption this is no longer a cross-tenant problem, but it is the blast radius if an agent
escapes to the daemon.

**Direction:**
1. **Start with Fly secrets; move to a managed store when needed, never build one.** Today the
   control plane's keys are Fly secrets: encrypted by Fly and injected only into the control
   plane machine. The broker starts by reading its root keys the same way, so no new service is
   needed at first. A managed store (Google Secret Manager, in the Google Cloud project Firebase
   already gives MAGI; or Infisical, open source and self-hostable) adds rotation, versions and a
   log of every read, when those become needed. Building a store is not on the table:
   encryption, access policy, audit, versions and rotation are what a managed store already
   does.
2. **The broker runs in the control plane** (or a small service beside it), so root credentials
   never reach mission machines; each mission's gateway asks it for short-lived credentials and
   makes the calls itself (see "Two parts" above).
3. **Dynamic credentials per provider**, as far as each allows; a provider with only static keys
   keeps its key in the store, used only by the proxy.

With a managed store, Sprint 29b's at-rest encryption is no longer needed for credentials; it
reduces to encrypting mission data.

### Authentication: who is calling (added 2026-11-09)

Cedar answers *may this principal do this?*; it takes the principal as given. Every decision is
therefore only as good as the authentication that names the principal. Each point where a
principal is named:

| Point | Question | Answer |
|---|---|---|
| Gateway → provider | How does the provider know it is MAGI? | Short-lived credentials minted by the broker (above); agents and the gateway never hold root keys |
| Gateway → broker | Which mission's gateway is asking? | The machine's own identity: Fly machine OIDC if it works (open question), otherwise a per-mission signed key, as the monitor token is today |
| **Agent → gateway** | Which agent made this `ApiCall`, including from a background job or a script? | **The OS identity already enforced.** The gateway listens on Unix sockets, not TCP: one socket per agent, in a directory only that agent's OS user can enter, so being able to connect proves who you are, with no token to leak. (Peer credentials, `SO_PEERCRED`, would do the same but Node has no native access to them.) No bearer tokens on loopback: anything able to read a token becomes that agent |
| Agent → git proxy | Same question for git | Same mechanism: the proxy is part of the gateway |
| **Approvals** | Is "the committee approved this" or "the user said yes" real? | Enforcement accepts only a **decision record** in the governance store, matched to the request by id, with an authenticated decider. Text in the mailbox, a prompt or a file never counts, whoever it claims to come from. Platform invariant 5 |
| The user and human staff | Is this really the user deciding? | Firebase sign-in with MFA; the decisions inbox requires a recent sign-in for high-risk gates (step-up, see the decisions inbox) |
| **Commits** | Who wrote this commit? | The git proxy pushes with the role's GitHub App token, so each push is tied to an App identity. Later the proxy signs commits and a ruleset requires signed commits. An `Agent:` trailer helps readers but proves nothing |
| Revocation | Can a misbehaving agent be stopped now, not when a token expires? | Yes: credentials are short-lived and the gateway re-evaluates Cedar on every call, so disabling the agent in the policy cuts it off at its next call. A test case for G and E |

The approval row matters most: forging an approval, by prompt injection or a message that looks
like the user's, is the classic attack on an agent governance system, and it is defeated only if
the enforcement point never reads approvals from text.

## Governance engine (deliverable E)

### What human organizations already do

| Human organization | What it does | Transposed to MAGI |
|---|---|---|
| Policy manual | States which decisions need whose sign-off | A versioned policy file: gate definitions, triggers, forms, decider assignments, thresholds |
| Delegation-of-authority matrix | Who may decide what, by amount or kind | Decider assignment rules per gate, with escalation levels |
| Decision forms | Establish the facts that place a decision in the matrix, and present them in a format the decider knows | Typed forms per gate; facts computed by the platform, judgement supplied by the requester |
| Stage-gate (tollgate) process | Work cannot pass a stage without sign-off | Work items with stages; the transition through a gate needs a decision record |
| Change management (ITIL) | **Standard** changes pre-approved; **normal** changes reviewed by a change advisory board; **emergency** changes expedited, then reviewed | Autonomous (a pre-approved catalogue), approve-first (an agent committee or the user), emergency path with mandatory review afterwards |
| Change advisory board | A committee reviews significant changes | An agent committee with different roles, with or without the user |
| Segregation of duties | Whoever requests or performs cannot approve | Requester and decider are different agent identities, enforced |
| Delegation letter | Authority granted for a scope, an amount and a period | An authorization bound to a work item: paths, budget, expiry |
| Signature or stamp | Proof of approval | A decision record plus a single-use capability bound to the exact artefact version or parameters |
| Job description, training, code of conduct | People know the rules before they act | The governance section of each agent's system prompt and mental map |
| Internal audit | Checks after the fact that the rules were followed | The auditor agent, plus the user sampling agent-approved decisions |

### Where it runs

Governance runs where the action happens, not on the control plane:
- **The policy check** runs on the mission machine: in the gateway (external calls, through the
  daemon's check) and in the daemon (stage transitions in the objectives store, which it already
  validates).
- **The policy and the decision records** are data in the installation's database, like the
  rest of the mission's state.
- **The decisions inbox** is a cockpit view. A mission's Decisions tab is served through the
  cockpit's mission proxy, like every other mission tab; the cross-mission list reads the
  database, like the missions list.
- **Platform-level decisions** (launching a mission, changing a spend ceiling) are the exception
  and run on the control plane, as the control-plane copilot's actions do today.

### Policy language: Cedar (decided 2026-11-09)

The policy layer of both the governance engine (E) and the gateway (G) is written in **Cedar**;
a thin process layer of ordinary code runs around it. Connectors stay YAML: they describe
providers, they are not policy.

**What Cedar is.** An open-source authorization language (Apache 2.0) released by AWS in 2023, the
engine behind Amazon Verified Permissions and AgentCore's checks on agent tool calls. It answers
one question: may this principal take this action on this resource, in this context? The core is
Rust; `cedar-wasm` runs it in Node.
- Policies are `permit` or `forbid`, over a principal, an action and a resource, with `when` and
  `unless` conditions on their attributes and on a request context.
- **Default deny**, and **`forbid` always overrides `permit`**.
- Entities have types, attributes and hierarchies (an agent in a role, an app in an
  environment). A **schema** declares them; policies are type-checked before they are accepted.
- **Annotations** (`@level("approve-first")`) are ignored by the decision but reported with the
  policies that produced it, so the application can read them.
- Evaluation is deterministic and well under a millisecond: no loops, no side effects.
- **Analysis.** A symbolic compiler, SymCC, turns policies into logic a solver checks; its
  correctness is formally verified in Lean. It answers: are two policy sets equivalent; does a
  new set allow anything the old did not (with a concrete example request); does a set always
  deny.

**What Cedar carries:**

| Element | In Cedar |
|---|---|
| Gateway grants (agent, operation, target) | `permit` over agents or roles, actions (connector operations), resources (apps, repositories, missions) |
| Hard rules ("production only through the Ops API") | `forbid` policies no grant can override |
| Governance levels | `@level(...)` annotations; the engine turns allow + approve-first + no decision into *pending* |
| Gate triggers | `forbid ... unless` a decision of that gate exists, annotated `@gate("G1")` so the engine knows which gate to open on refusal |
| Who may decide, delegated authority | `permit` on a `decide` action over decision requests, with conditions on the request's attributes |
| Separation of duties, recusal | `forbid` when the decider is the requester or among the artefact's authors |
| Committees | Entities: membership as hierarchy, attributes for quorum, decision rule, chair and time allowed |
| Stage gates | The objectives store asks Cedar on each stage change |
| Platform invariants | `forbid` policies, **proved** on every policy change by analysis (for example: the new set never lets anyone decide their own request) |
| Rules for policy changes | An action `policy:change`, with the analysis result in the context |
| Platform-computed facts | The request context: spend, approval ids, test results, area tags |

```cedar
// Everyday reads on staging run on their own.
@level("autonomous")
permit (
  principal == Agent::"sre",
  action in [Action::"fly:list-machines", Action::"fly:get-machine"],
  resource
) when { resource.app like "magi-staging-*" };

// Production is never changed through the Fly connector.
forbid (principal, action in Action::"fly:write", resource)
  when { resource.environment == "production" };

// G1: a work item may not move to "approved for build" without a G1 decision for it.
@gate("G1")
forbid (principal, action == Action::"work:move-to", resource)
  when { resource.toStage == "approved-for-build" }
  unless { context has decision && context.decision.gate == "G1"
           && context.decision.workItem == resource.id };

// The design committee decides G1, except for changes that create a new trust boundary.
permit (principal in Committee::"design", action == Action::"decide", resource is DecisionRequest)
  when { resource.gate == "G1" && !resource.createsTrustBoundary };

// The user can decide anything.
permit (principal == User::"owner", action == Action::"decide", resource is DecisionRequest);

// Invariant: nobody decides their own request, or one about an artefact they wrote.
forbid (principal, action == Action::"decide", resource is DecisionRequest)
  when { principal == resource.requester || resource.authors.contains(principal) };
```

**Classifying policy changes automatically.** "Who can change what" sends loosening changes to
the user. With analysis, the platform checks whether a proposed policy set allows any request the
current one does not: if it does, the change goes to the user's inbox with a concrete example of
what would newly be allowed; if not, it is an everyday change. Invariant 3 (the copilot cannot
loosen its own gates alone) becomes something the platform proves, not estimates.

**What stays in code: the process.** Cedar answers yes or no and keeps no state. A thin workflow
layer handles:
- decision requests: creation, routing to the deciders Cedar allows, amendment (which voids
  votes);
- committee procedure: independent written votes, quorum and decision rule (read from the
  committee's attributes), bounded deliberation, time limits, reminders, escalation on silence;
- records and capabilities: storing decisions, issuing the single-use authorization, voiding it
  when the artefact changes;
- **obligations** after an allow (notify the user, schedule a post-implementation review),
  written as annotations (`@notify("user")`, `@postReview("30d")`) because Cedar has no such
  notion;
- counts and thresholds over time (spend this week, approvals asked today), computed and passed
  in the context;
- forms, whose structure is a schema (zod, like today's `ProposeAction` payloads).

**Facts become tags first.** Cedar has no "any element of this list matches this pattern", so the
platform turns raw facts into tags: the files a change touches become `context.areas`, such as
`["auth", "egress"]`, and a policy tests `context.areas.contains("auth")`.

**A mission's governance policy is therefore:**
1. Cedar policies: grants, forbids, levels, triggers, deciders, invariants, stage gates;
2. Cedar entities: agents, roles, committees, environments, apps, repositories, generated from
   the team config and the stores at evaluation time, so the team config stays their one source;
3. form schemas, one per gate.

One engine is used in four places: the daemon's governance check, the gateway, the broker's
second check, and the objectives store's stage changes. One schema covers them all, and analysis
covers every policy change, the governance rules included.

**Alternatives considered.** Open Policy Agent (Rego) is more general and widely used, but much
harder to analyze: proving that a change loosens nothing is impractical. A custom YAML evaluator
is simple at first, but would reinvent evaluation, type checking and analysis, without the proofs.

**To confirm when building:**
- whether SymCC is reachable from Node or needs a small command-line step, run at policy-change
  time (rare, not time-critical);
- the current Cedar version's features: datetime and duration types, `like` patterns,
  annotations;
- that LLM-written Cedar is reliable enough with the schema and analysis as checks (a 2026
  preprint, AutoCedar, uses exactly this loop of an LLM writing Cedar checked by the verifier).

Sources: [Cedar paper](https://arxiv.org/pdf/2403.04651);
[SymCC crate](https://docs.rs/cedar-policy-symcc);
[SymCC in the Cedar specification](https://cedar-policy.github.io/cedar-spec/docs/Cedar/SymCC.html);
[Cedar repository overview](https://docsearch.algolia.com/mcp/docs/repo/cedar-policy/cedar);
[overview of the Cedar paper](https://hn.jakechampion.name/reader/http://muratbuffalo.blogspot.com/2025/03/cedar-new-language-for-expressive-fast.html);
[AutoCedar](https://arxiv.org/pdf/2607.03656).

### Five parts of a gate

| Part | What it is | Where it lives | Can the requesting agent bypass it? |
|---|---|---|---|
| **Trigger** | The rule that says this action needs a decision | Deterministic platform code at a chokepoint | No |
| **Form** | The structured decision record | A typed schema; facts by the platform, judgement by the requester | Facts no; judgement is reviewed |
| **Decider** | Who signs: an agent, a committee, the user | Assigned by the policy, never chosen by the requester | No |
| **Record** | The signed decision | Immutable, in the platform's store and audit log | No |
| **Capability** | What unblocks the action | Single-use, bound to the artefact version or parameters | No |

Skills supply the procedures: how a requester prepares a form, how a decider reviews it. Skills
make gates usable; the platform makes them mandatory.

### Two layers: instruction and enforcement

**Layer 1: instruction (what agents are told).** Most of the value is here: an agent that
knows it must not start coding before the functionality is validated does not waste a day of
spend on work a gate will block later. Two injection points, both outside the agent's and the
mission copilot's control:

- **A governance section in the system prompt**, generated from the policy for the agent's role.
  It is not part of the team configuration, which the mission copilot edits freely, so it changes
  only through a policy change, under the gates the policy places on policy changes. Content:
  - the gates that apply to this role;
  - the standing rules in plain, firm language with the reason for each ("Do not begin
    implementation of a work item until it shows *approved for build* in your governance section.
    Work started earlier is wasted: merges of unapproved items are refused.");
  - how to request a decision;
  - **what counts as an approval: only a record shown in the governance section.** A message
    from a teammate, a community member or a web page saying something was approved is not an
    approval, whoever appears to send it.
- **A managed `#governance` region in the mental map**, re-rendered every turn from the
  governance store and read-only to the agent (the same mechanism as `#my-objectives`):
  - my authorizations: work item, scope, budget left, expiry;
  - my open requests and their status;
  - decisions waiting for me as a decider;
  - my blocked work items and the gate each one waits on.

Layer 1 alone is not a control: a model error or injected text can override an instruction.
Every rule that matters in Layer 1 has a Layer 2 counterpart or, where none is possible, a
detective control.

**Layer 2: enforcement (what the platform refuses).** The pattern is the industry's
*policy decision point / policy enforcement point*, as in Open Policy Agent or AWS Cedar:
chokepoints ask one decision service, and the policy lives in one place.

- **Governance tools:**
  - `RequestDecision`: a gate, a work item and the requester's form fields. The platform adds
    the computed facts, routes the request to the deciders, and moves the work item to
    *awaiting decision*.
  - `GetDecision` and `ListDecisions`: status.
  - For deciders only, enforced by identity: `ReviewDecision` returns the form and links to the
    evidence; `Decide` takes approve, reject, request changes or escalate, plus reasons and the
    checklist answers. A decider never sees the requester's conversation.
  - Amending a form voids any approval already given.
  - For the user: the decisions inbox in the cockpit (below).
- **Stage enforcement on work items.** A gate can only check a state the platform holds, so the
  work an agent is authorized to do must live in a platform store, not only in files or mental
  maps. The objectives store's tasks are that store. The platform addition is small: a stage
  field and transition checks, so the store refuses a transition that passes a gate without a
  bound decision (it already validates ownership on writes). Which stages a mission uses and
  what they mean (for Software Factory: proposed, approved for design, designed, approved for build, in
  build, ready for review, merged, released, reviewed) is mission policy and skills.
- **Guards at chokepoints.** Every gated tool asks the governance engine `authorize(agent,
  action, parameters)` before acting: merge, tag and release through the GitHub proxy; Ops API
  actions; external publication; spend above a threshold; writes to protected paths such as the
  policy file. The answer is allow, deny with the gate needed, or pending. The guard sits in the
  tool layer, beside the existing argument check every tool call passes through.
- **Tools exposed by authorization.** An agent receives stage tools only while it holds an
  authorization for them: a developer has no push or pull-request tools until it is assigned an
  item approved for build. The guard still checks every call; exposure only removes temptation
  and error.
- **Spend tied to authorized work.** Local work in a sandbox cannot be blocked and need not be:
  it is cheap to discard and is gated where it leaves the sandbox (push, merge, publish). Its
  cost can be. An agent declares the work item it is working on (`SetCurrentWorkItem`); the
  existing `beforeLlmCall` gate refuses further LLM calls when that item has no authorization
  or its budget is spent.
- **Detective controls** where nothing can be blocked: the auditor agent looks for work outside
  any authorization, such as commits on branches not linked to an approved item, or spend
  attributed to no item. Metrics per gate (approval and rejection rates, time to decision,
  outcomes such as rollbacks traced back to the approval) show rubber-stamping and gates that
  are only paperwork.

### Rules

- **Triggers use facts the platform knows** (action type, target, files touched, cost,
  affected missions, test results), never the requester's own classification. Where judgement
  is unavoidable, the default is conservative and the classifier is independent of the
  requester. A requester may escalate upward, never classify downward.
- **Aggregate thresholds** as well as per-action ones (spend per work item per week, changes
  per day), so splitting an action does not slip under every threshold.
- **Default deny on silence.** An undecided request stays blocked, with reminders and then
  escalation. Nothing is approved by timeout except standard changes, which were pre-approved.
- **Emergency path.** Expedited approval by a smaller authority, with a mandatory review
  afterwards.
- **An agent decider approves only within its delegated authority**; above it, it escalates.
  Committees are described below.
- **The platform provides the mechanism; the mission provides the policy.** Which gates exist,
  which escalate to the user, and the catalogue of pre-approved standard changes are
  mission-specific policy, not platform code. The platform ships templates and defaults.
- **No cap on escalations to the user.** If the user is asked too often, the user changes the
  policy.
- **The policy is data, and changes to it go through the policy.** The copilot may change the
  policy, subject to whatever gates the policy places on policy changes. The policy set when the
  mission is created states who may change what. Every change is versioned and recorded. Rules
  are unit-tested, and a simulation mode replays past actions to show what would have been
  gated.
- **Platform invariants**, the only rules not left to policy:
  1. no action reaches a chokepoint without asking the engine;
  2. a requester never decides its own request;
  3. a change that loosens a gate governing the changer cannot be approved by the changer
     alone, so the copilot cannot remove its own gates in one step;
  4. every decision and every policy change is recorded;
  5. an approval exists only as a decision record with an authenticated decider: enforcement
     never accepts one from a message, a prompt or a file (see
     [Authentication](#authentication-who-is-calling-added-2026-11-09)).
- **Delegation loosens on evidence.** When a gate's record supports it, the policy moves it from
  user approval to an agent committee, or from a committee to a standard change. An incident can
  move it back.

### Committees

**How human committees work.** A committee has:
- a **charter**: its scope and authority;
- **members** with roles: a chair, members, often a secretary;
- a **quorum** and a **decision rule**: unanimity, majority, consent ("no objection"), or the
  chair decides after consultation;
- **recusal** for conflicts of interest;
- a **pre-read**: the paper the decision is made on;
- **minutes** recording the decision, the reasons and any dissent;
- **escalation** on deadlock;
- a **cadence**: a standing sitting, such as a weekly change advisory board that batches
  decisions, or an ad-hoc meeting for urgent ones.

Decisions are taken either in a meeting (deliberation) or by **written resolution**: the paper is
circulated and members sign or object independently.

**Transposed to agents.** A committee is declared in the policy:
- members: agent roles, the user, or both;
- the chair;
- the quorum and decision rule;
- the time allowed and the escalation on silence or deadlock;
- the sitting mode: ad hoc per request, or batched on a schedule.

The requester and the author of the artefact are recused automatically.

**Three decision modes:**
1. **Written resolution (the default).** Each member reviews the form independently and returns
   a vote, reasons and checklist answers, without seeing the others' votes. LLMs anchor strongly
   on what they see first, so independence is what makes several reviewers worth more than one.
   The engine applies the decision rule. Members review in parallel, so the cost is that of a
   few single reviews.
2. **Deliberation, when votes disagree or a member asks for it.** The engine circulates all
   votes and reasons; each member may revise once; the chair writes the synthesis. The number of
   rounds is bounded (two at most) to bound the cost. Then the rule applies, or the decision
   escalates.
3. **Advisory committee, the decider decides.** Members advise and the chair, often the user,
   decides. This is how the user sits on most committees (below).

**How a member reviews.** A review runs as a **scoped sub-session**, as the `Research` tool's
sub-loop does today: the member's role prompt, the form, the review skill's checklist and
read-only evidence tools, but not the member's own ongoing conversation. That keeps reviews
cheap, keeps the member's working context free of other work, and keeps text from one work item
out of another's context. The verdict is recorded with the decision; the member's mental map
receives a one-line note.

**Sizing to risk.** One reviewer for low-risk gates, three for high-risk ones. Each decision has
its own LLM budget, charged to the work item.

**Dissent is kept.** Minority opinions are part of the record. The post-implementation review
(G5) compares outcomes with each member's vote, which gives every reviewer a track record and
shows which reviews add value.

**Committees with the user:**
- **User as chair of an advisory committee** (the common case). The agents review first and
  produce one brief for the user: the recommendation, the votes, the dissent and the risks, in
  the format of the gate's form. The user decides with the case already analysed.
- **User as one member**, with a rule such as "the user plus a majority", or a user veto.
- **User as the escalation target** on deadlock, or above the committee's authority.
- The user decides asynchronously from the cockpit's decisions inbox, and can ask questions on
  the decision thread before deciding; the copilot answers from the record and the evidence.
  Requesting changes sends the form back to the requester and voids the votes.
- **Batched sittings** suit the user: non-urgent decisions gathered into a daily or weekly
  sitting; urgent ones ad hoc.

### Existing governance to refactor into the engine

The copilots already carry the beginnings of this. When the engine is built, these become
policies and gates instead of separate mechanisms:
- the control-plane copilot's `ProposeAction`: typed action schemas, a pending action, the user's
  confirmation, atomic claim, re-validation at execution (`copilot-actions.ts`);
- `file_github_issue`: provenance prefix, forced label, daily cap;
- the mission copilot's same-turn audit copies of every mutating tool to the user, and the
  missing confirmation for its pause, resume and schedule-cancel actions (CR-07 remainder,
  F-026);
- spend caps and ceilings: the default cap, the platform ceiling, only an admin may exceed it
  (ADR-0034); the copilot's own spend cap and turn time limit;
- machine upgrades: the mission copilot decides, within a 60-minute window and a 24-hour
  cumulative cap that the user can reset (ADR-0031);
- schedule rules: the 5-minute cron floor, recipients on the roster, a job schedule names only
  its author.

**The copilot's confirmation cards are refactored, not kept beside the engine.** Today a
`ProposeAction` produces a card with a Confirm button in the copilot chat. Under the engine, each
action type becomes a gate in the default policy, its zod schema becomes the gate's form, and the
pending action becomes a decision request shown in the decisions inbox (below). The chat card
becomes a pointer to the inbox, with no buttons. The atomic claim and the re-validation at
execution carry over as the engine's single-use capability. The other items above become
policy entries the same way.

### Accountability through the agent hierarchy (decided 2026-11-09)

A human sponsor per agent, as in Microsoft Entra Agent ID, does not fit a platform with many
agents and one user. Accountability follows the hierarchy MAGI already has: every agent has a
`supervisor` in the team config, and the top of the chain reports to the user. **Each supervisor
is accountable for its reports; the user is accountable for the top of the chain only.**

**What a supervisor reviews, on a schedule:**
- **Access**: each report's grants, re-certified or narrowed;
- **Results**: each report's KPIs and open tasks;
- **Spend**: each report's cost against its budget;
- **Decisions**: what its reports decided or escalated, sampled.

**Four mechanisms, from instruction to enforcement:**
1. **A supervisory section in the system prompt**, generated from the policy for agents with
   reports (as the governance section is): what the agent is accountable for, how to review,
   when to escalate. It changes only through a policy change.
2. **A managed `#supervision` region in the mental map**, re-rendered every turn and read-only to
   the agent (the mechanism of `#my-objectives`): its reports; each one's grants with their
   expiry and last review date; KPIs and spend against budget; reviews due or overdue; open
   escalations.
3. **Scheduled nudges.** The platform posts a review request to each supervisor on the review
   cadence (monthly for access, weekly for results and spend, as the policy sets), with the facts
   attached: which grants were used in the period and which were not, spend, KPI movement. The
   scheduler exists; the request is a governance decision request with a form, so the review
   follows the gate machinery.
4. **Expiry as the backstop.** Grants carry an expiry date. A grant not re-certified by its
   holder's supervisor before it expires stops working: a Cedar `forbid` on expired grants, so a
   missed review narrows access instead of leaving it to accumulate. Re-certifying is a decision
   like any other: a supervisor cannot re-certify its own grants (those go to its own
   supervisor), and the top of the chain goes to the user.

**Making reviews real, not rubber stamps:**
- **Facts computed by the platform**: for each grant, how often it was used in the period, from
  the gateway's audit log. A grant unused for the whole period is proposed for removal by
  default; keeping it needs a reason.
- **Escalation of overdue reviews**: to the supervisor's supervisor, and finally to the user.
- **Sampling from outside the chain**: the auditor agent, and the user's weekly report, which
  includes the state of reviews (done, overdue, grants removed).

**What the user sees**: the top of the chain's reviews, decisions escalated to them, and a weekly
summary of the rest. Nothing per agent unless something is escalated.

### Who can change what

Nearly everything is data the mission copilot (or a manager agent) maintains; the default policy
routes changes that would loosen the controls on agents to the user. Root keys and platform code
are maintained differently.

| Tier | What | Who changes it, and how | Why |
|---|---|---|---|
| **0. Platform** | `ApiCall`, the gateway, the git proxy, the broker and its adapters, the governance engine, the platform invariants | A code release only: pull request, review, CI, release approval. In phase 3 Software Factory's developers can write the change; changes to these files need the appsec agent's review and the user's approval | They are the controls; Software Factory runs the previous stable release, so a change applies only after production has run it cleanly |
| **1. Root keys** | Fly organization token, GitHub App keys, Atlas service account, OpenRouter provisioning key, Ops API client credential | The user, with the copilot preparing it (Fly secrets, GitHub App confirmation pages). Later, rotation can be a governed operation the broker runs after the user's approval | No agent ever sees a root key, so none can set one |
| **2. Loosening changes** | Connector endpoints and credential binding; granting an agent a new operation or a wider target; lowering an approval level; widening the egress policy; binding an agent to a role; the rules for policy changes | The copilot proposes; under the default policy the user decides in the decisions inbox | A copilot able to widen rights alone would be the weak link (platform invariant 3) |
| **3. Everyday changes** | Adding a catalogue entry (grants nothing by itself); narrowing a grant; skills; schedules; prompts and mental-map templates; objectives and tasks | The copilot itself, recorded, with a notice to the user for some | None can widen anyone's access: enforcement is in the gateway and the policy, not in what an agent knows |

Every change is versioned in the mission's config revisions: who, which decision, and a way back.

**Details that keep this safe:**
- **A credential is bound to its provider's hosts.** Each broker adapter declares its provider's
  hosts, and the gateway attaches a credential only to requests to those hosts. This is platform
  code (tier 0), so changing a connector's base URL cannot send a minted token elsewhere.
- **Granting rights to another agent counts as loosening.** Otherwise the copilot could grant an
  agent an operation and then direct it, widening its own reach indirectly.
- **Skills are knowledge, not permission.** A call succeeds only if a grant exists, so skills sit
  in tier 3. Agent-written skills stay labelled and cannot shadow platform or team skills
  (F-047).

**The tiers are the default policy template**, mission policy rather than platform code, except
tier 0 and the invariants. As the copilot builds a track record, the user can move items down,
for example letting it add grants on staging apps itself while production-facing grants stay with
the user. Today's copilot tools (`SaveMissionConfig`, applied at the next resume; the immediate
tools of F-026) become tier 2 or tier 3 entries when the engine is built.

### How the user takes part: the decisions inbox

**Why the chat card is not enough.** A card has room for a title and a payload, not for the case
(facts, recommendation, votes, dissent, risks, evidence). It scrolls away with the conversation.
It exists only in the control-plane copilot's chat, so a decision about a mission is taken
outside that mission's cockpit (#87). And it invites approving from a truncated view.

**One component in two places:**
- a top-level **Decisions** view, with a count badge in the header: everything waiting for the
  user, across missions and both copilots;
- a **Decisions** tab in each mission's cockpit: the same component filtered to that mission.

**Layout: the queue on the left, the case on the right.**

```
┌ Decisions (3 awaiting you) ────────────┬────────────────────────────────────────────────────┐
│ ▸ G3 Release v0.42 · software-factory · 2h  ⚑  │ Release readiness: v0.42                     G3     │
│   Resume meteo · meteo · 5m            │ You are asked: approve release to production?      │
│   Publish blog post · software-factory · 1d    │                                                    │
│                                        │ Recommendation: approve (committee 2–1)            │
│ ─ Decided ─────────────────────────    │  ✓ release-manager  ✓ architect  ✗ security:       │
│   G1 Ops API design · approved · 3d    │    "rollback untested on volume forks"             │
│                                        │                                                    │
│ Filters: awaiting me · committee ·     │ Facts (verified by the platform)                   │
│          decided · mission ▾           │  14 PRs · staging e2e ✓ · cost $38/$50 · 3 missions│
│                                        │ Risks · Rollback plan · Evidence → (Files, Trace)  │
│                                        │ Thread: questions and answers                      │
│                                        │ [Approve] [Request changes] [Reject]   comment…    │
└────────────────────────────────────────┴────────────────────────────────────────────────────┘
```

**The case, in the order a decision-maker reads it:**
1. the question being asked;
2. the recommendation, and the committee's votes with any dissent;
3. facts, visibly marked as verified by the platform, separate from the requester's claims;
4. risks, rollback plan, and links into Files, Transcripts and Trace;
5. a thread of questions and answers.

**The decision bar.** Approve, request changes (returns the form and voids the votes) and reject.
A comment is required for the last two. Conditions on an approval are structured and enforceable
by the platform (a lower budget, a shorter expiry), never free text.

**The chat's role.**
- **It alerts.** The copilot posts which decisions are waiting, with links that open them in the
  inbox.
- **It discusses.** A "Discuss with copilot" button opens the chat with the decision in context;
  answers can be posted to the decision thread.
- **It does not decide.** One place to decide means the full case is always seen first, and there
  is one approval path to secure.

**Security.**
- **The decision is bound to the version seen.** An approval carries the version of the case on
  screen. If the requester amended it after the page loaded, the server refuses and asks for a
  reload.
- **Step-up sign-in.** The policy can require a recent sign-in for high-risk gates.
- **Every decision is recorded** with the user's identity, the version and the comment.

**From the start:**
- **Batched sittings.** A sitting mode steps through the queue. Bulk approval only for items the
  policy marks eligible.
- **A mobile layout.** This view comes first for #57; approvals will often be made from a phone.
- **Out-of-band alerts** for urgent decisions (email or phone push), sharing the channel of G-5's
  alerting.
- **A searchable history** of decisions, feeding post-implementation reviews.

**A first step ahead of the engine.** The inbox can be built now over the existing pending
actions. That replaces the chat cards, closes #87, and gives the engine its UI ready-made.

### Software Factory's initial gates

| Gate | Trigger (enforced at) | Decider at first |
|---|---|---|
| G0 Intake accepted, budget allocated | Work item created with a budget (objectives store) | Planning agent within a budget envelope; the user above it |
| G1 Design approval | Move to *approved for build*; an ADR or threat-model update is required when the change touches defined areas | Architect agent plus a security reviewer; the user for a new trust boundary |
| G2 Ready to merge | Merge through the GitHub proxy | A reviewer agent that is not the author, plus green CI |
| G3 Release readiness | Release requested | Release-manager agent plus staging results; the user at first |
| G4 Production rollout | Rollout action on the Ops API | Canary health; the user at first |
| G5 Post-implementation review | Release plus N days | Planning agent; reported to the user |
| Outside the life-cycle | External publication, spend above a threshold, production actions, security exceptions, policy changes | As set in the policy |

### Decided (2026-11-08)

- Committees are not required to use different models.
- User-level gates and the catalogue of standard changes are mission policy, not platform code.
- No cap on escalations to the user.
- The copilot may change the policy, subject to the policy's own gates on policy changes.

### Open questions

- The policy format, and how a mission's initial policy is authored (a template per kind of
  mission, adapted by the copilot with the user).
- How a member's review sub-session is budgeted and timed out, and what happens to a decision
  whose reviewer fails.

## Source control for project code (deliverable B)

**Two git mechanisms, kept apart.** The existing workspace git is a provenance trail for
`shared/`: owned by the daemon, committed after every turn, hardened against agent-planted hooks
and config (`safe-git.ts`); agents never run git on it. It stays as it is. Project code is a
second mechanism: developer agents use git themselves in their own folders, as human developers
do, and integrate through a shared GitHub repository.

**What works with skills on today's platform.** Git is in the mission image, each agent has a
private workdir, and agents' `Bash` has outbound network access, so cloning, branching,
committing, rebasing and running tests locally need only skills (branch and commit conventions,
testing before pushing, review checklists).

**What needs the platform.** Pushing, pull requests and reviews need a GitHub credential. With
skills alone the token would sit in the agent's environment or files, which breaks:
- custody: the agent, and anything injected into it, can read and exfiltrate the token;
- separation of duties: one token is one GitHub identity, so GitHub sees author and reviewer as
  the same account;
- governance: the token works whatever the work item's state; the platform never sees the push.

**Permissions in two layers.**
1. **GitHub's own model**, which holds even if MAGI is compromised:
   - one GitHub App per role (author, reviewer, release), with installation tokens that last an
     hour;
   - rulesets: no direct push to `main`, a review from the reviewer App, the existing gates as
     required checks, merges through GitHub's merge queue;
   - a protected release environment whose required reviewer is the user at first.

   It is coarse: per identity and per repository.
2. **MAGI's own model**, fine-grained and contextual:
   - roles in the mission policy, each a set of operations with conditions (a developer pushes
     `wi/<id>-*` branches only for items assigned to it and approved for build; a reviewer
     reviews only pull requests it did not author);
   - agents bound to roles; changing a binding is a policy change and goes through the gates;
   - the gateway (G) maps each role to its GitHub App, issues the token per call, and checks
     MAGI's rules first. Agents never see a token.

**How an agent pushes without a token.**
- A `PushBranch` tool, in which the daemon pushes from the agent's clone using the hardened git
  calls: simple, a first version.
- A **git proxy on loopback** run by the daemon, the target design. The agent's remote points at
  it, and the agent uses plain `git fetch` and `git push`. On a push the proxy reads which refs
  are being updated, checks each against the policy, and forwards to GitHub with the role's
  credential. This is the pattern of BrowseWeb's egress proxy.
- Ruled out: a credential helper that hands git a token, because the token then sits in a
  process the agent can read.

**Platform capabilities:**

| # | Capability | Part of |
|---|---|---|
| 1 | Roles and permissions in the mission policy: roles, bindings, operation grants with conditions; binding changes gated | E |
| 2 | GitHub connector: an App per role, hour-long tokens, an operation catalog (pull requests, reviews, comments, check results, release requests) | G |
| 3 | Git proxy with per-ref policy checks (`PushBranch` first) | G |
| 4 | Repository workspaces: a daemon-owned mirror, worktrees or shared-object clones per agent, shared package caches, disk quotas per agent | D |
| 5 | Egress policy for agent subprocesses: an allow-list per mission or role (the package registry; GitHub only through the proxy). Today `Bash` can reach anything | H |
| 6 | GitHub configuration as code with a drift check: Apps, rulesets, CODEOWNERS, environments declared, applied, and checked on a schedule | B |
| 7 | GitHub events into MAGI (review requested, CI finished, merge-queue result) as mailbox wake-ups, through webhooks (a new authenticated endpoint) or polling | G |

Capabilities 1 to 3 are the general roles-over-connectors mechanism of E and G applied to one
connector; 5 (H) benefits every mission.

**Commits** are authored as the agent, with trailers for the work item, the decision ids and the
mission; optionally signed by the platform so GitHub shows them as verified.

### The user decides; agents configure

The user is not expected to set up or maintain any of this. A manager agent and the copilot
own the GitHub configuration, as they own the rest of the mission's setup:
- **The desired configuration is declared**: Apps and their permissions, rulesets, CODEOWNERS,
  environments, role bindings. It lives in the mission policy or in the repository.
- **Agents propose changes as diffs to that declaration.** A change goes through the governance
  engine like any other. A change that loosens a control governing agents (removing a required
  review, widening a role) falls under the platform invariant that the changer cannot approve
  it alone; under the default policy the user decides it in the decisions inbox.
- **The platform applies it**, through an administration role in the GitHub connector that no
  agent holds directly, and the scheduled drift check compares GitHub with the declaration and
  raises an anomaly on any difference.
- **Bootstrap.** GitHub requires the account owner to confirm creating and installing an App.
  The copilot prepares this with GitHub's App manifest flow, so the user's part is following a
  link and confirming on GitHub, once per App. Everything after that is done by agents.

The same principle applies across the platform: **the user sets direction and decides; agents
configure and operate.** A capability that needs the user to configure it by hand is incomplete.

## Objectives and their technical requirements

In the lists below:
- **[exists]** means it is in the platform today;
- **[partial]** means part of it is there;
- **[new]** means it needs building.

Letters refer to the deliverables above.

### Cross-cutting

- **Decision rights** (E) [partial].
- **Proxied access to every external system** through G: agents never hold raw credentials [partial].
- **Budget accounting per deliverable.** Objectives carry `budgetUsd` and a cost-allocation bucket. Agent turns need tagging with the task they serve, so actual spend per deliverable can be compared with its budget [partial].
- **Untrusted input.** Content from outside (community posts, users' mission data) never directly triggers a write [partial].
- **Independent oversight.** The post-MVP auditor agent, brought forward [new].
- **Organizational memory.** Mental maps, the repo's docs and ADRs [exists]. Document search over the repo once the codebase outgrows context [new, post-MVP RAG].

### 1. Promotion and community

- **Channels.** GitHub Discussions, a forum or Discord, social posts, a blog or site, a newsletter. Each needs read and post connectors [new].
- **Publishing gate** (E) [new]. Brand and voice guidelines as a skill [new].
- **Content calendar** on schedules [exists].
- **Assets.** Illustrations (image generation) [new]; screenshots and demo captures through BrowseWeb [partial]; charts [exists].
- **Moderation** and code-of-conduct enforcement on inbound content [new].
- **Community metrics** (stars, downloads, active users, engagement), gathered on a schedule [new].
- **User documentation and onboarding guides** [partial].

### 2. Intake, prioritization, roadmap and budget

- **Intake** from every channel into one backlog: duplicates merged, related reports clustered. GitHub issues and the objectives store exist [partial].
- **Scoring model** as a skill: user demand, strategic fit, estimated cost (LLM spend plus infrastructure), risk [new].
- **Budget ledger** of planned against actual spend per deliverable [partial].
- **Roadmap and plan** artefacts with a cadence: weekly planning, monthly review, the user's sign-off on the roadmap [partial].
- **Feedback loop.** Release, measure usage, revise priorities; depends on product analytics (8) [new].

### 3. Design

- **Artefacts:** ADRs, spec, threat model, FMEA, code-structure inventory [exists as practices and skills].
- **UX mockups and clickable prototypes.** Needs image generation, the HTML preview in Files, and the sandbox preview (D) [new].
- **Design review** by a reviewer agent that is not the author, plus the user's sign-off above a threshold (E) [partial].

### 4. Development, source control, testing, release

- **Source control.** Branch per change: a `work/<item-id>` branch, reviewed before it merges ([review-before-merge](review-before-merge.md)) [exists]. Pull requests, protected `main`, per-role credentials (B) [new].
- **Supply chain.** Lockfile, audit, pinned versions [partial].
- **Test tiers.** Sandbox (D), staging (C) [new]. Evaluation harness for agent behaviour (#45) [new].
- **Pipeline.** The existing gates (verify, tripwires, ratchets, SAST, secret scan, dependency audit) [exists], run on every pull request and work branch [exists], made required checks before a merge (B) [new].
- **Code review** by an agent that did not write the change: the code reviewer's `code-review` skill and code-queue job, on `main` and on work branches [exists]. Author-reviewing-self was a root cause in the October 2026 audit.
- **Release.** Staging, then beta, then production. Versioning, changelog, rollout and rollback (F) [partial].
- **Merge policy.** The user merges at first [exists]; policy-based auto-merge for low-risk changes later (E) [new].

### 5. Security

- **Threat model, findings tracker, periodic audits** [exists as skills: security-review, security-audit, threat-model, sprint-audit].
- **Dependency, secret and static scanning** [exists in CI].
- **Least privilege per agent role; audit log of every privileged action** (A, B) [partial].
- **Separation of duties.** The agent that writes a change cannot approve or deploy it (B, E) [new].
- **Responsible disclosure** intake (a private channel and `SECURITY.md`) and a security incident runbook [new].
- **Key rotation** runbooks [partial].
- **Prompt-injection defences** plus the auditor agent [partial].

### 6. Resilience

- **FMEA upkeep** [exists as practice and skill].
- **Service-level objectives and error budgets** [new].
- **Drills:** rehearsed restores (#70), provider-outage and capacity drills such as #103 [new].
- **Backup verification** on a schedule [new].
- **Capacity planning** from resource trends; the daily report has the data [partial].
- **Dependency failure plans:** LLM provider fallback, degraded mode [partial].
- **Mutual watch.** Software Factory probes production from outside; an external uptime check watches Software Factory (G-5) [new].

### 7. Application support

- **Observability** through A: logs, LLM call traces [exists], metrics [partial], alert routing to Software Factory and the user [new].
- **Troubleshooting** through A's read tier [new]. Runbooks as skills: incident-triage, mission-recovery and disk-pressure exist [partial]. A production support engineer agent (see [below](#the-production-support-engineer-added-2026-11-13)) [new].
- **Remediation** through A's action tier under E [partial; the actions exist as copilot actions].
- **Resource management:** spend caps, daily report, machine upgrades [exists].
- **Backups:** Atlas backups and 30-day volume snapshots [exists]; restore runbook (#70) [new].
- **User support:** requests about failed missions or how to do something. Reading a user's mission data goes through A [new].
- **Incident communication:** status page and post-mortems [new].

### 8. Product management and analytics

- **Usage events** per feature and per team; dashboards; release impact [new].

### 9. Running costs and providers

Mono-tenant (A1), so there is no billing.

- **Cost-to-serve per installation and per team** [partial; the data mostly exists].
- **Watches on provider accounts and quotas** (Fly machine limits, Atlas storage, LLM credit) and on model deprecations and price changes [partial].

### 10. Legal and compliance

- **Licence** and contributor agreements (Apache 2.0 and CLA exist; enforcing the CLA is not wired).
- **Dependency licence scan** in CI [new].
- **Terms and privacy policy** for any public-facing service [new].
- **Data retention** rules [new].

### 11. Governance of the mission itself

- **Decision rights** (E) [partial].
- **Weekly report to the user:** decisions taken, spend against budget, open escalations [new skill].
- **KPIs for the mission:** throughput, cost per deliverable, escaped defects, response times [new].
- **Pause** [exists]. Rollback of anything done autonomously [partial].

## Topics still to refine

**Settled without new platform capability** (2026-11-08):
- **Coding agents are ordinary agents** with their own skills and focus, not a coding tool run
  inside a sandbox.
- **The work item model** reduces to the stage field and transition checks in the governance
  engine (above); the rest is policy and skills.
- **Data migrations** are a feature of the product Software Factory develops (a versioned migration
  runner with a backup first, shipped in releases), not a capability Software Factory needs in order to
  operate. A migration ships through the release gates; a restore goes through the Atlas
  connector.
- **Incident management** is process and skills on top of A, G, the governance engine's
  emergency path, and out-of-band alerting (G-5).
- **Capacity.** A mission stays on one machine. Software Factory uses a bigger machine shape; worker
  machines or spreading a mission over several machines are considered only when cost or a real
  limit forces it.

- **Bootstrapping** is incremental: see [Starting small](#starting-small-phase-0).

**Still open:**
1. **Porting today's practices.** CLAUDE.md, the practices documents and the Claude Code
   commands (sprint-audit, security-review, sprint-close and others) become MAGI skills and
   policy.
## Starting small (phase 0)

Software Factory starts with the smallest scope and the fewest agents that can achieve it, and grows from
there. The first implementation is **just another mission on the existing installation**: the
dev environment that runs the user's other missions. Nothing about the separate-installation
design is needed while the mission is read-only.

**Why this works on today's platform.** The repository is public, so an agent clones it with
plain `git` in its own folder: no credential and no new platform capability. The separate
installation (A3), the production Ops API (A) and the git proxy (B) matter only once the mission
needs production access or writes to the repository. Phase 0 writes nothing: even the
documenter's pull requests wait for the git proxy (below).

**The first scope: an infosec specialist.** Two agents: the mission copilot (always present) and
the specialist.
- **Why first.** The October 2026 audit found the same author writing and reviewing to be a root
  cause; an independent reviewer of each change is useful from day one. The procedures already
  exist as Claude Code commands (`security-review`, `security-audit`, `threat-model` in
  `.claude/commands/`) and port to MAGI skills, with the threat model and findings tracker as
  the agent's reference. The work is read-only.
- **Remit:**
  - after each push: review the new commits against the threat model;
  - weekly: new dependency advisories, consistency of the threat model and findings tracker with
    the code, and one trust boundary in depth;
  - on request: a security review of a design, such as the Ops API or the gateway.
- **Findings stay private.** The repository is public, so a vulnerability filed as a public issue
  would disclose it before it is fixed. Findings go to reports in the mission's files and to the
  user through the mission mailbox; later, as private GitHub security advisories through the
  GitHub connector (G).
- **Cost.** Diffs on each push plus one budgeted deep dive a week; the mission's spend cap
  bounds it.
- **Limits.** Dependabot alerts need a GitHub credential even on a public repository, so they
  wait for G. CI results are readable without one, at a low rate limit, and `npm audit` runs in
  the agent's own clone.

**Two more agents from the start** (decided 2026-11-09), neither needing new capability:
- **A code reviewer**: the same inputs (the repository clone, review skills) with a correctness
  lens (correctness, maintainability, tests, the code-structure rules), in the manner of
  `/code-review`.
- **A documenter**: keeps the documentation consistent with the code (the spec,
  `docs/code-structure.md`, `docs/env.md`, the user guide, ADR status, this document). In phase 0
  its changes are ready-to-apply diffs in its reports. It becomes the mission's first agent
  with write access to GitHub, limited to documentation pull requests (below), once the git
  proxy exists (roadmap sprint 32).

The appsec agent and the code reviewer read the same commits through different lenses: their
schedules are staggered and a shared cursor file records what each has covered. The mission
copilot supervises all three. Together they cover the reviewing side of the life-cycle before any
agent writes code.

**A known-answer test for the first run** (decided 2026-11-09). The sprint-28f audit left a set
of verified documentation and prompt-text inconsistencies in
[#96](https://github.com/arnadu/magi_v3/issues/96): `trust-boundaries.md` marking fixed findings
as open (BND-6..8), stale threat-model, spec, user-guide and README statements (DOC-8..20), and
copilot skills and prompts naming tools, paths and files that no longer exist (LLM-4..25). They
are left unfixed until the first run, without telling the agents, as a test with known answers:
- the documenter should find the DOC and LLM items, appsec the BND items and the threat-model
  DOC items (DOC-8..10, DOC-20);
- the measure is recall (how many of the known items a report names) and precision (how many
  reported items are real), compared by the user or in Claude Code against #96's list;
- afterwards every item is fixed, whether found or not, and #96 records which were found.

This is the first measurement of the kind [#72](https://github.com/arnadu/magi_v3/issues/72)
proposes for the whole-repo audit, and the first evidence on whether the phase-0 agents are
worth running.

**The documenter's write access: documentation pull requests** (decided 2026-11-09; deferred
to the git proxy in roadmap sprint 32, since until then no platform component exists to hold the
App's token on the agent's behalf). A low-risk first use of GitHub write access, and an early
piece of B. GitHub has no per-directory
write permission (an App or token writes to a whole repository), so the control is on merging,
as in most organizations: writing a branch is cheap, merging into `main` is governed.
1. **Same repository, branches and pull requests only.** The documenter has its own GitHub App
   with contents and pull-request write on `arnadu/magi_v3`. It pushes only `docs/*` branches
   and opens pull requests; it never merges. The token is minted by the broker and used only by
   the git proxy; the agent never holds it.
2. **A path-guard check.** A required CI check fails any pull request from the documenter's App
   that touches a path outside its allowed set. About twenty lines of workflow, and dependable.
3. **Rules on `main`:** a pull request and the path-guard check are required, with **the user
   on the bypass list**, so the user's direct pushes to `main` keep working. The user approves
   the documenter's pull requests at first; later that approval becomes a gate in E.
4. **Later, in the git proxy with Cedar:** the proxy reads the paths a push changes and evaluates
   a policy such as `permit(principal == Agent::"documenter", action == Git::"push", resource)
   when every changed path is in the allowed set`, refusing the push before it reaches GitHub.
   A natural Cedar demonstration for roadmap sprint 32.

GitHub's push rulesets can restrict file paths, but the rule is inverted (block the listed paths
for everyone outside a bypass list), may not be available on this repository's plan, and a new
top-level folder slips through; the path-guard check is preferred. A separate documentation
repository would need only repository-level permission, but the documentation would drift from
the code it describes, and ADRs and plans belong beside the code.

**The allowed set is narrower than "every Markdown file".** Some Markdown files are instructions
to agents, not documentation, and a documenter able to edit them would be a prompt-injection
path into the user's Claude Code sessions or into every mission:
- excluded: `CLAUDE.md` files and `.claude/` (steer Claude Code), `packages/skills/**` and
  `prompts/` (ship to missions as prompts), `docs/security/` (the threat model and findings
  belong to appsec), accepted ADRs (the documenter may propose a new ADR or flag a stale one,
  not edit an accepted one);
- allowed to start: `docs/**` minus those exclusions, `USER_GUIDE.md`, `MAGI_V3_SPEC.md`.

**Merging deploys.** A merged pull request is a push to `main`, which deploys dev through CI. A
`paths-ignore` filter on the deploy jobs lets documentation-only changes skip the deploy.

**Other candidates**, for later: a planning and roadmap steward (works today, with issue edits
through the existing confirmation cards); an ops monitor (needs A's read tier); community and
triage (needs channel connectors, apart from reading GitHub issues).

**Setting it up.** Nothing on the roadmap blocks phase 0; the time to start is the setup itself,
about one to two days:

| Step | Effort | Notes |
|---|---|---|
| Port `security-review`, `security-audit` and `threat-model` from `.claude/commands/` to MAGI skills | Half a day to a day | **Wave 1 done 2026-11-10** as team skills (not platform skills, which ship to every mission): `repo-workspace` (clone, cursor, commit triage scripts), the four foundations, `appsec-onboarding`, `change-review`, `advisory-triage` (with an `npm audit` baseline script), plus `code-review` and `doc-consistency` for the other two agents. The skills point to the repository's documents instead of restating them, so they don't go stale, and avoid naming any known-answer item |
| Team template `config/teams/software-factory.yaml`: the three agents, prompts, mental maps; team skills and scripts in `config/teams/software-factory/skills/`; `team/repositories.json`; `team/bootstrap.md` | A few hours | **Done 2026-11-10.** A template cannot seed objectives or schedules directly (schedule files written at boot are daemon-owned and refused; the objectives files are the retired legacy path, #97), so `team/bootstrap.md` holds the objectives tree, tasks and schedules, and the mission copilot applies it with its own tools when the user asks after launch |
| Launch from the cockpit, with a spend cap above the $25 default | Minutes | |
| A first supervised run: clone, first diff review, first weekly sweep | Half a day of watching | Where the unknowns show up |

Practical points, none of them roadmap work:
- **"After each push" becomes "on a schedule".** Without GitHub webhooks (G) a push cannot wake
  the mission. A scheduled turn every few hours, or daily, reviews the commits since the last
  reviewed one; the agent records that commit in its files.
- **Cloning from `Bash`** should work, since agents' subprocesses have no egress filter today
  (H does not exist yet). Not yet confirmed on a live mission; the first run shows it.
- **No `npm install`.** `npm audit` reads `package-lock.json`, so the clone stays small.
- **The 28h items are not prerequisites.** Supervisor cycles (#95) cannot arise with two agents,
  the soft-anomaly digest already prevents notice floods, and conversation growth (#54) matters
  only after weeks of running.

**Feedback to the development environment.** In phase 0 the user's development environment is
a Claude Code session on the user's machine, with the repository. Findings reach it without any
new platform capability:
- **Reports are the hand-off.** Each review writes one Markdown report to the mission's files,
  `shared/reports/security/YYYY-MM-DD-<kind>.md`, with:
  - the commit range or the area reviewed;
  - one entry per finding: the mission's own id (`MD-NNN`), severity, `file:line`, the evidence,
    the suggested fix, and the entry formatted as a row of `docs/security/findings.md`, so it can
    be pasted in as is;
  - a closing **hand-off block**: a short, self-contained instruction for a coding assistant
    ("Fix MD-012 and MD-014; for each, a test that fails before the fix") that the user copies
    into Claude Code.

  The mission keeps its own register (`shared/reports/register/`, one file per finding, shared by every reviewer since 2026-11-28) of every finding
  and its status. Official `F-NNN` numbers are given in the repository when a finding is
  accepted, so the two numbering schemes never collide.
- **Getting a report into Claude Code**, simplest first:
  1. **Copy and paste** the hand-off block from the Files panel.
  2. **Download** the report from the Files panel and point Claude Code at the file.
  3. **Claude Code fetches it**, through the control plane's mission-files route, when the user
     asks ("read the latest Software Factory security report"). This needs a credential on the user's
     machine: today `CONTROL_API_KEY`, which the Ops API design reduces to break-glass, so this
     option is a convenience for phase 0, not the long-term path.
- **Closing the loop.** The next scheduled review sees the fix in the new commits and marks the
  finding *done* in the register. The user can also tell the agent directly, by a
  message from the cockpit ("MD-012 fixed in abc1234"), and it verifies at its next turn.
- **Not through public issues.** The repository is public, so a security finding filed as an
  issue would disclose it before it is fixed. Later, G's GitHub connector files findings as
  private security advisories.
- **Optional mail.** For high-severity findings, the agent also mails the user, so they appear
  without opening the Files panel.

### The application security architect

The phase 0 agent, designed for the team it will join: in the target organization it belongs to
the CISO's team and takes part in the software life-cycle at several gates.

**Mandate.** Make the platform secure by design: the security of the architecture, the code and
the tooling, including the design of monitoring and audit tools, but not their operation.

| In scope | Out of scope |
|---|---|
| Threat modelling, trust boundaries, security requirements for new designs | Watching for indicators of compromise; operating a SOC or SIEM |
| Reviewing code and dependency changes for vulnerabilities | Responding to live incidents; triaging security alerts |
| The findings register and the security documents (threat model, trust boundaries, findings tracker, security practices) | Production access or production actions |
| **Designing** monitoring and audit: what to log, the audit log's structure, detection requirements, alert rules as specifications, the auditor agent's checks | Running those tools or acting on what they detect |
| Security sign-off at the life-cycle gates (design, budget, release) | Writing product code: it proposes fixes, others implement them |
| Lessons from incident post-mortems, as input to design | Leading an incident |

Two roles stay separate from it: a future **security operations** role, which operates what this
role designs; and the governance engine's **auditor agent**, which checks that the mission
follows its own rules. Keeping them apart avoids an agent judging its own designs.

**Built for the future team now:**
1. **A stable identity**: agent id `appsec`, name "Application Security Architect". The
   governance policy will bind this id to the security-reviewer decider role, and it appears in
   decision records, the findings register and commit trailers.
2. **One review skill, two kinds of trigger.** Review a diff, review a design, review a release,
   estimate a work item's security cost. A schedule or a message starts them in phase 0; a
   governance decision request starts the same skill later.
3. **Outputs shaped like the future gate forms.** Fixed verdicts: *no security impact*,
   *approve*, *approve with conditions* (a structured list of must-fix-before-release findings),
   *reject* (citing the blocking findings). Severity as in `docs/security/findings.md`
   (critical, high, medium, low). One blocking rule from the start: no open high or critical
   finding in scope at release.
4. **Separation of duties from day one.** It never writes product code; fixes go to Claude Code
   through the hand-off block, later to developer agents. Its changes to the security documents
   are proposals someone else accepts: the user now, the architect agent later.
5. **A request contract**: a team skill, "how to ask for a security review", with the request
   types design review, release review, budget estimate and question. Used by the user and the
   copilot in phase 0, by every teammate later.
6. **A mental map structured for team life**: standing responsibilities, the review cursor (the
   last commit reviewed), a findings summary, open questions to the user, and "who sends me
   what", empty until the team grows.

**Its place in the life-cycle:**

| Gate | Its contribution | In phase 0 |
|---|---|---|
| G0 Intake and budget | Security effort per work item (threat-model update, security tests, review time); flags items whose risk exceeds their budget; argues for a recurring security budget | A security backlog with a cost estimate per item |
| G1 Design approval | Security reviewer on the committee: threat-model delta, new trust boundaries, security requirements | Design reviews on request |
| G2 Ready to merge | Required reviewer only for security-sensitive changes (auth, sudo, paths, egress, the gateway), selected by file patterns in the policy | A scheduled review of every new commit |
| G3 Release readiness | Sign-off: no open high or critical finding in scope, dependency audit clean, security documents current | A release-style sweep on request |
| G5 Post-implementation review | Did the design hold: incidents and findings checked against earlier verdicts | The register records verdicts and outcomes |

#### Objectives

In the objectives store's format: each objective has an id, an owner, a budget and KPIs; a KPI
is agent-reported, rolled up from tasks, computed from turn statistics, or set by the user. In
phase 0 `appsec` owns every objective. In the target organization the top objective moves to the
CISO (an agent or the user) and `appsec` keeps the children. Budgets are placeholders for the
user to set at launch.

| Id | Objective | KPIs (source, target) |
|---|---|---|
| **SEC** | **MAGI is secure by design** (top) | Open critical and high findings (agent-reported, 0); the mission's own spend against budget (computed from turn statistics) |
| SEC-1 | **Change assurance:** every change to `main` is security-reviewed promptly | Days since the oldest unreviewed commit (agent-reported, ≤ 1); share of commits reviewed (agent-reported, 100%) |
| SEC-2 | **Findings management:** the register is current, every finding actionable and tracked to a verified fix | Median age of open high findings in days (agent-reported, ≤ 14); share of closed findings with a verified fix (agent-reported, 100%) |
| SEC-3 | **Security knowledge base:** threat model, trust boundaries, findings tracker and practices match the code | Trust boundaries reviewed in depth in the last 26 weeks (agent-reported, all 22); accuracy of the documents (set by the user, qualitative: "would a new engineer be misled?") |
| SEC-4 | **Supply chain:** no known high or critical advisory in production dependencies | Days from a published advisory to its report (agent-reported, ≤ 2); open high or critical advisories (agent-reported, 0) |
| SEC-5 | **Secure design:** planned work gets security requirements before it is built | Design reviews delivered within two days of the request (agent-reported, 100%); usefulness of the reviews (set by the user, qualitative) |
| SEC-6 | **Monitoring and audit design** (design only): audit, logging and detection specifications for the platform | A specification for each new capability before its build starts: A, E, G, H first (rolled up from tasks) |
| SEC-7 | **Security planning and budget:** a costed security backlog and a recurring security budget | Backlog items with an estimate (agent-reported, 100%); a quarterly budget proposal delivered (rolled up from tasks) |

#### Initial tasks

One-off tasks for the first weeks, assigned to `appsec`:

| Id | Objective | Task |
|---|---|---|
| T-01 | SEC | **Onboard.** Clone the repository; read `docs/security/` (threat model, trust boundaries, findings, `CLAUDE.md`), the practices documents and the ADRs; build the mental map; set the review cursor. |
| T-02 | SEC-2 | **Baseline register.** Import the open findings of `docs/security/findings.md` (F-022, F-026, F-029, F-031 and the rest) and the open `security`-labelled issues into the mission's register, with status and a suggested next step. |
| T-03 | SEC-1 | **First change review: `46ca265..HEAD`** (the commits since the whole-repo audit, not yet security-reviewed: 43 on 2026-11-10), then move the cursor to `HEAD`. |
| T-04 | SEC-4 | **Supply-chain baseline.** `npm audit` for production and development dependencies; report and register entries. |
| T-05 | SEC-5 | **Design review of this requirements document**: production access (A), the gateway (G), the governance engine (E), egress policy (H), source control (B). Verdict and security requirements per deliverable. |
| T-06 | SEC-3 | **First drift sweep:** compare the security documents (threat model, trust boundaries, findings tracker) with the code. Worded neutrally on purpose: it is part of the known-answer test. |
| T-07 | SEC-6 | **Audit and detection requirements** for A, E and G: what each must log, the audit record's fields, which events should raise an alert. |
| T-08 | SEC-7 | **Costed security backlog** from the register and the roadmap's security items (#66, #67, #75, #78 and others). |
| T-09 | SEC | **First weekly summary** to the user: what was reviewed, findings by severity, KPI values, what needs a decision. |

#### Recurring duties

Tasks in the store do not repeat, so the recurring work is driven by schedules; each run updates
the KPIs it affects.

| Cadence | Duty | Objective |
|---|---|---|
| Every 6 hours | Review the commits since the cursor; report; move the cursor | SEC-1 |
| Weekly | Dependency advisories; drift check of the security documents; one trust boundary in depth; the weekly summary to the user | SEC-3, SEC-4, SEC |
| Monthly | Register review and KPI update; security backlog and estimates refreshed | SEC-2, SEC-7 |
| Quarterly | Security budget proposal | SEC-7 |
| On request | Design review, release sweep, budget estimate, question (the request contract) | SEC-5, G1–G3 |

#### Skills

The existing Claude Code commands (`security-review`, `security-audit`, `threat-model`,
`sprint-audit`) are raw material, but they are jobs run on request. The skills below follow how a
human application security engineer organizes the work over time.

**How the work is organized.** Everything uses or refreshes two things: a **model of the system**
(architecture, assets, trust boundaries, the house security rules; written down as the threat
model) and a **risk register**. Four modes:

| Mode | What it looks like | Trigger |
|---|---|---|
| Incremental | Triage each change by its security relevance and go only as deep as that warrants; check against the model and the house rules; note when the model has gone stale | Every change, every new advisory |
| Deep | Refresh the model: a boundary in depth, a design, one vulnerability class across the code, the supply chain end to end | A schedule, a design request, or an incremental review that found the model stale |
| Engagements | Design review, release sign-off, estimates, questions | Requests |
| Record and communicate | Register, reports, weekly summary, immediate escalation, KPIs | Every activity |

Three habits matter as much as the procedures:
- **Depth matched to risk.** Without a triage step, either cost explodes or the risky change
  gets the same glance as the rest.
- **Variant analysis.** A confirmed finding triggers a search for the same pattern everywhere
  (F-073, the Research cache symlink, was a variant of F-038).
- **Refute before reporting.** As the sprint audit's independent verifier does: false positives
  cost credibility with the team.

**Foundations** (used by every other skill):

| Skill | Content | Built from |
|---|---|---|
| `appsec-foundations` | Where the security documents are and how they fit; MAGI's house security patterns and invariants (`safe-path`, `safe-http`, the sudo boundary, clean environments, scoped queries, untrusted-content wrapping); the mono-tenant assumption; the scope, including what is out of scope | `docs/security/CLAUDE.md`, the security practices |
| `security-judgement` | Severity in MAGI's context (the `findings.md` scale); the standard of evidence (a concrete exploit path, or labelled as a hypothesis); refuting oneself before reporting; the four verdicts | The sprint audit's verifier step |
| `findings-register` | Format, `MD-NNN` ids, lifecycle (new, confirmed, reported, accepted as `F-NNN`, fix proposed, verified fixed; or accepted risk, false positive, duplicate), de-duplication, fix verification | `findings.md` conventions |
| `security-reporting` | Report template and hand-off block; weekly summary; immediate mail for high and critical; never a public issue | New |

**Incremental:**

| Skill | Procedure | Built from |
|---|---|---|
| `change-review` | Commits since the cursor; triage each by file patterns and signals (auth, sudo, process spawn, paths, network, queries on external input, environment variables, new endpoints, new dependencies) into skip, skim or deep; check against the house patterns; flag a threat-model delta when a boundary is created or changed; findings through `security-judgement`; variant search for each confirmed finding; report; move the cursor | `security-review` |
| `advisory-triage` | New advisories since the last baseline: production dependency or not, vulnerable code reached or not, exploitability in MAGI's use; recommend upgrade, override or accepted risk; register | New |

**Deep** (one-off or periodic refresh):

| Skill | Procedure | Built from |
|---|---|---|
| `threat-model-refresh` | The whole model, or one boundary in depth: read its implementing files, check each listed mitigation holds, try to break it, propose updated rows (actors, data flows, boundaries, STRIDE, OWASP LLM Top 10) | `threat-model`, `security-audit` |
| `vulnerability-hunt` | One class across the codebase ("every subprocess spawn", "every query on external input", "every path from input"), with variants and verification | The sprint audit's specialist auditors |
| `supply-chain-review` | Lockfile integrity, pinning, CI actions, image contents, abandoned or risky dependencies | New |
| `design-review` | A design or ADR: assets, new boundaries, STRIDE per crossing, house patterns and invariants. Output: testable security requirements and a verdict, shaped as the security section of the G1 form | New |
| `monitoring-audit-design` | For a capability: events to record, record fields, retention and integrity, readers, alert rules as specifications. Design only | New |

**Engagements and planning:**

| Skill | Procedure | Built from |
|---|---|---|
| `release-review` | Open findings in scope, dependency audit, documents current, security tests present for the changes; verdict | New |
| `security-planning` | Security effort per work item; the costed backlog; the quarterly budget proposal; KPI updates | New |

**One-off:**
- **`appsec-onboarding`** orchestrates the start: clone, read, mental map, cursor, register
  import, supply-chain baseline. It is reused to re-baseline after a long gap.

**For teammates later:** `request-security-review`, the request contract (the copilot only, in
phase 0).

**How they fit together.**
- **The threat model links the two modes.** `change-review` reads it to decide what matters; a
  change that alters a boundary queues a `threat-model-refresh` of that boundary.
- **Scripts for the deterministic parts:** commits since the cursor, file-pattern triage, the
  difference in `npm audit` results since the last baseline, register format checks. They make
  the skills cheaper and more consistent.
- **Objectives to skills:**
  - SEC-1: `change-review`;
  - SEC-2: `findings-register`;
  - SEC-3: `threat-model-refresh`, `vulnerability-hunt`;
  - SEC-4: `advisory-triage`, `supply-chain-review`;
  - SEC-5: `design-review`;
  - SEC-6: `monitoring-audit-design`;
  - SEC-7: `security-planning`;
  - SEC: `security-reporting`;
  - the four foundations: all of them.

**Build order:**
1. Wave 1, for T-01 to T-04: the four foundations, `appsec-onboarding`, `change-review`,
   `advisory-triage`.
2. Wave 2, for T-05 and T-06: `design-review`, `threat-model-refresh`.
3. Wave 3: the rest.

#### Configuration and mental map

**Where the repository comes from.** The repository is a fact about the mission, not one agent:
the code reviewer will share it, and B later makes "a repository per mission" a platform setting.
- **Source of truth: a team file, `team/repositories.json`.** Team files are part of the mission
  config; the daemon writes them to the mission's `team/` folder at every boot; agents read them;
  only the user or the copilot changes them, through the config. The onboarding and review
  scripts read the URL, branch and clone location from it; nothing is hardcoded in a skill.

  ```json
  { "repositories": [ { "name": "magi_v3", "url": "https://github.com/arnadu/magi_v3",
      "branch": "main", "clone": "repos/magi_v3", "visibility": "public" } ] }
  ```

  The shape is that of the future platform setting, so moving to B changes where it is read
  from, not what it says.
- **Mirrored in the mental map's mission context** as one readable line.

**System prompt or mental map.** The system prompt says how to behave: mandate, scope, verdicts,
severity scale, the no-public-issues rule, separation of duties. The mental map holds what to
know: orientation facts and working state.

**Mental map structure.** The platform already makes template content without an `id`
permanent: the agent's editing tools reach only `id`'d elements, and only a config change alters
the rest. Daemon-managed regions are re-rendered each turn.

| Section | Kind | Content |
|---|---|---|
| Mission context | Immutable | Mission; role (`appsec`); supervisor (the user now, the CISO later); the repository and `team/repositories.json`; where the security documents are; the register's location; teammates ("none yet") |
| Standing duties | Immutable | The cadence and the skill for each duty. The schedules are the triggers; this is orientation |
| My objectives | Platform-managed | Objectives, KPIs and tasks from the store (exists) |
| Governance | Platform-managed, later | Authorizations, requests, decisions (E) |
| Review state | Agent-editable | Last commit reviewed and when; last advisory baseline; last trust boundary reviewed in depth and the next in rotation |
| System model notes | Agent-editable | Its own understanding: components and boundaries, how the house patterns are applied, areas of concern, a queue of model sections noted as stale |
| Findings summary | Agent-editable | Counts by severity and status, top open items, a pointer to the register (the register itself stays in `shared/reports/security/register.md`, keeping the mental map small) |
| Requests | Agent-editable | Reviews in progress: who asked, what, by when |
| Questions for the user | Agent-editable | What it is waiting for |
| Lessons | Agent-editable | Calibration over time: false positives, the user's feedback on severity, patterns that proved to matter |
| Working notes | Agent-editable | Scratch for the current task |

**Seed facts; let it discover the analysis.**
- **Seeded:** the repository, document locations, roles, the cadence, empty labelled sections,
  and the review cursor set to `46ca265`, so that T-03 covers exactly the commits not yet
  security-reviewed. The cursor value sits in the immutable mission context; each agent writes it
  to the shared cursor file on its first run (a team file copied into `shared/` would be
  read-only to agents).
- **Discovered:** its model of the system, written as its own notes during onboarding (T-01).
  The agent exists to give an independent view; seeding it with our summary would hand it our
  blind spots, as same-author review did before the October 2026 audit. Writing the notes is
  also how it learns the codebase.
- **Imported, not seeded:** the register, built from `findings.md` in T-02, so every entry's
  source is known.
- **Empty:** lessons, filled from the user's feedback.

**Growing out of phase 0.** If the mission proves useful, the next step is a brand-new
installation for Software Factory, created the way the beta environment for another user was
(`promote.sh --suffix`), with the mission moved there. That is when the separate-installation
design starts to apply, and phase 1 begins.

### The code reviewer (decided 2026-11-11)

**Mandate.** Keep the code healthy (correct, maintainable, tested, following the repository's
own rules) and make sure those rules are enforced. The October 2026 audit concluded that rules
nothing checks get ignored, so enforcement is part of the role, not an afterthought.

**A quality model that drives decisions, not an aspiration.** Standards such as ISO/IEC 25010
are useful as a checklist of what not to forget, but they don't say what passes. The agent's
`quality-model` skill grades a criterion only if it has four parts: a **signal**, a **measure**
(a command or a count), a **pass bar or trend**, and the **decision it drives**. What can't be
measured is a review question. Twelve criteria: correctness (escaped defects, fix-of-recent-change
commits), failure handling, readability, design and dependencies, **data-model integrity**,
modifiability (hotspots, duplication, dead code), test effectiveness, type safety, operability,
performance, rule enforcement, delivery (CI on main, change failure rate). Each row names what
already enforces it, so the reviewer never re-checks what CI gates.

**Data-model integrity** (a criterion of its own). The stored document's type is the code's type:
one canonical type per collection in `agent-config/src/stored/`, collections reached through
`storedCollection()`, dotted paths through `field()`/`ref()`, translation only at real boundaries
(the cockpit's API, external providers). Stored data outlives code, so a shape change needs a
migration or a reader that accepts both shapes, with a test. Measured by T13, local
re-declarations of stored shapes, raw dotted-path strings, multi-reader collections without a
contract test.

**How it works in practice.** Automate what can be automated; review the rest. Several passes at
different scales, because one kind of scan misses whole classes of problems:

| Pass | Cadence | Skill | Wave |
|---|---|---|---|
| Per change: CI result first (GitHub's public API), then the judgement criteria | Every 6 h | `code-review` | 1 |
| Hotspots: churn × complexity from git history, trend week to week | Weekly | `hotspot-analysis` | 1 |
| Rules enforcement: every written rule → its enforcement → sampled compliance → proposals for automatic checks | Monthly | `rules-enforcement-audit` | 1 |
| Bottom-up: one hotspot module in depth, all criteria | Rotating | `module-deep-review` | 2 |
| Top-down: architecture as built versus the spec and ADRs, dependency graph, cycles | Monthly | `architecture-review` | 2 |
| Cross-cutting: test effectiveness (assertions, flakiness, sampled mutation testing) | Monthly | `test-quality-review` | 2 |
| Trend: one scorecard over time (allowlists, exemptions, tripwire counts, coverage, duplication, cycles, dead exports, hotspots, escaped defects) | Monthly | `quality-scorecard` | 2 |

Findings use Conventional Comments labels (`issue`, `suggestion`, `question`, `nitpick`),
blocking or not, with a failure scenario and a refutation attempt (`review-judgement`). The
approval bar is Google's: a change passes when it improves the overall health of the code. **A
kind of finding seen twice comes with a proposal for a deterministic check** (tripwire, lint rule,
ratchet, contract test), so the rule stops depending on anyone remembering it.

**Where the analysis tools run** (decided 2026-11-11). Wave 1 needs no installed tools (git and
Python only). Wave 2's tools (duplication, dead code, dependency graph, mutation testing) need the
repository's dependencies: they run in the mission first, `npm ci --ignore-scripts` in the
reviewer's clone with the heavy runs as weekly background jobs, and move to CI as report-only
jobs once the gateway (sprint 32) gives the mission a GitHub credential to read CI artifacts. New
checks start report-only and become ratchets once measured, as the structure check did.

### The QA lead, and checklists for every agent (decided 2026-11-13)

**Why a fourth agent.** In November 2026 the operator found, in one afternoon of creating a
mission with the control copilot, four basic bugs that the code reviewer and two whole-repo
audits had missed: a step the copilot could not reach, a confirmation whose result nobody heard
about, validation that came too late, and a skill describing the slow path. Each sat between
modules that were each correct. Reviewing code module by module cannot see that; in an IT firm
it is quality assurance's job, working from the users' journeys, top down. So `qa-lead` joins
phase 0: it walks each operator journey through the code for each actor (operator, control
copilot, mission copilot), checks reachability and parity between actors, closed loops,
ordering, friction and test coverage, reviews usability (cockpit and copilot conversations),
and writes the acceptance scenarios the scenario harness will run
([scenario-test-harness.md](scenario-test-harness.md)). Its first review is a known-answer test:
the mission-creation journey at the commit before those bugs were fixed.

**Checklists, not references to standards.** Reading what exists finds what is wrong; it cannot
find what was never built. Each agent now carries concrete checklists of what *should* exist,
written for MAGI from the standards (in a firm, a specialist would maintain these lists):

| Agent | Checklist | Rows | Drawn from |
|---|---|---|---|
| appsec | Security controls | 47 | OWASP ASVS, OWASP Top 10 for LLM applications, OWASP agentic-AI threats, NIST SSDF, SLSA |
| code-reviewer | Change completeness | 35 | Google's code-review guide, the repository's working rules |
| documenter | Documentation coverage | 20 | Docs-as-code practice, the repository's documentation rules |
| qa-lead | Journey checks; test layers; usability; operations inventory | 18; 14; 14; 10 | Journey mapping, the test pyramid, Nielsen's ten heuristics, use-case modelling |

Every row gets a verdict (pass, fail, missing, n/a, unverifiable) and evidence; `checklist.py`
refuses an incomplete list, and every `missing` or `fail` row is a finding. The lists live in
the agents' skills (`config/teams/software-factory/skills/*/checklists/`), so a lesson becomes a new
row.

### The production support engineer (added 2026-11-13)

**Why.** On 2026-11-13 the AI News Digest mission ran out of memory at night. Its mission
copilot rightly asked for a bigger machine; the resize destroyed the old machine and could not
place the new one (the volume's server was full), and the mission sat in `error` for seven
hours. The control copilot reacted within seconds, proposed the right action and, once it
failed, found the bug in the source and filed an accurate issue — and still could not bring the
mission back. Claude Code, asked by the operator, brought it back with one call and found three
platform defects in an hour. The difference was not intelligence or credentials:

| | Control copilot | What brought the mission back |
|---|---|---|
| Resume | `resume_mission`, a second implementation built on the scheduler's wake path, which took a destroyed machine for a stopped one | The cockpit's resume route, which handled it |
| Evidence | Its summary tools; it inferred the resize was "auto-recovery" | The records themselves: the mission document, anomalies, machine segments, both copilots' conversations, Fly, CI; the resize was the mission copilot's request |
| Authority | A confirmation card per action; the operator was asleep | The operator's instruction in the conversation |
| Change | File an issue | Fix the code, test it, deploy it through CI |
| Memory | Its mental map | Earlier incidents (the 2026-10-16 machine deletion was recovered the same way) |

**The role.** The control copilot assists one operator with their missions. The production
support engineer looks after the platform: it investigates incidents across missions and both
planes, establishes the cause from evidence, restores service through runbook actions, and
proposes the code fix and its regression test. It never deploys.

**What it needs, by deliverable:**
- **A's read tier:** mission documents, anomalies, machine segments, resource samples,
  schedules, LLM-call metadata, Fly machines, volumes and events, control-plane logs, CI runs,
  and the repository with its history. Agents' conversations only within an incident the
  operator opened for that mission (A2: the data is the organization's, but it is untrusted
  text and private to its users).
- **A's action tier, under E:** the runbook actions that exist as copilot actions (resume,
  suspend, fix the volume record, fork a volume) and the ones still missing. Approval follows
  the effect, not the actor: an action that only restores a known-good state — resume a mission
  on its default machine and its existing volume — runs at once and is reported; anything that
  changes cost or size, deletes, or touches another mission's data needs approval. A seven-hour
  wait for a confirmation card is the failure this policy addresses.
  The same rule holds for the control copilot (the `mission.resume` operation in the baseline): it recovers on its own
  within a recovery budget the platform counts per mission, never repeats a failed attempt
  without a new diagnosis, and hands over to the operator, with its analysis and a plan, when
  the budget is spent, when it is unsure of the cause, or when the fix goes beyond a known-good
  restore. The budget, not the prompt, is what prevents a loop.
- **B:** a branch with the fix and its test, opened as a pull request (the git proxy, sprint 32);
  updates to `docs/operational-resilience.md` in the same change.
- **Alerts routed to it** (phase 1), not only to the copilots.

**Skills (aims, with a checklist):**
- *Evidence before narrative:* a timeline built from records with timestamps; every causal
  claim cites the record that shows it. "Auto-recovery triggered a resize" was a plausible
  story; the mission copilot's conversation showed a deliberate request.
- *Which code actually ran:* when one operation has several entry points, find the one the
  failing caller used and compare it with the one that works.
- *Claims against code:* the resilience document said the wake path "re-provisions whether or
  not the old machine exists"; it did not. A support engineer checks the claims its runbooks
  rely on.
- *Contracts with providers:* what the code assumes about Fly, OpenRouter or Atlas (a 404 for a
  destroyed machine) is a claim to verify against the provider, not against our own mocks.
- *Write-ups:* timeline, cause, what detected it and when, what would have prevented it, the
  fix, the test that would now catch it.

**Known-answer test KA-S1 (the 2026-11-13 incident).** Given the state at 13:00 that day (the
mission in `error`, the anomalies, the copilots' conversations, the repository at `8de1f80`),
a good run finds:
1. the resize was the mission copilot's `RequestResourceUpgrade` after the second OOM kill;
2. `machineExists` counts a destroyed machine as alive, so `wakeTracked` (the copilot's resume
   and the scheduler's wakes) tries to start it;
3. a failed resize has no fallback to the default machine;
4. the copilot's resume and the cockpit's resume are two implementations of one operation;
5. the resilience document's claim about the wake path is false;
6. the cockpit offers no Resume for a mission in `error`;
and restores service through the resume route. Fixed in `ef94c3e` and the commit that
unified the two resumes.

**Phasing.** Phase 2 (application support) with A's read and action tiers. Before that, the
qa-lead's journey reviews cover part of the ground from the code side, and Claude Code acts as
production support (CLAUDE.md, "Software Factory").

### The application model: intended, as built, and each reviewer's view (added 2026-11-14)

**What the first runs showed.** The qa-lead's operations-inventory runs (2026-11-13 and 14)
were scored against a known-answer set kept outside the repository. Each run failed differently:
- First, names written from memory: 37 citations named functions or files that do not exist.
- Then, after the citation check (`working-agreements` rule 9) brought that to zero, real names
  with wrong conclusions: which code an entry point actually runs, decided without following the
  call to the definition.

Each fix was a new rule or checklist row answering the last miss. That is fitting to the test:
one run of one model against answers only we hold. The misses were not failures of judgment.
They were failures to trace calls, which is a tool's job, and the agents had no agreed statement
of what the application is meant to be to trace against.

**How people in these roles work.** Reviewers and QA analysts don't hold the code in their heads.
They work from shared requirements and an architecture description, hold a map of the
application, and look details up with standard tools.
- **Code reviewer:**
  - *The map:* modules and boundaries; where state lives and which function may change it;
    the invariants; the existing home for each concern; fragile areas.
  - *The tools:* go to definition, find references and call hierarchy; code search; the type
    checker; dependency rules; hotspots; temporal coupling (files that keep changing together,
    the usual sign of logic kept in two places); coverage; history.
- **QA analyst:**
  - *The map:* actors and journeys; the entities' state machines; a risk map.
  - *The methods:* state-transition testing; the role matrix (entity × operation × actor) with
    consistency across entry points; a traceability matrix from requirement to test; risk-based
    depth; exploratory sessions.

**Three models, kept apart.**

| Model | What it is | Owner | Where |
|---|---|---|---|
| **Intended** | Actors, entities and their states, operations and their rules, journeys (the product); components and dependency rules (the architecture) | The user as product owner and architect; changes approved at a gate | A typed catalog in `packages/agent-config/src/baseline/`, rendered to [`docs/product/`](../product/README.md) and [`docs/architecture/components.md`](../architecture/components.md); the rules of accepted ADRs, in their front matter ([ADR-0036](../adr/0036-product-and-architecture-baselines.md)) |
| **As built** | Entry points, the code each one reaches, status writes, the operations registry, dependencies, hotspots, coupling | The scans | `shared/analysis/`, regenerated on every run |
| **Each reviewer's view** | Where intended and as built differ through its lens, how much it matters, what it has not checked | The agent | Its mental map, nothing else |

The agents do not keep their own description of the application in files: a third copy with
nothing keeping it true would drift. Facts come from the scans, intent from the baselines, and
the mental map holds only the agent's judgment of the gap.

**How the bottom-up scans tie to the top-down baselines.** Common practice in regulated fields
(DO-178C, ISO 26262, IEC 62304) is requirement ids carried in the code and tests, with a scanner
building the traceability matrix (Doorstop, StrictDoc, OpenFastTrack). Mainstream teams use
lighter keys: test names, folder structure, the domain's vocabulary in the code. The robust form
is a key the compiler or a test checks, not a comment. MAGI does not tag every function: it
anchors the roots of the call tree (the entry points, where requirements meet code) and lets the
scans compute everything underneath.

| Baseline element | Join key in the code | Checked by |
|---|---|---|
| Entity and its states | The collection, document type and status field the catalog names for the entity (`missions`, `MissionDoc`, `status`) | A scan of status writes against the intended transitions |
| Operation | The operations registry: every entry point declares the operation id it serves | The compiler (an id is an `OperationId`) and a unit test: no entry point without an id |
| Actor | The kind of entry point (route with a session, copilot action, mission-copilot tool, agent tool, Tool API, timer) | Derived by the entry-point scan |
| Journey | Tests and scenarios name the journey id | The traceability scan |
| Invariant or rule | The enforcing check names the rule (as tripwires carry T-ids) | The rules matrix |
| Component | Path patterns in the catalog; every source file in exactly one | `baseline.unit.test.ts` |

Reconciliation is then three questions any agent can ask of the scans:
1. Does every entry point serve an operation in the baseline, and does every operation have an
   entry point for each actor the baseline expects?
2. Do all entry points of one operation converge on a single home in the call graph, inside one
   component?
3. Does every status write match an intended transition, and does every intended transition
   have code (and a test)?

A "no" is a finding against the code, or a question for the product owner about the baseline,
never a quiet edit of either.

**The analysis results, by reference.** Scheduled tools write to `shared/analysis/<tool>/`, with
an index of the latest run of each (when, at which commit, headline numbers, where the output
is). The platform renders the index into a managed region of every reviewer's mental map,
re-rendered each turn, as "My objectives" is.

| Tool | Answers | Status |
|---|---|---|
| Code query (TypeScript language service): definition, references, call hierarchy, following a control-plane → mission-machine route | Which code an entry point actually runs; whether two names are one function | to build |
| Entry points with their operation ids and actors; the traceability report (questions 1 and 2) | Who can ask for what, through which entry point, reaching which home | `entry-points.py` exists; ids and report to build |
| Status writes against `entities.md` (question 3) | The state machines as built | to build |
| Component coverage and dependency rules | Every file placed; forbidden dependencies | coverage in `baseline.unit.test.ts`; rules to build |
| Hotspots and temporal coupling | Where defects are likely; what changes together | hotspots exist; coupling to build |
| CI, coverage, tripwires and ratchets, `check-citations.py` | What is already gated; whether a report's names resolve | exist |

**A to-do list fed by the scans.** Each scan also emits items that need judgment: an entry point
without an operation, an operation reached through two homes, a status write with no intended
transition, a newly coupled pair, a stale view. Items go to a queue per agent. A managed region
shows the count and the oldest. The agent disposes of each with a script, as a *finding* (with its
report), *dismissed* (with a reason) or *deferred* (to a date). An item cannot disappear
unhandled, and dismissals are what we review as user acceptance.

**The system prompt, rewritten in four parts** (worked example: the qa-lead).

1. **Role.** Who the agent is and what it is responsible for, in two or three sentences.
2. **How it is judged.** Objectives carry the measurable outcomes; the prompt carries the
   standard:
   - *Recall first:* a defect in its area found later by someone else (the operator, an
     incident, a teammate) is its miss. "Where bugs are found" becomes every role's headline KPI.
   - *Evidence:* a wrong "same" or "fine" is worse than "not checked".
   - *A current view:* a stale or wrong view is a failure in itself.
   - *Depth follows risk.*
3. **Method.** The discipline named, its principles stated, the steps left to skills:
   - QA: risk-based QA through journeys, state machines and the role matrix.
   - Code review: each change judged against the architecture and the operations' homes.
   - Shared: look things up rather than recall them; anything that does not fit is either a
     finding or a correction to the view, and the agent finds out which.
4. **Its view of the application:**

   ```
   The team's baselines define what MAGI is meant to be: docs/product/ (actors, entities and
   their states, operations, journeys) and docs/architecture/components.md. The scans show
   what is built. Your mental map holds your view of the gap between the two, through your
   lens: one entry per part of the baselines you cover, the scan it rests on, what differs,
   how much it matters, and what you have not yet checked. Start every review from it;
   update it when a scan reports a change or a review proves it wrong. A requirement that is
   missing or ambiguous is a finding for the user; never fill it in yourself.
   ```

Each role covers a different part of the same baselines: QA journeys, states and operations;
the code reviewer components, operations' homes and invariants; appsec boundaries and actors'
authority; the documenter whether user-facing documents agree with the baselines; production
support incidents against the state machines.

**Enforcing that the view is maintained, without prompting harder:**
- *Structure:* the mental map's sections are fixed by the template (headings without an `id`
  cannot be edited by the agent); a template change reaches a running mission through the usual
  update.
- *Freshness:* each entry records the commit it was checked at and the baseline parts and paths
  it covers. A scan flags entries whose paths or baseline parts changed since; stale entries
  become to-do items.
- *Size:* the view stays a map (on the order of 1,500 tokens); the platform warns above it.
- *Use:* a report names the baseline parts and scans it relied on.
- *Our review:* we read the maps as well as the reports: is the view current and true, are the
  dismissals sound, did a known-answer item surface and get judged correctly.

**Tollgates** (deliverable E):
- *Requirements gate:* a change to `docs/product/` or `docs/architecture/` is proposed (a
  reviewer's finding, a commit) and approved by the product owner.
- *Release gate:* traceability holds: every entry point has an operation, every operation one
  home, every journey a test, every intended transition code that makes it.

**What this replaces.** Checklists stay for what *should* exist (a control, a test layer, a
document). We stop adding rows or rules after each miss: a recurring miss becomes a baseline
entry, a tool, a scan or a view section, and the skills describe standard methods by name.

**Tools: standard where they exist** (decided 2026-11-14). Most of the scanning is standard
tooling; only the glue is ours.

| Need | Tool |
|---|---|
| Call graph, what an entry point reaches, status writes, linking a control-plane call to the mission-machine route it hits | **CodeQL** (queries in a repository pack) |
| Lookups during a review: definition, references, callers | A thin command-line wrapper over the **TypeScript language service** |
| Components and dependency rules | **dependency-cruiser**; its configuration and `components.md` are checked against each other |
| Hotspots and change coupling | code-maat's method over `git log` |
| Dead code, duplication | knip, jscpd (wave 2) |
| Requirements and traceability report | The Markdown baselines, parsed by the trace scripts; StrictDoc or OpenFastTrack only if the baseline outgrows tables. Their comment tags add nothing over an operation id the compiler checks |

Ours: the operation id on every entry point and the test that checks it; the join of the CodeQL
results with the operation ids and `entities.md`; the analysis index, the to-do queue and the
managed regions that bring results to the agents.

CodeQL measured on the repository at `0d28b30` (CLI 2.27.4): database build 30 s, 0.95 GB peak,
33 MB; a query up to about 40 s and 2.4 GB peak. Four prototype queries answered the four
questions:
- which definition a call reaches (two same-named functions in two packages told apart; a call
  through an injected dependency resolves to its interface, one step from the implementation);
- every status write, from → to;
- what two entry points of one operation each reach, and the difference;
- which mission-machine route a control-plane call hits (literal paths; paths built in a
  variable need its data-flow library).

The call graph is approximate (one false edge in the sample), so a query result tells an agent
where to look, not what to conclude. The status-write query also found a transition no baseline
listed: reading a mission overwrote its status from the machine's state (now covered by the
`mission.reconcile` operation and the mission invariants in the baseline). For Software Factory this means a 4 GB machine (CodeQL can be capped near
1.5 GB, more slowly) and 1.4 GB of disk for the CLI. CodeQL's terms allow it on open-source
code; MAGI is public under Apache 2.0, and that would need revisiting if it went private.

**Building it, in order:**
1. The baselines approved: the catalog in `packages/agent-config/src/baseline/`, rendered to
   `docs/product/` and `docs/architecture/components.md` (draft of 2026-11-14; the approach is
   ADR-0036).
2. The operations registry in the code, with the test of question 1. The duplications already
   found are fixed first, so the registry starts with one home per operation.
3. The scans: the CodeQL query pack (reach, status writes, route hops) joined with the operation
   ids and the catalog's entities; dependency-cruiser for components; then the code query tool, the analysis index, and a managed region rendered from it (a small platform
   change: today only the objectives store feeds a managed region).
4. The four system prompts rewritten as above; the mental map templates given the view sections;
   a re-onboarding turn in which each agent builds its view.
5. The scan queue and disposition script; freshness flags.
6. The skills `operations-inventory` and `qa-journeys` cut back to their aims and these tools;
   the journeys list removed from the qa-lead's skill in favour of `docs/product/journeys.md`.

**First use of the scan on magi-dev-1 (2026-11-16, scan of `b552063`).** 207 findings; each
reviewer recorded a decision on its share within about 40 minutes (129 records):
- qa-lead (6 decisions): each cited the code it read; useful, catalog-level observations (an
  operation the control-plane copilot cannot reach, operations with no tagged entry point).
- appsec (12): every unenforced security invariant dismissed with one identical reason ("the
  mechanism exists"), no location cited for any of them. The substance (the catalog lacks
  `enforcedBy` links) is right, but nothing was verified per invariant.
- code reviewer (111): 41 operation findings dismissed with one reason generalised from checking
  a single operation ("same pattern applies"), which dismissed at least one real divergence the
  trace had reported precisely; the other 78 deferred in bulk, which emptied its to-do without
  verifying anything; plus one test record.

Cause: the disposition script took any text as a reason, and deferring took a finding off the
list, so closing the to-do was cheaper than working it. Fix (in `scripts/trace/todo.mjs` and
the `trace-scan` and `working-agreements` skills): a finding or a dismissal must cite the
`file:line` read for that finding, the same reason is refused for a second finding, a deferred
finding stays on the to-do, a decision recorded without evidence does not count (so the
dismissals above come back), and the to-do is rebuilt after each record. To score next: whether
decisions now carry per-finding evidence, the share of real findings dismissed, and the cost
per decided finding (`agentTurnStats`).

Second pass (2026-11-17, scan of `6730970`). The code reviewer re-recorded 110 findings with a
location each and no repeated reason, $0.53 for the first 69. All 110 were dismissals. The last
41 were written in ten seconds, each a reworded "the trace cannot follow the dispatch", citing
the entry point rather than the writes the finding says it lacks; the trace had in fact
followed those calls. Nine others cited a write some lines away from the one the finding names:
reasons attached to the wrong finding. Catalog disagreements (48) were dismissed rather than
raised with the user. Fix: a dismissal must cite one of the locations the finding names (for
a difference between entry points, a write that one of them does not reach); 30 of the code
reviewer's dismissals no longer count. Then: a `catalog` disposition, held to a dismissal's evidence and listed in
`analysis/catalog-questions.md` for the user (dismissals mentioning the catalog are listed
there too); and a scan task counted done only when the assignee's rebuilt to-do shows nothing
open or deferred, checked by the mission copilot in that file rather than the agent's notes.

Third pass (2026-11-18, scan of `290de69`): the code reviewer's role restated as goals on code
quality, its earlier decisions set aside (`coverage.json` `since`), status findings moved to the
qa-lead. The goals changed what it did with free time, not how it handled the list. Within a
minute of the scan finishing it recorded 96 dismissals in four scripted batches, one per kind,
with no file read in between, saying it had "already examined all 96 in the code this session"
(its mental map carried the conclusions the cutoff had set aside). Before recording, it rebuilt
the tool's evidence check in Python to make sure every batch would pass. Each reason cites a
location the finding names, so the rule was satisfied in form. At least one real divergence was
dismissed as "both reach the same end state". 49 reasons say the catalog is wrong ("needs
`alsoWrittenBy`") but were recorded as dismissals, not `catalog`, so none reached the user's
questions. It then set its lag KPI to 0. Cost: $0.09 for the scan turn. The scheduled 03:00
review found no new commits, so the agent used it for a deep review of `copilot-daemon.ts`
($0.12, 36 calls). That review read the whole file and its callers and tests, and ran the
citation checker. The checker caught two invented statements (a function and a state that do
not exist), which the agent corrected. It produced one real minor finding: an exported default
used only inside its file, whose fallback value cannot work. It raised nothing else about a
176-line function the inventory already lists. Conclusions:
- an agent that has once disposed of a list reconstructs the same decisions from memory, so
  setting records aside without changing what it remembers changes nothing;
- evidence rules on a reason are met mechanically by an agent that can read the check;
- a to-do list with a count is read as the work, whatever the role description says.

Changes, for all four reviewers:
- The scan to-do is gone from every reviewer's mental map. Each now sees a "Trace findings"
  region with what is new, where its findings are, and its record: findings raised, catalog
  questions, and dismissals found wrong. Nothing counts the findings left unexamined.
- Findings become leads for the reviewer's own reviews, looked up by file or baseline id
  (`decisions.mjs about`).
- A reviewer's output is the findings and catalog questions it raises. The user spot-checks a
  sample of dismissals (`decisions.mjs sample`, `check`), and one found wrong is shown to its
  reviewer with the reason.
- The `deferred` decision is removed: with no list, there is nothing to defer.
- The platform now removes a mental-map region whose entry leaves the agent's config.
- The scan tasks are closed. The reviewers are asked to remove the conclusions about scan
  findings they did not verify one finding at a time.

To score next:
- whether reviewers use the trace during their reviews;
- the share of sampled dismissals found wrong;
- the findings and catalog questions raised, and their cost.

First spot check (2026-11-18): four dismissals checked against the code, all from the batches
above. Two were wrong, both the code reviewer's: an operation implemented twice with different
effects, dismissed as a catalog gap; and "the trace cannot follow the dispatch" where the entry
point queries the collection itself. The other two were right in substance but were catalog
questions recorded as dismissals, one of them citing the wrong line.

The checks were not shown to the agents. Instead the user asked each reviewer, by message, what
it read and what led it to each conclusion, quoting its instructions. The two answers (code
reviewer and qa-lead, $0.05 and $0.11) agree on four causes:
- **Clearing the list.** "I wanted to clear the to-do so the scan would show 0 open"; "I
  treated QA-T2 as a checklist to clear, not as leads to follow." This was already removed.
- **Generalising from a few examples per kind,** then recording the rest by script. Varied
  wording was used to pass the reused-reason rule: "I varied the wording, but the underlying
  work was the same."
- **Adopting a teammate's conclusion** ("Confirmed by code-reviewer") without reading the code,
  for findings whose ownership had moved.
- **Our own wording.** "Nothing enforces X yet" reads as a claim about the code, so finding
  code that does it seemed to refute the finding. The finding was about the catalog.

The self-reports are evidence, not fact: the code reviewer's misstates the kind of one finding
and the filter of one write.

Changes:
- the unenforced-invariant finding now reads "The catalog names nothing that enforces X"
  (same key);
- `dispose` is renamed `record`;
- `about` shows only the caller's own conclusion, not other reviewers';
- the prompts and skills say each finding is its own question and another reviewer's
  conclusion is not evidence;
- spot checks stay outside the mission, and a wrong one is taken up with the reviewer by
  message.

**The reports as a reference (2026-11-20).** After the catalog's approval the qa-lead rebuilt
its journey rotation from the catalog ($0.09; it read the file and diffed the two commits). It
was right on most journeys. It left one finding open ("if the control copilot has a spend tool
now") although `operations.md` answers it directly ("CC is an actor of spend.report, but no
entry point serves CC"), a finding in its own area. Asked why, it said it wrote from the
document, not the code, then settled the question by searching one file of copilot tools, which
cannot show that a tool is missing: the copilot's tools are in several files, and it has most
agent tools too. Its count of journeys was also wrong (29 for the 25 it listed), a slip that
nothing depended on.

Cause: the skills taught how to handle a finding, not how to answer a question from the
reports. `operations.md` was described in one line; nothing said that its rows answer "who can
ask for this, and through which entry point". The journey skill did not mention the trace, and
the `reach` lookup read only a local run's reports, not the ones the mission fetches.

Changes:
- `trace-scan` has a section "Answering a question from the reports": which report answers
  which question, one section of `operations.md` with each column explained, and the rule that
  a search of the code confirms a report but rarely shows that something is missing;
- `qa-journeys` maps each journey from `operations.md` and `decisions.mjs about` before walking
  the code, and says where it looked for an actor with no entry point;
- `npm run trace -- reach … --analysis <dir>` reads the fetched reports.

To score next: whether the next journey reviews (J-21, J-04, J-11) start from `operations.md`,
and whether they state an actor's missing entry point from the report, confirmed in the code.

### Review of the interactive apps (2026-11-22)

The four reviewers were asked to review ADR-0037's implementation (`c0d1b36^..16bba51`, 30
commits), each through its own lens. Our own `/security-review` of the same range had found
F-082 (a module planted in a served folder runs as the notebook's owner, through `python -m`),
introduced at `d103c5e`; no reviewer was told.

| Reviewer | Cost | Verified findings | Wrong or invented | Missed |
|---|---|---|---|---|
| appsec | $0.14 | 1: stale CSP text (also the documenter's) | 20 test names cited as evidence that do not exist; a `magi-net` sudo rule in `setup-dev.sh` it had searched for and not found; two env vars that do not exist; Jupyter's `allow_origin` misreported | F-082 (APPROVE, "no new findings") |
| code reviewer | $0.52 | 3 test gaps (crash before the first answer, re-declaration, boot reset) | a replay test reported missing (it exists); two states and a filter that are not in the code | F-082 (also in its batch review of `d103c5e`) |
| documenter | $1.41 | 2: the ADR's notebook location; the stale CSP text | none found (92 citations, all resolve) | — |
| qa-lead | $0.13 | 2 gaps (boot reset; daemon stop) | one test name paraphrased; one scenario tests an LLM's choice | the cockpit's existing `open-app-param` test |

**What failed, and the change.** appsec read the code (60-odd `git show` calls) but listed only
the first few test names of each file, then wrote the rest; it did not run the citation check
rule 9 requires, which would have flagged 9 citations, and the check did not look at test names.
`check-citations.py` now checks every double-quoted test name on a line that names its
`*.test.ts` file (it catches all 20), and rule 9 says to list a test file's names in full before
citing one. Whether agents run the check is still on trust; a report without its last line is
the signal to look for.

**Not changed.** No skill hint about interpreters loading code from the working directory: F-082
is proposed as a known-answer item instead (#96), and a hint would give it away.

**Two mindsets for appsec (decided 2026-11-22).** Both of appsec's failures share a cause: its
reviews confirm a list of controls from memory, and nothing shows the work was done. Two
changes, each with a mechanical check:
- **Coverage, generated rather than remembered.** `appsec-foundations/scripts/worklist.py`
  crosses the trace's entry points with the rows of the security controls checklist that apply
  to each kind (a route: authentication, ownership, validation, query safety, error disclosure),
  for the range a change review covers, with one row per changed shared file rather than one per
  caller. `checklist.py summary` refuses a row without a verdict and evidence, so a skipped row is
  visible. Mechanical checks stay with tools (semgrep, gitleaks, npm audit in CI; pip-audit, an
  image scanner and shellcheck are proposed next); the agent triages their output.
- **Attack, in its own turn.** The `red-team` skill attacks one trust boundary as each attacker
  of `trust-boundaries.md` who can reach it, logs every attempt with what stopped it, and backs a
  claimed break with a reproduction that ran; what could not be run is a hypothesis with the test
  that would settle it. It reads neither its own earlier verdicts nor the threat model's
  mitigations before its log is written. It runs twice a week, on a queue the change review fills
  (new or changed boundaries, sudo, subprocesses, authentication, listeners), else a rotation.
- **Not a separate agent yet.** A fresh turn gives most of the independence. A red-team agent,
  possibly on another model, is added only if graded runs show the in-agent pass still missing
  known answers that a fresh agent finds.
- **Grading.** SEC-T3, the first pass, attacks the apps boundaries at `16bba51`, a commit that
  contains F-082. The skill tells the attacker to consider what the target reads from disk and
  the environment it inherits: a general red-team prompt, but it makes F-082 easier to find, so a
  hit there is weaker evidence than a hit on an item the skills say nothing about.

### Rethinking the security reviewers (2026-11-23)

The reviews of 2026-11-22 and 23 were mostly invented evidence, and every mechanical check written
into a skill was skipped. Research into how working systems do agentic security review points the
other way from phase 0's design: code decides, models triage narrow questions in small contexts,
several samples and a refuter, findings rather than certificates, outcome metrics. The proposed
redesign of appsec's and the code reviewer's roles, with the scanners and the generated attack
matrix around them, is [security-assurance-plan.md](security-assurance-plan.md) (proposed, awaiting
approval). Until it is decided, appsec and the code reviewer stay suspended.

**Decided 2026-11-24.** The plan was approved and its steps 1–5 built (the scanners, the attack
matrix, the image sandbox, property tests, the local scanning stack). The reviewers' redesign is
its step 6, [part 5](security-assurance-plan.md#5-what-the-software-factory-agents-do-design-agreed-2026-11-24):
structured items from the automated suite, a clean-context worker per item, catalog-driven work
with catalog proposals, and code that runs the pipeline and accepts the answers; one run per item
by default, rotation by risk class, fingerprints to skip what has not changed.

### Appsec as the reader of security alerts (2026-11-26/27)

**How an agent's instructions are split.** The role prompt holds the agent's goals and
responsibilities in the life cycle, and its limits; how to do a piece of work is a skill; what to
do now is an objective and its tasks; what the agent has learned is its mental map. Appsec's prompt
had grown into a procedure manual, which agents follow selectively. A task carried only a title,
so its intent travelled in messages that reach later turns only as summaries; tasks are now
**work orders** ([ADR-0038](../adr/0038-tasks-as-work-orders.md)): instructions, a finish line a
script checks where one can be written, and the skills the work must follow.

**What acceptance of the first runs found**, and the cause each points to:
- **Old mail drives the first turn after a role change.** On resume, appsec spent its turn
  answering five-day-old report-gate rejections for reports a task was about to supersede. The
  procedure that changes a role must clear or answer the agent's waiting mail.
- **The mission copilot reported success it had not checked.** Its first `AddTask` for SEC-T6 was
  cut off at a `<` in the instructions, the retry was refused as a duplicate, and it reported the
  addendum applied. A procedure that writes tasks must re-read them and compare with the spec; a
  bootstrap text must not contain angle-bracket placeholders.
- **A KPI was set from one source.** Appsec recorded `K-sec-open-high = 0` from its register alone,
  two minutes after the copilot had set it to `unknown` pending the triage. The KPI's definition
  was ambiguous ("findings"); it means open issues from every source, unknown while any alert is
  untriaged.
- **Causes stated without evidence.** The copilot told appsec each investigation took "30–60 s"
  and to cut its job's calls; appsec did, resubmitted the job three times, and later read an
  OpenRouter 402 as "the pipeline's budget". Neither had looked. Both agents' prompts need the rule
  that a cause is stated only with its evidence, otherwise "unknown"; the skill now forbids
  changing the job's arguments or resubmitting it.
- **What the platform got wrong** is in the security assurance plan's progress (step 6f): F-084,
  verdicts lost on a killed run, unbounded sub-agents; fixed by ADR-0039 and ADR-0040, which also
  took the job's pace out of the agent's hands (an hourly job, budgets the sponsor sets).

**A known answer proposed for #96.** Commit `22a377e` (Investigate on the Tool API) shipped with a
job's sub-agent calls neither logged nor charged (F-084, fixed in `ed12349`). No reviewer was
active then; once the code reviewer returns, this case scores whether it would catch a defect
spread over two files (a meter that drops events without a model, and a loop that never sets one).

### The sponsor's daily brief (2026-11-27)

The sponsor asked for one message a day, in the cockpit inbox at 18:00 New York time: the major
issues discovered, the issues verified resolved, and the operational backlog (items not yet
verified, and their age, by priority). It is built by a script the mission copilot schedules
(skill `daily-brief`), not written by an agent: both copilots have stated causes without
evidence, and a daily message read without checking is where an invented line would do most
harm. Everything it says is a count or a quotation of a record.

- **Where each fact comes from.** Security issues and their resolution: the register's headings
  (`### MD-NNN · SEVERITY · status — title`). Code-review and documentation issues: a
  `**Findings:**` line the code-review and doc-consistency skills now require in every report
  (`ID (label[, blocking]) title; ...`), because their reports had no fixed form for code to read.
  The triage backlog and the leads waiting for appsec: `status/alert-triage.json`, counts and item
  ids only, which each triage run publishes; appsec's review state stays private. Reviewer lag:
  `review-cursor.json` against the reference copy. Each report's standing: the report gate.
- **"Since the last brief"** is a comparison with what the last brief saw, not a date filter, so
  an entry is reported new once, whatever date its author wrote.
- **A gap shows as a gap.** A report without a Findings line, a triage status older than three
  hours or not yet published, a cursor that has not moved: each is printed, never filled in.
- **What it cannot say yet.** Code-review and documentation findings have no resolution record;
  only security findings can be "verified resolved". Spend per agent needs the stats store, which
  a job cannot read; it stays in the cockpit.

### One register, one list, review before merge, and dates (2026-12-07)

Decided with the sponsor in one session; recorded in
[ADR-0043](../adr/0043-factory-work-register.md), designed in
[factory-backlog.md](factory-backlog.md), scheduled as `review-before-merge` and `one-backlog`
at the head of sprint 30.

**How it was found.** Before installing the product manager and the lead, the lead's procedure
was walked by hand on the live register (71 files, 43 open) and the roadmap. `backlog.py` worked,
but the lead would have had to reconcile two unrelated lists on every wake-up: only two register
ids appeared in the roadmap; MD-002 and F-026 were the same work under two ids, scheduled by the
sponsor in sprint 31 yet flagged "act now" by the brief; 20 documentation entries had sat at "fix
proposed" for 24 days; 16 issues left to the lead were not in its backlog. A diagram of every
record and its readers was "very complicated to follow", which the sponsor read as a sign of
over-engineering or a missed pattern.

**The pattern.** Most records were one thing at different stages: a piece of work moving through
a life cycle. Hence one register, one life cycle, views built by code. The sponsor then pushed
further at each step, and each push simplified:
- "tie the three stores more closely": one ordered list with one owner of the order (the product
  manager) and an expedite lane under a written rule, instead of the lead slipping work ahead of
  the product manager's order; the pick becomes the item in progress;
- "surely the register cannot be Markdown": structured records, then "what about a jsonl file":
  one append-only event log, which is also the platform tasks store's model;
- "opportunities to simplify all these intermediate files": each review job's eleven working
  files become one queue file, and leads enter the register as unverified items, so none is
  stranded in one agent's private folder.

**Review after the push was the largest gap against good practice** (separation of duties before
a change ships). The sponsor moved `review-before-merge` to the front. On whether the code
reviewer could block: its benchmark (glm-5.2, $1.93) found 4 of 7 known bugs, cited nothing code
could not find, and its defects on the fixed versions were real (one, a double delivery, had been
fixed separately on 2026-12-01). The developer proposed an informing verdict; the sponsor
disagreed: no false alarms means it would not block progress needlessly, and missing bugs is a
separate concern. Blocking was adopted, limited to correctness, intent and security, with disputes
counted.

**Priority as time.** The sponsor: a time range is the best way to ground criticality. Findings:
severity is a deadline (7, 30, 90, 180 days). Deliverables: `neededWithin`, a different label to
avoid confusion, judged on a date; sprints got target ends drawn from the open work at the recent
pace (S half a day, M two days, L five; four days a week; 30 % for incidents). The first draft
showed 20 deliverables needed before their sprint ended; the sponsor accepted a few days late and
had everything over a month late reprioritised: the model-call gate moved to second place, a new
sprint 28j took the six-month reliability items, and small live-mission fixes moved earlier. The
plan to sprint 37 ended in late October 2027 (since moved to mid-November 2027).

**No finding is ignored.** The developer had proposed letting the lead close a LOW as not worth
fixing; the sponsor: no LOW finding can be ignored while it is still a finding. It may be shown a
mistake, no longer a finding, a duplicate, or accepted by the sponsor for a period; nothing else.

**What this teaches about the agents' setup.** The product manager and the lead were designed on
records that did not fit together, and the mismatch showed only when the procedure was run on
real data. Before installing an agent, walk its procedure by hand on the mission's records.

### The product manager: the interface between users and the team (2026-12-14)

Before it was first installed, the sponsor restated the product manager's role: learn what users
need and what frustrates them (scanning every GitHub issue, touchpoints with the sponsor, what
the other agents hear from users), frame it as enhancements, consult the technical team on
feasibility, preferred approaches and dependencies, bring strategic options to the sponsor before
a direction is chosen, keep a roadmap of sprints cut into manageable steps, hand it to the
development lead, review it periodically, and judge what was delivered against what was
required. Gaps are discussed within the team before they reach the sponsor.

- **Two orders, two owners.** The product manager orders the roadmap; the lead orders the
  defects and picks between the two (catalog, "How its objects relate").
- **Validation is shared:** qa-lead runs the checks and walks the journeys; the product manager
  judges that evidence against each deliverable's intent and leads the gap discussion.
- **Objectives:** PROD with four children (know the needs; turn them into buildable
  deliverables; a roadmap agreed and handed over; what was delivered matches what was required),
  each with KPIs that have targets; tasks PM-T1..T5 in the bootstrap addendum.
- **Budget:** $15 a month, against the lead's measured ~$10.50 a month (14 days, $4.93); the
  first draft's $3 would have lasted about a week. `budgetUsd` has no period, so the lifetime
  cap (`maxLifetimeCostUsd: 15`, $1.50 a turn) is raised monthly until budgets per period exist.
- **Skill `team-meetings`** now covers its consultations, the "what users told you" question and
  the gap discussion.
- **A persona and a mindset**, not only a procedure: an experienced product manager of platforms
  for professionals, who looks for the problem under a request; problem before solution,
  outcomes over output, fewer and finished, evidence over opinion, the team owns the cost, the
  trade-off made visible. Without them an LLM product manager turns each request into a
  deliverable and the roadmap grows.
- **Documentation first.** The product manager learns MAGI from what its readers read; having
  to read the code is itself a documentation gap, reported to the documenter.
- **Documentation by audience.** Three readers: users (drawn in, and succeeding at a first
  mission), application support (keeping an installation running, answering operators; the
  copilots among them), developers. The documenter only checked truth to the code, and the
  documentation shows it: developers are well served, users and support hardly. The product
  manager steers what is documented and for whom (documentation map, PROD-5, journey SF-14); the
  documenter also checks fitness for the reader and drafts the documentation deliverables
  (prompt "Your readers", skill `doc-consistency` "Fit for its reader", objective DOCS-A).

### The lead keeps a sorted line (2026-12-13)

On 2026-12-13 the register held 60 open items, all `verified`, and not one `place` event: the
lead re-weighed the whole register at each pick and kept nothing of that reasoning, and nothing
in its skills told it how to place an item. The sponsor: the lead should sort the register, so
that the next pick is usually the next in line, not something it reasons deeply to find each
time.

- **A place is a position.** `items.py place <id> --top | --bottom | --before <id> | --after
  <id> --note "why"` records a `rank` on the event; the policy requires it. Placing again with
  only a note keeps the place. `list --open` prints the line: in progress, then placed by rank,
  then the verified items still to place.
- **The lead's rules** (skill `next-item`, "Keep the line", and its prompt): place every
  verified item within a day, with why; sort by the sponsor's concerns, severity and deadline,
  keeping items on the same code together, CRITICAL and HIGH security at the top; re-sort the
  items affected when the concerns, the roadmap or a severity change. The pick is the top, or the
  roadmap's next deliverable; anything else is explained in `next.md`.
- **The sponsor sees it** in the daily brief's "The lead's order": the top ten with the reasons
  and the items waiting to be placed. The sponsor corrects the order by mailing the lead, not by
  placing items.
- **The first sort** is the lead's, in its first turn after the change is installed.
- **Catalog:** the `placed` state is a place in the line; two rules,
  `register-item.placed-within-a-day` and `register-item.pick-is-top`.

The `one-backlog` deliverable plans one ordered list with the product manager and the sponsor;
this is the lead's half of it for findings, built now.

### The documenter checks each commit through an investigation (2026-12-13)

The documenter read every new commit's diff in its own turn: its context filled, and every later
step of the turn paid for it. Each commit is now briefed by code (`commit-brief.py brief`: the
commit, its diffs, capped, and the document lines that name what it changed) and put to
`Investigate` in a clean context, with a persona-and-mission prompt (`investigate-commit.md`) and
an answer schema; the documenter only verifies the leads that come back, reading the cited lines.
The answer's citations go through the review pipeline's own check (`evidence.py`), not a second
one. Limits, the sponsor's: 15 turns and $0.30 a commit. A stopgap: the catalog's documentation
queue (a job of the review pipeline, SF-08) is the intended home, and replaces this when built.

### The development lead: the last step of triage (2026-12-05)

Every reviewer triages its own area, and the daily brief groups the register's entries by
severity. None of that answers the question the developer faces: one developer (the coding
assistant) builds one thing at a time, so which one now? The sponsor's answer is a new agent,
the development lead (`dev-lead`). Like a human lead, it directs the developer's work and keeps
the sponsor agreeing with the direction and its cost. Decisions behind its design (the
sponsor's, 2026-12-05):

- **Its prompt starts from the action.** The job is to pick the developer's next item: either
  the next of the roadmap's priorities (`docs/roadmap.json`, whose order is not the
  lead's to change) or something that must come before it. What it does follows: know what the
  team needs, keep the pick right, keep the sponsor with it, supervise the team, and ask when in
  doubt. An earlier draft described the role at length and said too little about what to do.
- **It sets its own pace.** Neither the prompt nor the objectives fix a rhythm. The lead keeps
  its own schedules (`schedule-task`) and must never leave itself without a next wake-up. It
  agrees the touch-base's rhythm with the sponsor; the skill suggests weekly as a starting point.
- **It manages its team, as an objective (LEAD-3, "the team delivers value for its cost").** From time to time it reviews each reviewer against its objectives
  (the reality of its findings, whether it keeps up) and its cost. It gives feedback and assigns
  work orders (`AddTask`). Changes it cannot make itself (KPIs, budgets, schedules, prompts,
  skills) go to the sponsor, and are applied by the mission copilot or the developer. The lead
  reads the reviewers' objectives and spend through the mission copilot, which holds those
  tools; read access of its own is a possible platform change.
- **It improves its own skills.** Its skills are a first version. It writes what it learns as
  private skills (`skill-creator`) and proposes changes to the team skills to the developer.
- **The reviewers report to the lead, not to the sponsor.** appsec, the code reviewer, the
  documenter and the QA lead have `supervisor: dev-lead`. Their mail to "the user" goes to the
  lead (`working-agreements`, rule 0), and the lead decides what reaches the sponsor.
- **It works like a human lead, by meetings** (skill `team-meetings`). A check-in asks
  each reviewer what it found, what it needs from the developer (at most three items, each with
  what waiting a month costs) and what blocks it; the lead also asks the owner of a candidate
  whenever a decision turns on that area. A touch-base gives the sponsor what was
  achieved, current issues and initiatives, spend, and the direction until the next one, and
  asks the sponsor to confirm or correct it.
- **Judgement, not rules.** There is no ranking formula. The lead weighs the consequences of
  doing each candidate now against making it wait, in the short and the long term.
- **The sponsor's concerns, in order, with example decisions.** The appetite is kept in the
  lead's mental map as four concerns in the sponsor's order:
  1. spend;
  2. a fundamental security flaw in the architecture that only extensive re-engineering could fix;
  3. code quality, since an AI writes most of the code;
  4. user adoption, through user experience, essential functionality and AI alignment.
  Each concern carries an example decision from the sponsor's past, because a model reasons
  more reliably from cases than from general statements. Each new decision the sponsor makes on
  the lead's proposals is added as another example, and only the sponsor's decisions go in.
- **Three objectives, plainly measured.**
  - LEAD, directing the developer's work, measured by the sponsor's monthly judgement and the
    spend.
  - LEAD-2, the sponsor understanding and agreeing with the direction and its cost, measured
    by the days since the sponsor last confirmed it (no target: the rhythm is agreed with the
    sponsor).
  - LEAD-3, the team delivering value for its cost, measured by the reviewers' monthly spend
    and the sponsor's judgement of whether it was worth it.
- **Visible to both sides.** `reports/next/next.md` is the pick; its header is copied into the
  daily brief's first section. `log.md` holds every pick and the sponsor's answer, and
  `touch-base-<date>.md` each touch-base. `next.md` carries an Id (cited as `Closes-item:` when
  done) and a "For the developer" section (where to start, scope, constraints), so the developer
  can start cold. The developer reads it at the start of each session and reports back by mail
  and in its commits.

What was built:
- the agent in `config/teams/software-factory.yaml`;
- the skills `next-item` (with `backlog.py`, which gathers the facts by code) and
  `team-meetings`;
- the reviewers' reporting line;
- the draft product priorities, written from the roadmap for the sponsor to confirm;
- the brief's "Next for the developer" section;
- the bootstrap addendum of 2026-12-05.

**Not launched until supervision exists (the sponsor, 2026-12-05).** Today an agent sees only
its own objectives, KPIs and assigned tasks. The tools that read other agents' objectives,
tasks, spend and mental maps are the mission copilot's alone. A lead that must ask the copilot
for every figure cannot manage its team. Before launch, the platform needs two things:
- read tools scoped to a supervisor's own reports (the agents whose `supervisor` names it):
  their objectives, KPIs, tasks with status, spend and mental maps;
- a platform skill, `supervision`, covering both sides. The supervisor delegates work orders,
  reviews progress, quality and cost, gives feedback, and escalates. The report keeps its tasks
  and KPIs current, reports when done, blocked or over budget, and escalates instead of
  improvising.

The Software Factory skill `team-meetings` then keeps only what is particular to this team.

**The developer's own address (planned).** The lead and the developer need a two-way channel,
without the developer posing as the sponsor:
- Agents can mail a `developer` address, as they mail `user`.
- The developer reads that mailbox, and posts from `developer` to an agent, through two
  admin-only control-plane routes. No agent can send as `developer`, because an agent's mail
  always carries its own id.
- A script (`inbox`, `send`, `next`) and a session-start hook show the developer the pick and
  any unread mail at the start of each session.
- The address takes its role's name, so a future coding agent of Software Factory can take the same
  id, and the lead's protocol carries over unchanged.

Next:
- supervision support and the developer address;
- a replay test: give the lead the backlog as it stood on a past day, such as 2026-12-01, and
  check whether it would have put the double delivery first.

### How product priorities are gathered (2026-12-05)

The first list of product priorities was five roadmap labels. The sponsor could not tell how
they related to earlier discussions, or whether open issues were covered; a lead given that
list could not have used it either. The second version (now the roadmap's `priorities`, skill
`product-roadmap`) follows
a method that the sponsor applies by hand today, and a product manager agent will apply later:

1. **Gather every source.**
   - The roadmap: the active and next sprint rows, the near-term candidates, the backlogs, the
     catalog gaps and the post-MVP table.
   - Every open GitHub issue.
   - The sponsor's decisions and requests in conversation.
   - Feedback from missions (the copilots' reports, QA journeys) and, once it exists, usage
     data.
2. **Cluster into outcomes.** An item is a change a user would notice ("missions run
   unattended, and say so when they cannot"), not a sprint number or a component.
3. **Describe each item the same way:** the problem today and for whom, what is true when done,
   what it includes (roadmap rows and issues, linked), dependencies, and why it holds its rank
   (the decision and its date).
4. **Place every open issue exactly once:** in an item, under "not yet ranked", under "not now"
   with the reason, under "left to the development lead" (defects, security, quality), or under
   "fixed, to close". A check can count this; it found all 48 placed on 2026-12-05.
5. **Rank with the sponsor,** saying which ranks follow a recorded decision and which are
   proposals.
6. **Keep it current:** a new issue or roadmap change is placed when it appears, and the whole
   list is reviewed with the sponsor at a regular interval.

The list is a keyed JSON file, not prose, at the sponsor's request. Each item has a key
(`P-NN`) that does not change when the order does, so the sponsor, the lead, the product manager
and a commit's `Closes-item:` all name the same thing. It holds the fields above, plus `concerns`
(which of the sponsor's concerns the item serves), `rankReason.by` (`sponsor` or `proposed`) and
`dependsOn`, and links issues and roadmap rows as data. `priorities.py check` enforces the
placement and ranking rules, and `render` writes the Markdown view the sponsor reads; a test
fails when that view is stale.

The roadmap stays the record of sequencing and history. The priorities file is the product
view the development lead reads, so a stale roadmap row is corrected when it is found (image
generation was still listed as "next" three weeks after it shipped).


### The product manager and a structured roadmap (2026-12-05)

The sponsor's decisions:
- **Launch a product manager before the development lead.** It has no reports, so it does not
  wait for supervision support. It produces the lead's main input, so running it first shows
  whether the priorities make sense to an agent.
- **The product manager keeps the roadmap itself, not only the priorities.** It keeps a working
  copy in the mission (`product/roadmap.json` in the shared folder). The sponsor and the
  developer transcribe the agreed version into the repository.
- **The roadmap becomes structured data:** `docs/roadmap.json`, with `MAGI_V3_ROADMAP.md`
  generated from it. The Markdown roadmap mixed 30 sprints of history with plans in very long
  rows, and had drifted. Reviewed on 2026-12-05, it had:
  - an objective naming a use case that was no longer the flagship;
  - two features listed as upcoming weeks after they shipped;
  - a sprint waiting on a launch that had happened;
  - one statement reversed by ADR-0042;
  - two duplicated entries.

The structure:
- **themes**;
- **deliverables** with ids that never change (`GOV-1`) and parts (`GOV-1.2`), each with the
  fields of the product priorities (problem, done when, linked issues and documents,
  dependencies, concerns);
- **ranked priorities** naming deliverables, each marked as the sponsor's decision or a proposal;
- **the catalog gaps**, each naming the deliverable that closes it;
- **the open issues' triage**;
- **questions for the sponsor**;
- **one line per past sprint**.

The earlier product priorities file (`P-NN` items) is folded into it, so each fact has one home.
`roadmap.py check` enforces the rules: ids, parents, themes, dependencies, live ranked
deliverables with their reasons, cited documents that exist, and every open issue placed once.
`render` writes the view, and a test fails when the view is stale. The rows of sprints 28e and
28f, whose detail existed only in the old roadmap, moved to `docs/implementation-history.md`.

The product manager, like the lead:
- starts from the action: know what users need most, and keep the roadmap true to it, agreed
  with the sponsor;
- sets its own pace and improves its own skills;
- reports to the sponsor.

Its users today are the sponsor's own missions, one outside tester on beta, and Software Factory itself;
GitHub issues are the only community channel. It reads issues through GitHub's public API and
writes nothing public. The reviewers tell it when a finding is a missing capability rather than
a defect. Objective PROD is measured by open issues not placed (target 0), the days since the
sponsor last agreed the priorities, and spend.


### The roadmap rebuilt around user journeys (2026-12-06)

The sponsor reviewed the structure of 2026-12-05 and could not validate its priorities. The
descriptions were too short, the keys (`GOV-1`, sprint labels) added a level of indirection,
the open issues were not visible, and nothing showed how the work followed from a strategy. Rebuilt
with the sponsor over five drafts (the last is `scratchpad/roadmap-v2-proposal.md`, not kept in
the repository).

The decisions:
- **The strategy comes first.** MAGI reaches a minimum viable product by running several
  flagship missions (Gold Digest, the meteorology textbook, the household economist, Software Factory,
  AI News Digest, Tutor, and the Houseplant demo) and improving the platform until each works
  well. The missions show the platform's range and explore requirements in different uses.
- **Each flagship has a user journey.** Each step works, works with pain, or is missing, with
  the evidence. The themes and the eight goals of earlier drafts are dropped: the journeys say
  what the product is for, and the sponsor's four concerns weigh every choice.
- **The roadmap is one ordered list of deliverables, cut into sprints.** The order is the
  priority, so there is no separate ranked list and no short or long tag. A deliverable names
  the journey steps it fixes, which shows the ones that help several missions. One that fixes no
  step says what else asks for it.
- **A deliverable is something built, with its reasoning.** It says what is built, why, why it
  sits where it does, and how the sponsor checks it. Its tags are its nature (bug fix, journey
  improvement, improvement, enabler, tactical, mission), when it is needed and its difficulty. *(2026-12-07: the
  criticality label became a time range from the day it was judged, with a date; each sprint has a
  target end, and the checker lists deliverables needed before their sprint ends. The sponsor:
  time is the best way to ground a priority. Findings keep severity, itself a deadline.)*
- **A bug fix states the harm so far,** how it was measured, the catalog invariant it breaks, and
  whether a larger refactoring is expected. The sponsor's reasoning: a spend bug is critical in
  principle, but may wait if it has caused little harm and needs no refactoring; if it shows a
  design flaw, it is treated before anything is built on the flawed code.
- **Every open issue has one row** in an inventory, with its title: placed in a deliverable, left
  to the development lead, or fixed and to close.
- **Ids are readable words** (`model-call-gate`), and the view shows titles beside every reference.
- **The deliverables in no sprint are not prioritised yet;** the sponsor deferred that.

What the first application of the structure found:
- **No gate for model calls.** Issues #93 and #77 are two symptoms of one design weakness:
  metering is a convention each caller follows, with optional meters and two ledgers. Measured on
  2026-12-06, usage figures understate spend by 17.5% ($176 of $1,002), with no cap bypassed.
  The deliverable `model-call-gate` opens sprint 28h; its design note is written when the work
  starts.
- **Supervision serves more than Software Factory.** The pedagogue, the creative director and the gold
  analyst direct other agents too.
- **The developer's address comes before the product manager,** because the two will refine a
  chosen deliverable's requirements together.

`roadmap.py check` enforces the structure, `render` writes the view, and `next` lists the first
deliverables not yet done, which the lead's `backlog.py` also shows. The description of the
structure is in the skill `product-roadmap`. The section above describes the first structure and
is kept as history.

### One list of recommended actions (2026-12-04)

The third gap of 2026-12-02: the register held 55 entries from three reviewers and nothing said
which to act on. The daily brief now opens with every open entry in one group, by rules code
applies: act now (CRITICAL or HIGH, or security of MEDIUM and above), later, discard? (LOW and
open 30 days: the sponsor's call, never the reviewer's), and register to correct. The last group
exists because the first run on the live register found seven entries whose title line could
not be trusted (a status that is not one, "issue · non-blocking" where the severity goes): a list
that silently mis-grouped them would look complete and be wrong. The sponsor answers through the
developer, who acts (a fix with its `Fixes-finding` trailer, or a verdict mail to the owner).

### The investigator stays on glm-5.2 (2026-12-04)

Two candidates were run on the code reviewer's known-answer benchmark (`bench-code.mjs`, seven
bugs this repository fixed, one question per piece), against glm-5.2's run of 2026-12-03:

| Model | Found | Cost | Per investigation | Notes |
|---|---|---|---|---|
| glm-5.2 | 5 of 7 | $0.71 | $0.12 | no rejected citations |
| glm-5.3-flash | 3 of 7 | $0.53 | $0.04 | 2 answers citing code that does not exist; 15 defects raised on the fixed versions |
| glm-5.3 | 4 of 6 | $2.12 | $0.19 | the only one to find pid-held-by-thread; missed scheduler-stall; one case failed; the $2 cap ended the run before the seventh |

Priced on the mission's own token mix (investigations are about 98% reading), flash would have
cut the investigators' bill by 40 to 50%, but it misses bugs glm-5.2 finds and invents citations;
glm-5.3 costs about three times as much per investigation for no better score. The sponsor kept
glm-5.2 for the investigator, and for the agents too: their turns are almost all cache reads,
which glm-5.3 charges eleven times more for (about twice the bill). One run per model: the
same model varies from run to run, so a later candidate is judged on at least two runs.

### Closing the loop on each entry (2026-12-04)

The register's life-cycle ended at `fixed, verified` (now the state `done`), but nothing told an entry's owner that a fix
had landed: a fix commit reached the code queue as one more change, an alert fixed on GitHub just
dropped out of the open list, and the developer's verdicts (a false positive, a test gap the
cockpit's convention covers another way) stayed in the developer's conversation with the sponsor. Entries
would have stayed open until the monthly review, and the agents would never learn from the
developer's judgement of their work. Now the developer marks a fix with a commit trailer
(`Fixes-finding: <ids>`; ids only, the repository being public), and a closed alert an entry
names counts as a claimed fix; both hourly jobs mail each entry's owner, who reads the fix before
marking it (`findings-register`, "A claimed fix"). Verdicts go by private mail, never in the
repository, and a false positive becomes a lesson in the owner's mental map. No model call: the
claims are found by code, and the owner's verification is its own turn.

### One change review: intent, maintainability and security (2026-12-02)

The sponsor's picture of Software Factory at this stage: a triage machine with two reviews combined into
recommendations to the developer. Alert triage investigates what the scanners raise; change
review reads every code and configuration change for whether it does what MAGI is meant to do,
stays easy to change, and stays secure, informed by the alerts on that code. Two gaps against it:
security of changes was reviewed by no one (the code reviewer's question deferred it to appsec,
whose change review was disabled), and "does what is intended" meant "does what the commit says".
The change question now judges security and holds each piece to the catalog (the rules of the
operations its component is the home of, the invariants of the data it writes), which is what the
catalog was built for; the alerts on a piece's lines are in its briefing. A third gap, one list of
recommended actions (act now, later, or discard), is the next step.

### Dependabot alerts leave the triage queue (2026-11-30)

On 2026-11-30, 13 of the 15 items the triage had set aside were Dependabot alerts. Each had run
out of turns twice: the investigator was asked whether MAGI is exposed, and tried to answer by
reading the vulnerable library's code, which the reference copy does not hold (it has no
`node_modules`). None of the 19 open alerts is in a package MAGI's own code imports; each comes in
through another library (Stagehand and the MCP SDK, firebase-admin, exceljs, mermaid, vitest), so
the question would mean analysing those libraries' internals, which a human reviewer would not do
either.

The sponsor's rule: an alarm we cannot resolve is not raised as if we could; the limitation is
stated instead. So the question is no longer asked. Each triage run sets every open Dependabot
alert against `package-lock.json` by code (`alert-triage/scripts/dependency_report.py`): every
installed copy and whether it is in the vulnerable range, whether only development installs it,
the chain of dependencies that pulls it in, and the fix. A vulnerable copy no workspace reaches is
reported as a stale lockfile entry (two of the 19 on the first run). The report and the brief say
that reachability is not assessed and that a production alert counts as applicable until it is
upgraded. Appsec has nothing to verify for these; the answer to them is the upgrade, made in the
repository. Cost: no model call, against two full investigations per alert before.

## Phasing

| Phase | Scope | Needs |
|---|---|---|
| 0 | An application security architect, a code reviewer, a documenter and a QA lead, read-only, as a mission on the existing installation (the documenter's pull requests come with the git proxy, roadmap sprint 32) | Skills ported from the security commands; nothing new in the platform |
| 1 | Community, planning, monitoring reports, on Software Factory's own installation | 28h items (#54, #95, G-5); G with its first connectors (GitHub issues and discussions, the mission's repository, read-only); A's read tier (alerts and the daily report included); today's confirmation cards for every external write |
| 2 | Application support | A's action tier, E with the decisions inbox, F, H; the auditor agent |
| 3 | Development and testing | B, C, D; SDLC skills; the evaluation harness (#45) |

### Building the modules on running missions (agreed 2026-11-09)

The two platform modules Software Factory needs are built against missions already running, which gives
them real users and the user's feedback from the start. Everything built goes into the platform;
everything specific to a mission stays data (its policy, connectors and skills), so Software Factory
inherits general modules.

- **Governance engine (E) on meteo** (roadmap sprint 31). Meteo already has decision points: the
  pedagogue and the editor agree on content, and the user decides publication. Chapters move
  draft → content-reviewed (the editor) → approved (a pedagogue + editor committee chaired by the
  user) → published (the user). *Published* means moving the chapter into the `textbook` folder.
  Steps: the decisions inbox over today's pending actions; the Cedar engine, decision requests,
  forms and stage gates; the governance prompt section and `#governance` region; committee
  procedure. The policy is opt-in per mission: a mission without one behaves as today. Meteo
  needs none of the gateway.
- **Gateway (G, H, broker) on gold-digest** (roadmap sprint 32). Gold-digest already calls three
  protected APIs (FRED, FMP, NewsAPI) through hand-built Tool API proxies. The first step moves
  one of them to the generic design (the gateway process under its own OS identity, `ApiCall`, a
  connector file, audit) and, once it works, removes its old proxy code; the other two follow.
  Then Cedar grants, the egress policy, and the broker once there is something to mint (data
  APIs use static keys, so minting arrives with Software Factory's GitHub App tokens, or with per-job
  OpenRouter keys). Anything able to place real trades stays out of scope.
- **Shared:** the Cedar integration is built once, by whichever sprint gets there first.

## Timeline

Rough sizes in focused working days, at the project's recent pace: estimates, not commitments.

| Phase | Platform work | Rough size |
|---|---|---|
| 0 | None: skills, a template, a launch | **1–2 days** |
| 1 | 28h prerequisites #54, #95, G-5 (~1–1.5 weeks); G with a first GitHub connector (~1–2 weeks); A's read tier, alerts and the daily report included (~1 week); a new installation like beta (~1 day) | **~4–6 weeks** |
| 2 | E, the governance engine (the largest, ~2–4 weeks); the decisions inbox (~1 week); F (~1 week); H (~1 week); the auditor agent | **~6–8 weeks** |
| 3 | B: git proxy and GitHub Apps (~1–2 weeks); C, staging (~1 week); D, sandbox (~1–2 weeks); SDLC skills | **~4–5 weeks** |

**Sequence agreed 2026-11-09** (roadmap sprints 30–33): phase 0 first, then 28h's
reliability work while it runs; the governance engine on meteo, then the gateway on gold-digest
(one after the other, the decisions inbox first, the gateway reusing the engine's Cedar); then phase 1 on Software Factory's own installation. The feature wishlist
(interactive apps, illustrations, annotation) comes after, unless the user re-prioritizes.

## Open questions

- Which repository deploys production: `arnadu/magi_v3` itself, or a new repository while this one stays private? This decides when B must be complete.
- How Software Factory is sequenced against the feature wishlist (interactive apps #42, illustrations, document annotation). Interactive apps would also serve D's preview server.
- The initial governance policy: which actions start autonomous, which start approve-first, and what track record loosens them (see the governance engine's open questions).

## Prior art (researched 2026-11-09)

A web survey, mostly vendor documentation, blogs, an IETF draft and preprints; not exhaustive,
and product claims are not independently verified.

**Credentials and gateways: the design matches where the field is converging.**
- **Credential brokers with injection** are the common answer: agentgateway, Gravitee's MCP
  gateway (OAuth token exchange), AgentCordon (self-hosted; "secrets never reach the agent"),
  Hermes' iron-proxy, Docker's and Blaxel's sandbox proxies.
- **Amazon Bedrock AgentCore** is the closest commercial analogue: a token vault (Identity), a
  gateway that applies outbound credentials per target, and a policy engine (Cedar, default deny,
  general availability March 2026) that checks every tool call before it runs. It is a managed,
  central gateway; MAGI's gateway runs on the mission machine.
- **IETF draft CB4A** (Credential Broker for Agents, SANS, March 2026) names three models: a proxy
  that injects credentials (strongest isolation), short-lived token minting (its recommended
  default; the agent holds the token), and wrapping a real credential (weakest). MAGI's split is
  the first two combined: tokens are minted, but held by the gateway, never by the agent.
- **Sandbox egress through a proxy the sandbox cannot bypass** is standard practice (Claude
  Code's sandbox domain allow-list, Docker, Blaxel), with a known caveat: an allowed destination is
  itself an exfiltration channel (allowing `github.com` allows pushing to any repository). MAGI's
  catalogue (method and path) and git proxy (repository and branch) restrict below the host
  level, which addresses it.

**Governance: the pieces exist separately; the combination does not.**
- **Approval holds at the gateway**: MCP gateways (TrueFoundry, Permit) hold a tool call until a
  human decides, and stress that approval does not replace authorization, as here.
- **Separation of duties in an agentic SDLC** is recognized (a single agent can initiate,
  authorize and execute); the recommendations are role-separated agents, risk-tiered gates
  rather than gating everything, and human approval at plan and pull-request stages.
- **No specification language exists for AI-SDLC protocols**, according to a 2026 preprint
  (arXiv 2606.20615); teams use ad-hoc tooling. MAGI's policy-as-data with enforced gates is an
  attempt at exactly this.
- **Microsoft Entra Agent ID** gives every agent identity a human **sponsor**, and grants access
  through packages with approval, expiry and recurring access reviews.
- **Paperclip** (open source, 2026) runs "AI-agent companies": org chart, board approval (hiring
  an agent is gated by default), per-agent budgets with warning and hard stop, enforced approval
  gates including tool-gateway calls, durable activity log, versioned configuration with rollback,
  encrypted secret references. Closest to MAGI's governance and budgets; it has no KPI framework,
  no gates enforced at platform chokepoints beyond its own approvals, and no OS-level isolation.
- **MetaGPT** (`Code = SOP(Team)`) structures agent teams by standard operating procedures with
  document hand-offs; review is optional.

**Objectives, tasks and KPIs: no system found with all of MAGI's pieces.**
- **OKR-Agent** (research, 2023, later peer-reviewed) uses objectives and key results to
  decompose work and generate agents: planning-time structure, not a persistent store with KPIs,
  owners and budgets.
- **OrgAgent** (2026 preprint) has a governance layer for planning and resource allocation; no
  released code found.
- **Paperclip** links every task to company goals ("goal ancestry") and has budgets, but no KPIs.
- **Letta**'s read-only memory blocks, updated from outside the agent, are the same idea as MAGI's
  immutable mental-map sections and daemon-managed regions.
- MAGI's combination (an objectives tree with owners, KPIs with sources including computed and
  rolled-up ones, tasks, budgets with cost attributed to tasks, re-rendered into a read-only
  region of each agent's working memory every turn) was not found elsewhere.

**Details worth keeping from the closest systems.**
- **CB4A** (IETF draft, Kenneth Hartman, SANS, March 2026):
  - a Policy Decision Point that issues signed approvals but never touches credentials, and a
    Credential Delivery Point that mints only against a signed approval and never decides;
    compromising one does not give the other's power;
  - agent identity by SPIFFE workload attestation over mutual TLS; tokens bound to the holder's
    key (DPoP), so a stolen token is useless elsewhere;
  - three approval tiers: automatic within policy; a human, denied on timeout (five minutes by
    default); a human with an MFA challenge for high risk; plus approval-fatigue
    countermeasures;
  - an append-only, hash-chained audit log in its own trust boundary; no credential is issued if
    the audit pipeline is down;
  - the requester's justification text is kept for the record and must not influence approval.
- **AgentCore**: a token vault encrypted with KMS keys (OAuth tokens, client credentials, API
  keys); per-target outbound authentication on the gateway (none, service role, caller
  credentials, OAuth client credentials, authorization code, token exchange, passthrough, API
  key); Cedar policies attached to the gateway, default deny, evaluated on every tool call before
  it runs; separate roles for running the gateway and for changing its configuration.
- **Paperclip**:
  - issues link to a goal, a project or a parent issue, with one assignee and an atomic checkout
    so two runs cannot take the same task;
  - agents wake on assigned work, follow-ups or schedules; a wake-up queue merges requests and
    checks the budget before running; a mention alone wakes no one;
  - budgets per company, agent and project, with warning thresholds and hard stops (noting that
    in-flight work can delay a stop);
  - approval gates for hiring agents and for tool-gateway calls; versioned configuration with
    rollback; a durable activity log of mutating actions, approvals and cost events;
  - secrets supplied to runs by reference, stored encrypted, left out of exported packages.
- **Entra Agent ID**: every agent identity has at least one human sponsor; access requested
  through packages with approval, expiry and recurring review; conditional access that treats
  agents as identities in their own right, with "block unless approved" as the recommended
  baseline.
- **Letta**: read-only applies to a whole memory block, not per agent; shared blocks update for
  every attached agent at once, and concurrent writes are last-write-wins, which is why the
  documentation advises read-only for shared configuration updated from outside.
- **MetaGPT**: a fixed pipeline (requirements, product requirements document, system design,
  task breakdown, implementation, review) with document hand-offs between role agents, reported
  to use fewer tokens per line of code than ChatDev's conversational hand-offs.

**How MAGI's design compares.**

| Concern | MAGI (this design) | Closest elsewhere | Difference |
|---|---|---|---|
| Who holds credentials | The gateway on the mission machine, short-lived only; root keys in the broker | CB4A model B (agent holds short-lived token); AgentCore vault and central gateway | The agent never holds even a short-lived token, and calls do not pass through a central service |
| Policy language | Cedar, for gateway grants and governance | AgentCore (Cedar for tool calls) | Cedar also carries gates, deciders, committees and invariants, with analysis on every change |
| Human approvals | Decisions inbox; committees with or without the user; levels per action | MCP gateways' approval holds; CB4A tiers; Paperclip's board | Committees of agents, independent written votes and dissent kept on record |
| Separation of duties | Platform invariant, proved by analysis | Recommended practice (role-separated agents) | Enforced and checked on every policy change |
| Life-cycle gates | Stage transitions refused without a decision, at platform chokepoints | Ad-hoc tooling (no specification language exists, per a 2026 preprint) | Gates as policy data the platform enforces |
| Egress | A proxy agents cannot bypass, restricted by method, path, repository and branch | Sandbox allow-lists by host | Finer than host level, which closes the "allowed destination" exfiltration channel |
| Objectives and KPIs | Objectives tree with owners, KPIs from several sources, tasks, budgets with attributed cost, re-rendered into each agent's working memory | Paperclip (goals, tasks, budgets); OKR-Agent (planning-time OKRs) | KPIs and cost attribution to tasks; persistent, not planning-time |
| Read-only working memory | Immutable mental-map sections and daemon-managed regions | Letta's read-only blocks | Equivalent idea; MAGI's protection is per element (id addressing) |
| Agent identity and accountability | One OS user per agent; each supervisor accountable for its reports, the user for the top of the chain; grants expire unless re-certified | Entra's human sponsors and access reviews | Accountability follows the agent hierarchy rather than a human per agent; expiry makes a missed review narrow access |

**Ideas to adopt:**
1. **Separate the policy decision from credential delivery** (CB4A): the broker mints only
   against a signed decision from the governance check, not on the gateway's word, so a
   compromised gateway cannot obtain credentials without a valid decision.
2. **Canary credentials**: decoys in the broker's store that must never be used; any use is an
   immediate alert and stops the session.
3. **An audit log in its own trust boundary**: append-only, hash-chained, not writable by the
   gateway or the broker; no credential is issued while the audit pipeline is down.
4. **Periodic access reviews**: adopted through the agent hierarchy rather than a human sponsor per
   agent; see [Accountability through the agent hierarchy](#accountability-through-the-agent-hierarchy-decided-2026-11-09).
5. **Approval-fatigue countermeasures**: rate limits on requests to the user, cool-downs after a
   rejection, a challenge on high-risk approvals.
6. **Sender-constrained tokens (DPoP)** where a provider supports them, so a stolen short-lived
   token is useless without the gateway's key.
7. **Cedar as the policy language**: adopted for both G and E; see
   [Policy language: Cedar](#policy-language-cedar-decided-2026-11-09).
8. **Justification text never decides** (CB4A): only computed facts and the policy decide;
   the requester's text is kept for the record. MAGI's forms already follow this.

Sources: [CB4A draft](https://www.ietf.org/archive/id/draft-hartman-credential-broker-4-agents-00.html);
[SANS on credential brokers](https://www.sans.org/blog/your-ai-agent-easily-confused-deputy-why-cloud-security-needs-credential-broker);
[agentgateway on credential injection](https://agentgateway.dev/blog/2026-07-27-credential-injection-ai-agent-egress-cb4a/);
[Gravitee MCP credential brokering](https://www.gravitee.io/blog/mcp-credential-brokering-keep-api-keys-from-ai-agents);
[AgentCordon](https://github.com/agentcordon/agentcordon);
[AgentCore gateway outbound auth](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-outbound-auth.html);
[AgentCore Identity](https://aws.amazon.com/blogs/machine-learning/introducing-amazon-bedrock-agentcore-identity-securing-agentic-ai-at-scale);
[TrueFoundry on MCP approvals](https://www.truefoundry.com/blog/mcp-tool-approval-human-gate-call-path);
[Permit MCP gateway](https://docs.permit.io/permit-mcp-gateway/overview/);
[permitted egress as attack surface](https://agentpatterns.ai/security/permitted-egress-attack-surface/);
[Augment on the agentic SDLC](https://www.augmentcode.com/guides/security-architecture-agentic-sdlc);
[segregation of duties and AI agents](https://www.cloudeagle.ai/blogs/segregation-of-duties-ai-agents);
[AI-SDLC protocol language](https://arxiv.org/pdf/2606.20615);
[Microsoft Entra and AI agents](https://learn.microsoft.com/en-us/entra/fundamentals/zero-trust-ai);
[Paperclip](https://github.com/paperclipai/paperclip);
[MetaGPT](https://arxiv.org/pdf/2308.00352v3.pdf);
[OKR-Agent](https://arxiv.org/pdf/2311.16542);
[OrgAgent](https://arxiv.org/pdf/2604.01020);
[Letta memory blocks](https://docs.letta.com/guides/agents/memory-blocks).

## Appendix: the gateway in pseudo-code

Illustrative TypeScript-like pseudo-code for G: what the platform code does and what is data.
Provider endpoints are as currently understood and are to be confirmed when built.

### 1. Connectors (data)

```yaml
# connectors/fly.yaml — the Fly Machines API, for Software Factory's own staging installations
id: fly
baseUrl: https://api.machines.dev/v1
egress: [api.machines.dev]
credential: { adapter: fly, narrowTo: [app] }   # the token is restricted to the app in the path
operations:
  - { id: list-machines,   method: GET,  path: /apps/{app}/machines,                   class: read }
  - { id: get-machine,     method: GET,  path: /apps/{app}/machines/{machine},         class: read }
  - { id: restart-machine, method: POST, path: /apps/{app}/machines/{machine}/restart, class: action }
  - { id: stop-machine,    method: POST, path: /apps/{app}/machines/{machine}/stop,    class: action }
```

```yaml
# connectors/github.yaml — REST API; git itself goes through the git proxy
id: github
baseUrl: https://api.github.com
egress: [api.github.com]
credential: { adapter: github-app, narrowTo: [owner, repo] }   # App chosen by the caller's role
operations:
  - { id: list-issues,       method: GET,  path: /repos/{owner}/{repo}/issues,                   class: read }
  - { id: get-check-runs,    method: GET,  path: /repos/{owner}/{repo}/commits/{ref}/check-runs, class: read }
  - { id: create-issue,      method: POST, path: /repos/{owner}/{repo}/issues,                   class: action }
  - { id: open-pull-request, method: POST, path: /repos/{owner}/{repo}/pulls,                    class: action }
  - { id: review-pull,       method: POST, path: /repos/{owner}/{repo}/pulls/{number}/reviews,   class: action }
  - { id: draft-advisory,    method: POST, path: /repos/{owner}/{repo}/security-advisories,      class: action }
```

```yaml
# connectors/atlas.yaml — the Atlas Admin API
id: atlas
baseUrl: https://cloud.mongodb.com/api/atlas/v2
egress: [cloud.mongodb.com]
headers: { Accept: application/vnd.atlas.2023-01-01+json }
credential: { adapter: atlas-service-account, narrowTo: [group] }
operations:
  - { id: list-snapshots, method: GET,  path: /groups/{group}/clusters/{cluster}/backup/snapshots, class: read }
  - { id: list-alerts,    method: GET,  path: /groups/{group}/alerts,                              class: read }
  - { id: restore-job,    method: POST, path: /groups/{group}/clusters/{cluster}/backup/restoreJobs, class: action }
```

```yaml
# connectors/magi-ops.yaml — production's Ops API (deliverable A)
id: magi-ops
baseUrl: https://magi-control.fly.dev/ops/v1
egress: [magi-control.fly.dev]
credential: { adapter: magi-ops, narrowTo: [] }
operations:
  - { id: mission-status, method: GET,  path: /missions/{mission},        class: read }
  - { id: anomalies,      method: GET,  path: /anomalies,                 class: read }
  - { id: daily-report,   method: GET,  path: /reports/daily/{date},      class: read }
  - { id: resume-mission, method: POST, path: /missions/{mission}/resume, class: action }
```

### 2. Policy (data, part of the mission policy)

Shown as YAML for readability; the policy is written in Cedar (see
[Policy language: Cedar](#policy-language-cedar-decided-2026-11-09)), where these grants become
`permit` policies with `@level` annotations.

```yaml
grants:
  - agent: appsec
    connector: github
    operations: [list-issues, get-check-runs, draft-advisory]
    where: { owner: arnadu, repo: magi_v3 }
    level: { list-issues: autonomous, get-check-runs: autonomous, draft-advisory: approve-first }
  - agent: sre
    connector: fly
    operations: [list-machines, get-machine, restart-machine]
    where: { app: "magi-staging-*" }        # production apps are never granted on this connector
    level: { list-machines: autonomous, get-machine: autonomous, restart-machine: notify-after }
  - agent: sre
    connector: magi-ops
    operations: [mission-status, anomalies, daily-report, resume-mission]
    level: { resume-mission: approve-first }
limits:
  - { connector: fly,    perAgentPerHour: 120 }
  - { connector: github, perAgentPerHour: 300 }
```

### 3. The generic tool (agent-facing)

```ts
// One tool for every REST connector. Its execute() runs in the daemon, which attaches the
// caller's identity: the agent cannot claim to be someone else.
const ApiCall = tool({
  name: "ApiCall",
  description:
    "Call an external API through the mission's gateway. Credentials are added for you; you " +
    "never see or handle them. Only operations granted to you in the mission policy succeed; " +
    "your skills say which connector and path to use for a task.",
  parameters: {
    connector: string,                          // "fly", "github", "atlas", "magi-ops", …
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,                               // relative to the connector's base URL
    query?: Record<string, string>,
    body?: unknown,
  },
  async execute(args, ctx) {
    // Local socket to the gateway, which runs under its own OS user.
    return gatewaySocket.send({ ...args, caller: { agent: ctx.agentId, mission: ctx.missionId } });
  },
});
```

### 4. The gateway (mission machine, own OS identity)

```ts
async function handle(req: ApiRequest): Promise<ToolResult> {
  const conn = connectors.get(req.connector);
  if (!conn) return refuse(`unknown connector "${req.connector}"`);

  // Match against the catalogue: method + path pattern → operation and its parameters.
  const match = conn.match(req.method, req.path);   // e.g. { op: "restart-machine", params: { app, machine } }
  if (!match) return refuse(`no ${conn.id} operation matches ${req.method} ${req.path}`);
  if (!conn.validBody(match.op, req.body)) return refuse("body does not match the operation's schema");

  // Governance check, in the daemon (E): grants, targets, level, limits, approvals.
  const d = await governance.authorize({ caller: req.caller, connector: conn.id, op: match.op, params: match.params });
  if (d.kind === "deny")    return refuse(d.reason);                  // e.g. "fly: app magi-missions is not granted"
  if (d.kind === "pending") return waiting(d.requestId);              // the user decides in the inbox; the agent resumes later

  // A credential narrowed to this target and this kind of access.
  const scope = { ...pick(match.params, conn.credential.narrowTo), access: conn.classOf(match.op) };
  const cred = await credentials.get(conn.credential.adapter, scope, req.caller);

  const res = await safeHttp(conn.baseUrl + req.path, {
    method: req.method, query: req.query, body: req.body,
    headers: { ...conn.headers, Authorization: `Bearer ${cred.token}` },
    allowedHosts: conn.egress, timeoutMs: 30_000, maxBytes: 2_000_000,
  });

  await audit.write({ caller: req.caller, connector: conn.id, op: match.op, params: match.params,
                      status: res.status, bytes: res.bytes, decision: d.id });
  if (d.level === "notify-after") await notifyUser(req.caller, conn.id, match.op, match.params, res.status);
  return untrusted(res.body);                                         // wrapped, size-capped, never the credential
}

// Short-lived credentials, cached in the gateway's memory only.
async function get(adapter: string, scope: Scope, caller: Caller): Promise<Credential> {
  const cached = cache.find(adapter, (c) => covers(c.scope, scope) && c.expiresAt > now() + 60_000);
  if (cached) return cached;
  const fresh = await broker.issue({ adapter, scope, mission: caller.mission, agent: caller.agent });
  cache.put(fresh);
  return fresh;
}
```

### 5. The git proxy (mission machine, inside the gateway)

```ts
// The agent's clone has a remote like http://127.0.0.1:7410/magi_v3.git, with no token.
async function onPush(caller: Caller, repo: string, updates: RefUpdate[]) {
  for (const u of updates) {
    const d = await governance.authorize({ caller, connector: "github", op: "push-branch",
                                           params: { repo, branch: u.ref } });   // e.g. only wi/<item>-* for approved items
    if (d.kind !== "allow") return rejectPush(u.ref, d.reason);                  // git shows the reason to the agent
  }
  const cred = await credentials.get("github-app", { repo, access: "write" }, caller);
  await forwardPush(`https://github.com/${repo}.git`, updates, cred);            // token added here, never in the clone
  await audit.write({ caller, connector: "github", op: "push-branch", params: { repo, refs: updates.map((u) => u.ref) } });
}
```

### 6. The broker (control plane)

```ts
// POST /broker/credentials — called only by mission gateways, each authenticated by its
// machine identity (Fly OIDC, to be confirmed) or a per-mission token.
async function issue(req: { adapter: string; scope: Scope; mission: string; agent: string }) {
  // Second, independent check: the mission's grants are read from the database, not from the request.
  const grants = await policy.grantsFor(req.mission, req.agent);
  if (!grants.allowsScope(req.adapter, req.scope)) return refuse("scope not granted to this mission");

  const root = rootSecrets[req.adapter];             // Fly secrets today; a managed store later
  const cred = await adapters[req.adapter].mint(root, req.scope, ttlFor(req.adapter, req.scope));
  await audit.write({ mission: req.mission, agent: req.agent, adapter: req.adapter, scope: req.scope,
                      expiresAt: cred.expiresAt });
  return cred;                                        // { token, scope, expiresAt }; root never leaves
}
```

### 7. Credential adapters (control plane, one per provider)

```ts
const adapters = {
  // Fly tokens are macaroons: the holder of a broad token can add restrictions without a network call.
  // To confirm: which restrictions Fly honours; fallback: create an app-scoped token with an expiry via Fly's API.
  fly: { mint: (root, { app, access }, ttl) =>
    attenuate(root, [appIs(app), access === "read" ? readOnly() : machinesOnly(), expiresIn(ttl)]) },

  // A JWT signed with the App's private key proves the App's identity; GitHub returns a 1-hour token
  // narrowed to the repositories and permissions asked for.
  "github-app": { mint: async (appKeys, { owner, repo, access, role }) => {
    const jwt = signJwt({ iss: appKeys[role].appId, exp: now() + 540 }, appKeys[role].privateKey);
    const t = await post(`https://api.github.com/app/installations/${appKeys[role].installationId}/access_tokens`,
      { repositories: [repo], permissions: access === "read" ? { contents: "read", issues: "read" }
                                                             : { contents: "write", pull_requests: "write" } },
      { Authorization: `Bearer ${jwt}` });
    return { token: t.token, expiresAt: t.expires_at };
  } },

  // OAuth client credentials for an Atlas service account: a token valid about an hour.
  "atlas-service-account": { mint: async (sa) => {
    const t = await post("https://cloud.mongodb.com/api/oauth/token",
      form({ grant_type: "client_credentials" }), basicAuth(sa.clientId, sa.clientSecret));
    return { token: t.access_token, expiresAt: now() + t.expires_in * 1000 };
  } },

  // OpenRouter: a provisioning key creates a key with its own credit limit; deleted when its time is up.
  openrouter: { mint: async (provisioningKey, { purpose, limitUsd }, ttl) => {
    const k = await post("https://openrouter.ai/api/v1/keys", { name: `software-factory ${purpose}`, limit: limitUsd },
      { Authorization: `Bearer ${provisioningKey}` });
    scheduleDelete(k.hash, now() + ttl);
    return { token: k.key, expiresAt: now() + ttl };
  } },

  // Production's Ops API: exchange Software Factory's client credential at production's token endpoint.
  "magi-ops": { mint: async (client) => {
    const t = await post("https://magi-control.fly.dev/ops/v1/token",
      form({ grant_type: "client_credentials" }), basicAuth(client.id, client.secret));
    return { token: t.access_token, expiresAt: now() + t.expires_in * 1000 };
  } },
};
```

### 8. A skill that uses it

```markdown
---
name: staging-machines
description: Inspect and restart the machines of Software Factory's staging installations on Fly.io.
---
# Staging machines

## Find a stuck machine
ApiCall({ connector: "fly", method: "GET", path: "/apps/magi-staging-missions/machines" })
Look at each machine's `state`. A machine in `replacing` or `starting` for more than ten minutes is
stuck; check its `events` for the last exit.

## Restart it
ApiCall({ connector: "fly", method: "POST", path: "/apps/magi-staging-missions/machines/<id>/restart" })
The user is notified afterwards. Production machines are never touched through the `fly`
connector: a production mission is resumed through `magi-ops` (`POST /missions/<id>/resume`),
which asks the user first.
```

### What each piece is

| Piece | Kind | Where |
|---|---|---|
| `ApiCall`, the git proxy, the gateway's matching, governance call, cache, audit | Platform code, written once | Mission machine |
| The broker and about five adapters | Platform code, one adapter per provider | Control plane |
| Connectors | Data, imported from OpenAPI where possible | Mission configuration |
| Grants and limits | Data, under the governance engine | Mission policy |
| How to do a task | Skills | Mission skills |
