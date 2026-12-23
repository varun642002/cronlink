# Contributing to cronlink

Thanks for looking. Small, focused pull requests are very welcome.

## Running the tests

No dependencies, no build step:

```bash
git clone https://github.com/varun642002/cronlink && cd cronlink && node test/smoke.mjs
```

The suite builds throwaway projects with jobs, workflows and docs, and asserts
each link is found or correctly not found. Every change needs a test.

## Things worth knowing before you change something

- **Err toward saying a job is triggered.** Telling someone a working job is
  broken sends them chasing a problem that is not there, which is worse than
  missing one. That is why documentation counts as a source and why matching is
  generous.
- **Prose cannot be read for job names.** The first version scanned docs for
  kebab-case words and reported 64 orphans on one project — `us-central1`,
  `http-method`, `walk-in`. Orphans now come only from structured config, from a
  `job:`/`name:` field or a `/cron/<name>` path, and there is a test asserting
  documentation never produces one.
- **A cron expression is not a job name.** `cron.schedule('0 9 * * *', fn)`
  registers an anonymous job; capturing the expression as a name is nonsense.
  `isCronExpression` guards this.
- **A job id is kebab-case.** Requiring at least one dash is what stopped `run`
  from being reported as an orphan.
- **The helper's declaration is not a use.** `export function registerCronJob`
  must not count as registering a job.
- **Partial names must not match**: `sweep` is not `nightly-sweep`.
- **The report must keep admitting its limits.** It never contacts a cloud
  provider, and a clean result means only that nothing in the repository
  contradicts the job running. There is a test for that wording.

## Adding a framework

Add a pattern to `JOB_PATTERNS` that captures the job's **name**, and a test
using the real call shape. A pattern that captures a schedule or a callback is
worse than none.

## License

By contributing you agree your work is released under the [MIT License](LICENSE).
