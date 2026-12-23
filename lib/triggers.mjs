import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, extname } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor"]);
const TRIGGER_EXT = new Set([".yml", ".yaml", ".json", ".tf", ".tfvars", ".md", ".toml", ".cron", ".txt", ".sh"]);

/**
 * Files that can actually cause a job to run, or that record how it is caused.
 *
 * A doc counts. That is a deliberate choice: on a real project the only record
 * of the Cloud Scheduler entries was a table in `docs/SCHEDULER.md`, and a job
 * missing from that table was a job nobody had ever scheduled. Treating the doc
 * as the inventory is weaker than reading the cloud provider, and far better
 * than having no answer at all — so the report always says which source matched.
 */
export function findTriggerFiles(cwd = process.cwd(), { max = 3000 } = {}) {
  const files = [];
  let scanned = 0;

  const walk = (dir) => {
    if (scanned > max) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned > max) return;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        // .github holds the workflows, so it is the one dot-directory to enter.
        if (entry.name === ".github") {
          walk(full);
          continue;
        }
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      const named = /^(?:crontab|Procfile|vercel\.json|now\.json|app\.yaml|cron\.yaml)$/i.test(entry.name);
      if (!TRIGGER_EXT.has(ext) && !named) continue;
      scanned++;
      try {
        if (statSync(full).size > 1024 * 1024) continue;
        files.push({ file: relative(cwd, full), text: readFileSync(full, "utf8") });
      } catch {}
    }
  };

  walk(cwd);
  return files;
}

/** Which kind of trigger source a file is, for the report. */
export function kindOf(file) {
  const path = String(file || "").replace(/\\/g, "/");
  if (/^\.github\/workflows\//i.test(path)) return "github-actions";
  if (/vercel\.json$|now\.json$/i.test(path)) return "vercel";
  if (/\.tf$|\.tfvars$/i.test(path)) return "terraform";
  if (/cron\.ya?ml$|app\.ya?ml$/i.test(path)) return "app-engine";
  if (/crontab/i.test(path)) return "crontab";
  if (/\.md$/i.test(path)) return "documentation";
  return "config";
}

/**
 * Does this file schedule anything at all?
 *
 * A yaml file that merely mentions a job name is not a trigger. Requiring some
 * sign of scheduling keeps a README that happens to list job names from
 * counting as proof that they run.
 */
export function schedulesAnything(text) {
  return /\bschedule\b|\bcron\b|\bcrons\b|cloud_scheduler|\*\s+\*\s+\*|\b\d+\s+\d+\s+\*\s+\*\s+\*/i.test(
    String(text || "")
  );
}

/**
 * Match each job against the files that could trigger it.
 *
 * A job is "triggered" when its name appears in a file that also shows signs of
 * scheduling. Name matching is coarse, and that is the right direction to err:
 * saying a scheduled job is unscheduled sends someone chasing a problem that is
 * not there, which is worse than missing one.
 */
export function linkJobs(jobs, triggerFiles) {
  const scheduling = triggerFiles.filter((f) => schedulesAnything(f.text));
  const linked = [];

  for (const job of jobs) {
    const escaped = job.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[^\\w-])${escaped}(?:[^\\w-]|$)`);
    const found = scheduling.filter((f) => re.test(f.text)).map((f) => ({ file: f.file, kind: kindOf(f.file) }));
    linked.push({ ...job, triggers: found });
  }

  // Names something schedules that no code registers: usually a rename applied
  // in one place and not the other.
  //
  // Documentation is deliberately excluded here. A doc is prose, and a
  // kebab-case word in prose is as likely to be `us-central1`, `http-method` or
  // `walk-in` as a job id — on one real project that produced 64 "orphans",
  // none of them a job. Structured config states a job name in a field, so it
  // can be read; prose cannot.
  const known = new Set(jobs.map((j) => j.name));
  const orphans = [];
  for (const f of scheduling) {
    if (kindOf(f.file) === "documentation") continue;
    for (const name of namesIn(f.text)) {
      if (known.has(name) || orphans.some((o) => o.name === name)) continue;
      orphans.push({ name, file: f.file, kind: kindOf(f.file) });
    }
  }

  return { linked, orphans, consideredFiles: scheduling.map((f) => ({ file: f.file, kind: kindOf(f.file) })) };
}

/**
 * Job-like names a trigger file mentions.
 *
 * Only kebab-case words with at least one dash: that is what a job id looks
 * like, and anything looser turns every English word in a doc into a job.
 */
export function namesIn(text) {
  const out = new Set();
  // Only where a structured file states a job: a `job`/`name`/`path` field, or
  // a cron endpoint. A bare kebab-case word anywhere in the file is not enough.
  const patterns = [
    /\b(?:job|name|id|task)\s*[:=]\s*["']?([a-z][a-z0-9]*(?:-[a-z0-9]+){1,4})\b/gi,
    /\/(?:internal\/)?cron\/([a-z][a-z0-9]*(?:-[a-z0-9]+){1,4})\b/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(String(text || "")))) out.add(m[1].toLowerCase());
  }
  return [...out];
}

export function hasTriggerSources(cwd) {
  return existsSync(join(cwd, ".github", "workflows")) || existsSync(join(cwd, "vercel.json"));
}
