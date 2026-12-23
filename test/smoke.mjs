import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

import { findJobs, isCronExpression, lineAt } from "../lib/jobs.mjs";
import { findTriggerFiles, linkJobs, kindOf, schedulesAnything, namesIn } from "../lib/triggers.mjs";
import { formatReport } from "../lib/report.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..", "bin", "cronlink.mjs");

let passed = 0;
let failed = 0;
const made = [];

const test = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}`);
    console.error(`      ${err.message.split("\n").join("\n      ")}`);
  }
};

function project(files) {
  const dir = mkdtempSync(join(tmpdir(), "cronlink-"));
  made.push(dir);
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body, "utf8");
  }
  return dir;
}

const analyse = (dir) => {
  const { jobs, scanned } = findJobs(dir);
  const { linked, orphans, consideredFiles } = linkJobs(jobs, findTriggerFiles(dir));
  return { cwd: dir, scanned, jobs: linked, orphans, consideredFiles };
};

const runCli = (args, cwd) => {
  try {
    return { out: execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" }), code: 0 };
  } catch (err) {
    return { out: String(err.stdout || "") + String(err.stderr || ""), code: err.status };
  }
};

// ------------------------------------------------------------- finding jobs

test("findJobs reads registerCronJob", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('nightly-sweep', fn);" });
  const { jobs } = findJobs(dir);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].name, "nightly-sweep");
  assert.equal(jobs[0].how, "registerCronJob");
});

test("findJobs reads several framework shapes", () => {
  const dir = project({
    "src/a.ts": "new CronJob('send-digest', fn);",
    "src/b.ts": "agenda.define('reindex-search', fn);",
    "src/c.ts": "emailQueue.process('welcome-mail', fn);",
  });
  assert.deepEqual(
    findJobs(dir).jobs.map((j) => j.name).sort(),
    ["reindex-search", "send-digest", "welcome-mail"]
  );
});

test("a cron expression is not mistaken for a job name", () => {
  // `cron.schedule('0 9 * * *', fn)` names no job; reporting the expression as
  // an untriggered job would be nonsense.
  const dir = project({ "src/a.ts": "cron.schedule('0 9 * * *', fn);" });
  assert.deepEqual(findJobs(dir).jobs, []);
});

test("isCronExpression knows one when it sees one", () => {
  assert.equal(isCronExpression("0 9 * * *"), true);
  assert.equal(isCronExpression("*/10 7-21 * * *"), true);
  assert.equal(isCronExpression("nightly-sweep"), false);
});

test("the declaration of the helper is not a use of it", () => {
  const dir = project({ "src/core.ts": "export function registerCronJob(name: string, fn: CronJob): void {}" });
  assert.deepEqual(findJobs(dir).jobs, []);
});

test("the same job in two files is reported once with both places", () => {
  const dir = project({
    "src/a.ts": "registerCronJob('shared-job', fn);",
    "src/b.ts": "registerCronJob('shared-job', other);",
  });
  const { jobs } = findJobs(dir);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].places.length, 2);
});

test("findJobs skips node_modules", () => {
  const dir = project({ "node_modules/p/i.js": "registerCronJob('vendor-job', fn);" });
  assert.deepEqual(findJobs(dir).jobs, []);
});

test("lineAt reports a 1-based line", () => {
  assert.equal(lineAt("a\nb\nc", 2), 2);
});

// ----------------------------------------------------------- trigger files

test("kindOf names the source", () => {
  assert.equal(kindOf(".github/workflows/cron.yml"), "github-actions");
  assert.equal(kindOf("vercel.json"), "vercel");
  assert.equal(kindOf("infra/main.tf"), "terraform");
  assert.equal(kindOf("docs/SCHEDULER.md"), "documentation");
  assert.equal(kindOf("crontab"), "crontab");
});

test("schedulesAnything needs a sign of scheduling", () => {
  // A README that merely lists job names is not proof that they run.
  assert.equal(schedulesAnything("schedule:\n  - cron: '0 9 * * *'"), true);
  assert.equal(schedulesAnything("Our jobs are nightly-sweep and send-digest."), false);
});

test("findTriggerFiles enters .github but not other dot directories", () => {
  const dir = project({
    ".github/workflows/cron.yml": "on:\n  schedule:\n    - cron: '0 9 * * *'",
    ".secret/hidden.yml": "schedule: yes",
  });
  const files = findTriggerFiles(dir).map((f) => f.file.replace(/\\/g, "/"));
  assert.ok(files.some((f) => f.includes(".github/workflows/cron.yml")));
  assert.ok(!files.some((f) => f.includes(".secret")));
});

// --------------------------------------------------------------- linking

test("a job a workflow schedules is linked", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    ".github/workflows/cron.yml": "on:\n  schedule:\n    - cron: '0 9 * * *'\njobs:\n  run:\n    steps:\n      - run: curl /cron/nightly-sweep",
  });
  const result = analyse(dir);
  assert.equal(result.jobs[0].triggers.length, 1);
  assert.equal(result.jobs[0].triggers[0].kind, "github-actions");
});

test("a job nothing schedules is reported", () => {
  // The whole point: built, tested, deployed, never run.
  const dir = project({
    "src/jobs.ts": "registerCronJob('never-runs', fn);\nregisterCronJob('nightly-sweep', fn);",
    ".github/workflows/cron.yml": "on:\n  schedule:\n    - cron: '0 9 * * *'\nsteps:\n  - run: curl /cron/nightly-sweep",
  });
  const untriggered = analyse(dir).jobs.filter((j) => !j.triggers.length);
  assert.equal(untriggered.length, 1);
  assert.equal(untriggered[0].name, "never-runs");
});

test("documentation counts as a trigger source", () => {
  // On a real project the only record of the scheduler entries was a table in
  // a markdown file, and a job missing from it had never been scheduled.
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    "docs/SCHEDULER.md": "| nightly-sweep | `0 9 * * *` | day |\nschedule entries above",
  });
  const result = analyse(dir);
  assert.equal(result.jobs[0].triggers[0].kind, "documentation");
});

test("a file that mentions a job but schedules nothing does not count", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    "README.md": "We have a job called nightly-sweep.",
  });
  assert.equal(analyse(dir).jobs[0].triggers.length, 0);
});

test("a partial name does not count as a match", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('sweep', fn);",
    ".github/workflows/c.yml": "schedule:\n  - cron: '0 9 * * *'\nrun: curl /cron/nightly-sweep",
  });
  assert.equal(analyse(dir).jobs[0].triggers.length, 0, "sweep must not match nightly-sweep");
});

// --------------------------------------------------------------- orphans

test("a scheduled name no code registers is an orphan", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    ".github/workflows/c.yml": "schedule:\n  - cron: '0 9 * * *'\njob: old-sweep-name",
  });
  const { orphans } = analyse(dir);
  assert.ok(orphans.some((o) => o.name === "old-sweep-name"), JSON.stringify(orphans));
});

test("documentation never produces orphans", () => {
  // Prose cannot be read for job names: on one real project this produced 64
  // "orphans" including us-central1, http-method and walk-in.
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    "docs/SCHEDULER.md": "schedule entries: region us-central1, http-method POST, walk-in customers",
  });
  assert.deepEqual(analyse(dir).orphans, []);
});

test("a job id must be kebab-case to count as an orphan", () => {
  assert.deepEqual(namesIn("job: run"), []);
  assert.deepEqual(namesIn("job: old-sweep-name"), ["old-sweep-name"]);
});

test("namesIn reads a cron endpoint path", () => {
  assert.deepEqual(namesIn("curl https://x/internal/cron/service-reminders"), ["service-reminders"]);
});

// ---------------------------------------------------------------- report

test("the report says plainly when nothing schedules anything", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('never-runs', fn);" });
  const text = formatReport(analyse(dir));
  assert.match(text, /No file in this project schedules anything/);
});

test("the report explains why an untriggered job is invisible", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('never-runs', fn);" });
  assert.match(formatReport(analyse(dir)), /looks exactly like a working one/);
});

test("the report admits its own weakness when a doc was the source", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('a-job', fn);\nregisterCronJob('b-job', fn);",
    "docs/S.md": "schedule: a-job at 0 9 * * *",
  });
  assert.match(formatReport(analyse(dir)), /weaker than reading your cloud provider/);
});

test("the report congratulates a fully linked project", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    ".github/workflows/c.yml": "schedule:\n  - cron: '0 9 * * *'\nrun: curl /cron/nightly-sweep",
  });
  assert.match(formatReport(analyse(dir)), /Every registered job has something that schedules it/);
});

test("the report copes with a project that has no jobs", () => {
  assert.match(formatReport(analyse(project({ "src/a.ts": "export const a = 1;" }))), /Nothing to check/);
});

// ------------------------------------------------------------------- CLI

test("the CLI exits 1 when a job has no trigger", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('never-runs', fn);" });
  const { out, code } = runCli([], dir);
  assert.equal(code, 1);
  assert.match(out, /never-runs/);
});

test("the CLI exits 0 when every job is triggered", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('nightly-sweep', fn);",
    ".github/workflows/c.yml": "schedule:\n  - cron: '0 9 * * *'\nrun: curl /cron/nightly-sweep",
  });
  assert.equal(runCli([], dir).code, 0);
});

test("the CLI exits 0 on a project with no jobs", () => {
  assert.equal(runCli([], project({ "src/a.ts": "export const a = 1;" })).code, 0);
});

test("--jobs lists what was found in code", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('nightly-sweep', fn);" });
  assert.match(runCli(["--jobs"], dir).out, /nightly-sweep/);
});

test("--sources lists the files that schedule anything", () => {
  const dir = project({
    "src/jobs.ts": "registerCronJob('a-job', fn);",
    ".github/workflows/c.yml": "schedule:\n  - cron: '0 9 * * *'",
  });
  assert.match(runCli(["--sources"], dir).out, /github-actions/);
});

test("--json gives the result as data", () => {
  const dir = project({ "src/jobs.ts": "registerCronJob('never-runs', fn);" });
  const parsed = JSON.parse(runCli(["--json"], dir).out);
  assert.equal(parsed.jobs.length, 1);
  assert.deepEqual(parsed.jobs[0].triggers, []);
});

test("--help prints usage and exits 0", () => {
  const { out, code } = runCli(["--help"], process.cwd());
  assert.equal(code, 0);
  assert.match(out, /has nothing ever scheduled/);
});

for (const dir of made) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
