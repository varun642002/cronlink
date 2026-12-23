#!/usr/bin/env node
import { findJobs } from "../lib/jobs.mjs";
import { findTriggerFiles, linkJobs } from "../lib/triggers.mjs";
import { formatReport } from "../lib/report.mjs";

const HELP = `cronlink — which scheduled jobs has nothing ever scheduled?

  cronlink                 check this project
  cronlink --dir DIR       check somewhere else
  cronlink --jobs          just list the jobs found in code
  cronlink --sources       just list the files that schedule anything
  cronlink --json          machine-readable
  cronlink --help          this text

A job that exists but is never called looks exactly like a working one: built,
tested, deployed, and never run. This matches each job registered in code
against whatever could trigger it — a workflow, vercel.json, terraform, a
crontab, or the doc that records your scheduler entries.

Exit code is 1 when a job has nothing scheduling it.
`;

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const value = (n, fallback) => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

if (flag("--help") || flag("-h")) {
  process.stdout.write(HELP);
  process.exit(0);
}

const cwd = value("--dir", process.cwd());
const { jobs, scanned } = findJobs(cwd);
const triggerFiles = findTriggerFiles(cwd);
const { linked, orphans, consideredFiles } = linkJobs(jobs, triggerFiles);
const result = { cwd, scanned, jobs: linked, orphans, consideredFiles };

if (flag("--jobs")) {
  for (const j of linked) process.stdout.write(`  ${j.name.padEnd(30)} ${j.how.padEnd(16)} ${j.places[0] || ""}\n`);
  process.exit(0);
}
if (flag("--sources")) {
  for (const f of consideredFiles) process.stdout.write(`  ${f.kind.padEnd(16)} ${f.file}\n`);
  process.exit(0);
}

process.stdout.write((flag("--json") ? JSON.stringify(result, null, 2) : formatReport(result)) + "\n");
process.exit(linked.some((j) => !j.triggers.length) ? 1 : 0);
