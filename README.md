<div align="center">

# 🔁 cronlink

### Which scheduled jobs has nothing ever scheduled?

*Written, reviewed, tested, deployed. Has never run once.*

[![MIT License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-plugin-D97757)](https://claude.com/claude-code)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-32-success.svg)](test/smoke.mjs)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

</div>

---

## 😖 The problem

A job that exists but is never called looks **exactly** like a working one.

The code is there. The tests pass. It deployed cleanly. And the thing that
actually calls it lives somewhere else entirely — a cloud console nobody has
opened since, a terraform file, a line in a runbook. Nothing in the repository
says "nobody triggers this", and no test can tell you, because the test calls
the function directly.

So it sits there. The daily report that has never been sent. The reminder that
has never gone out. Discovered weeks later, by someone asking why.

## ✨ What it does

Matches every job registered in code against everything that could trigger it.

```text
  jobs registered in code   12
  with something scheduling them   11
  with nothing scheduling them     1

  trigger sources read:
        github-actions   .github/workflows/cron.yml
        documentation    docs/SCHEDULER.md

  1 job(s) nothing appears to trigger:
        service-reminders              src/db/cronJobs.ts:28

  A job that exists but is never called looks exactly like a working one:
  it is built, it is tested, it is deployed, and it has never run.
```

## 🔎 What it reads

**Jobs**, from the shapes codebases use to register them: `registerCronJob`,
`cron.schedule`, `new CronJob`, `defineJob`, `agenda.define` and
`queue.process`.

**Triggers**, from anything that can cause one to run:

| Source | Example |
|---|---|
| `github-actions` | `.github/workflows/*.yml` with a `schedule:` |
| `vercel` | `vercel.json` crons |
| `terraform` | `google_cloud_scheduler_job`, EventBridge rules |
| `crontab` | a committed crontab |
| `app-engine` | `cron.yaml` |
| `documentation` | the markdown table that records your scheduler entries |

A file only counts if it shows some sign of scheduling. A README that merely
lists job names is not evidence that they run.

## 📄 Documentation counts, and that is a compromise

On a real project the **only** record of the Cloud Scheduler entries was a table
in `docs/SCHEDULER.md`, and a job missing from that table was a job nobody had
ever scheduled. Treating the doc as the inventory is weaker than asking the
cloud provider — and far better than having no answer.

So the report always names the source that matched, and says plainly:

```text
  Matching is by name, and a documentation file counts as a trigger source,
  so this is weaker than reading your cloud provider. Check the source named.
```

A clean result means *nothing in the repository contradicts this*, not *the job
definitely runs*.

## 🚀 Install

```bash
claude plugin marketplace add varun642002/cronlink
```

```bash
claude plugin install cronlink@cronlink
```

Or run it directly, no install:

```bash
npx github:varun642002/cronlink
```

## 🖥️ CLI

```bash
cronlink                 # check this project
cronlink --dir ../api    # check somewhere else
cronlink --jobs          # just the jobs found in code
cronlink --sources       # just the files that schedule anything
cronlink --json          # machine-readable
```

| Exit code | Meaning |
|---|---|
| `0` | Every job has something scheduling it, or there are no jobs |
| `1` | A job has nothing scheduling it |

## 🧠 Keeping it believable

**A cron expression is not a job name.** `cron.schedule('0 9 * * *', fn)` names
no job at all, and reporting `0 9 * * *` as an untriggered job would be
nonsense.

**The helper's own declaration is not a use of it.**
`export function registerCronJob(...)` does not register a job.

**Partial names do not match.** A job called `sweep` is not triggered by a line
mentioning `nightly-sweep`.

**Orphans are read from structured config only, never from prose.** The first
version scanned documentation for job-like names and reported **64 orphans** on
one project — `us-central1`, `http-method`, `walk-in`, none of them jobs. You
cannot tell a job name from a region name in prose, so now only a `job:`,
`name:` or `/cron/<name>` field counts, and only in a config file.

## ⚠️ Worth knowing

- **It never contacts your cloud provider.** No API calls, no credentials. It
  answers from the repository alone.
- **Matching is by name.** A job triggered through an indirection the repository
  does not spell out will read as untriggered.
- **It errs toward saying a job is triggered.** Claiming a working job is broken
  sends someone chasing a problem that is not there, which is worse than missing
  one.
- **An orphan is usually a half-applied rename**, not a missing job.

## 📄 License

MIT — see [LICENSE](LICENSE).
