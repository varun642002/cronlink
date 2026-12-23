---
name: check-scheduled-jobs
description: Find scheduled jobs that nothing actually triggers. Use after adding a cron job, before claiming a scheduled feature works, or when a job that should have run has not.
---

# Does anything actually run this job?

```bash
npx github:varun642002/cronlink
```

Matches each job registered in code against whatever could trigger it — a
GitHub Actions workflow, `vercel.json`, terraform, a crontab, or the document
that records your scheduler entries.

## Why this goes wrong so easily

A job that exists but is never called looks **exactly** like a working one. It
is written, reviewed, tested, deployed, and the schedule lives somewhere else
entirely — a cloud console, a terraform file, a page in the docs. Nothing in
the code says "nobody calls this", and no test can tell you.

So after building a scheduled job, check this before saying it works.

## Reading the result

- **"with nothing scheduling them"** is the finding that matters.
- **Documentation counts as a trigger source.** That is weaker than reading
  your cloud provider, and the report says so. If a doc is the only match, the
  real scheduler entry may still be missing — go and look.
- **Orphans** are names something schedules that no code registers, usually a
  rename applied in one place only. They are read from structured config only,
  never from prose.

## What it cannot do

It does not talk to your cloud provider, so it cannot confirm a Cloud Scheduler
or EventBridge entry exists. It tells you whether *anything in the repository*
points at the job. Treat a clean result as "nothing in the repo contradicts
this", not as proof the job runs.
