# Choosing a model in Pi

**Provisional guide, evaluated 6 December 2026.** The current evidence covers a handful of historical tasks and mostly one attempt per model. The benchmarks used GitHub Copilot through Pi in single-agent mode, without MCP, a live database or E2E tests. They do not establish which model is best at security review or generalise reliably to every task.

## Choose a starting model

Select the model manually with `/model` in Pi. These recommendations do not configure automatic routing.

### Optional shadow advice

If this checkout has the local Pi extension at `.pi/extensions/model-advice/`, use `/reload` and approve project trust if prompted, then run `/route-shadow on` to show a recommendation for each user prompt while keeping the selected model unchanged. `/route-shadow status` shows its state; `/route-shadow off` disables it. Advice is off by default and resets on session replacement or reload. Run `/route-shadow on` again to reset retained advice for a new task.

The rules inspect only the current prompt's keywords and whether an image is attached. They do not understand the full task or guarantee a safe choice. They retain a higher-risk suggestion rather than silently downgrade within a session. No classifier, network call or automatic model switch is used. When session persistence is enabled, the extension records only the category, selected/suggested model IDs and whether advice was retained as custom session metadata, not prompt text; Pi still stores session messages normally. The extension requires an interactive or RPC UI and is not active in print or JSON mode. Since `.pi/` is Git-ignored, this extension and its tests are local to the checkout and are not distributed with this guide.

To check the extension without model calls, run `node --import tsx --test .pi/extensions/model-advice/selftest.mjs .pi/extensions/model-advice/integration-test.mjs`.

| Work | Starting choice | Why and when to change |
|---|---|---|
| Small, well-scoped fixes, tests and explanations | `github-copilot/gpt-6-luna` | Lowest-cost passing option across the early tasks. Escalate if it cannot satisfy the checks or the resulting code performs poorly. |
| Planner algorithms or performance-sensitive code | `github-copilot/gpt-6.1-terra` | In one mixed-roster task it produced a verified eight-round plan with fast execution. Compare the actual implementation against the project's planner benchmark, not just model cost. |
| Complex multi-file changes or an alternative approach | `github-copilot/claude-sonnet-5.5` or `github-copilot/gpt-6.2-sol` | Both passed the available planner checks. Sonnet consumed fewer tokens on some tasks; Sol matched the standard-context token rates but has limited comparative evidence. |
| Difficult unresolved work | `github-copilot/claude-opus-5.5` | Consider after cheaper attempts fail or when the value of an independent attempt justifies its higher cost. Its successful planner retry took a longer allowance and previous attempts were interrupted. |
| Mechanical, low-risk work | Luna; optionally `github-copilot/mai-code-2-flash` | Flash passed simple checks but introduced a worker-listener leak in one task and failed the build on another. Do not rely on it alone for stateful or high-risk changes. |

`github-copilot/mai-code-2` is another option for algorithmic work: its one mixed-roster solution was fast and valid, but used nine rounds where the reference used eight. Gemini 4 Hydrogen and Neon also produced fast eight-round solutions on that fixture, at substantially higher model cost. Use them as alternatives when their outcome is worth testing, not as defaults based on this sample. Haiku's first mixed-roster attempt timed out; a longer fresh attempt passed, so its difficult-task reliability remains unclear.

For parent access, email changes, payments, concurrency and other security- or data-sensitive work, consider Terra or Sonnet as a conservative starting point, **not as a security guarantee**. The model tests did not cover those security scenarios. Require independent review and the relevant positive, negative and concurrency tests regardless of model.

## Escalate and verify

1. Define acceptance criteria and choose a starting model before the session.
2. Run the checks required by [AGENTS.md](../AGENTS.md). For planner changes, run the planner benchmark and check representative runtime, constraints and round counts.
3. If checks fail, important edge cases remain unresolved, or performance is unacceptable, switch to another model. A fresh `/new` session with a concise handoff can avoid carrying irrelevant context; preserve the existing diff and report what was tried and which checks failed.
4. Review the final changes independently. A passing test suite is not proof of correct security, performance or production behaviour.

Pi's `/session` reports usage and an estimated cost. Compare that estimate with GitHub billing where needed; included credits, cache pricing, model changes and interrupted calls affect the final amount. Check [GitHub's current Copilot prices](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing) before making cost assumptions.

## Evidence snapshot

The mixed-position task used the same historical starting snapshot and public reproduction for each model, followed by 62 checks, the API build and a planner benchmark. The table shows estimated cost for each **completed attempt** and the median execution time of the generated planner across three sequential runs of one 100-player fixture, including worker startup. Eight rounds were feasible; more rounds were still valid within the fixture's time window.

| Model | Estimated cost | Rounds | Planner time |
|---|---:|---:|---:|
| Luna | $0.066 / $0.060 | 10 / 11 | 11.650 / 6.526 s |
| Terra | $0.255 | 8 | 0.065 s |
| Sol | $0.416 | 8 | 0.158 s |
| MAI Code 2 | $0.190 | 9 | 0.119 s |
| Sonnet | $0.364 / $0.978 | 8 / 9 | 1.099 / 1.154 s |
| Gemini Hydrogen | $2.047 | 8 | 0.140 s |
| Gemini Neon | $2.628 | 8 | 0.074 s |
| Haiku | $0.145 | 10 | 2.524 s |
| Opus | $4.246 | 8 | 0.074 s |

Luna and Sonnet have two completed attempts shown. Haiku and Opus required fresh retries with a 40-minute watchdog after incomplete 20-minute attempts; the table excludes the cost of those interrupted attempts. Flash is omitted from this table because its completed solution failed the API build. These checks did not set a maximum runtime or require the fewest rounds; all completed attempts in the table passed the automated checks, but they were not comprehensively reviewed or deployed.

For a stronger ranking, benchmark a broader set of real tasks—including security, multi-file work, UI/accessibility and code review—with independent acceptance criteria, repeat attempts and total cost including failed attempts. Keep incomplete runs distinct from failures.
