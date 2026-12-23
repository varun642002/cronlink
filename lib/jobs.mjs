import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs", ".cts"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor"]);

/**
 * Ways a codebase says "this is a scheduled job".
 *
 * Each pattern captures the job's name, because the name is the only thing
 * that can be matched against whatever actually triggers it.
 */
export const JOB_PATTERNS = [
  { id: "registerCronJob", re: /\bregisterCronJob\s*\(\s*['"`]([^'"`]+)['"`]/g },
  { id: "cron.schedule", re: /\bcron\.schedule\s*\(\s*['"`]([^'"`]+)['"`]/g },
  { id: "new CronJob", re: /\bnew\s+CronJob\s*\(\s*['"`]([^'"`]+)['"`]/g },
  { id: "defineJob", re: /\bdefine(?:Cron)?Job\s*\(\s*\{?\s*(?:name\s*:\s*)?['"`]([^'"`]+)['"`]/g },
  { id: "schedule()", re: /\bschedule\s*\(\s*['"`]([^'"`]+)['"`]\s*,/g },
  { id: "agenda.define", re: /\bagenda\.define\s*\(\s*['"`]([^'"`]+)['"`]/g },
  { id: "queue.process", re: /\b\w*[Qq]ueue\.process\s*\(\s*['"`]([^'"`]+)['"`]/g },
];

/**
 * A cron expression, so a name that is actually a schedule is not mistaken for
 * a job name.
 *
 * `cron.schedule('0 9 * * *', fn)` captures the expression, not a name — the
 * job is anonymous there, and reporting `0 9 * * *` as an untriggered job would
 * be nonsense.
 */
export function isCronExpression(text) {
  return /^[\d*,/\-\s]+$/.test(String(text || "").trim()) && String(text).trim().split(/\s+/).length >= 5;
}

/** Find every scheduled job a project registers in code. */
export function findJobs(cwd = process.cwd(), { max = 6000 } = {}) {
  const jobs = new Map();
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
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile() || !CODE_EXT.has(extname(entry.name))) continue;
      scanned++;
      let text = "";
      try {
        if (statSync(full).size > 2 * 1024 * 1024) continue;
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      const rel = relative(cwd, full);

      for (const { id, re } of JOB_PATTERNS) {
        const pattern = new RegExp(re.source, re.flags);
        let m;
        while ((m = pattern.exec(text))) {
          const name = m[1];
          if (!name || isCronExpression(name)) continue;
          // A declaration of the helper is not a use of it.
          if (/\b(?:export\s+)?function\s+registerCronJob/.test(text.slice(Math.max(0, m.index - 80), m.index + 10)))
            continue;
          if (!jobs.has(name)) jobs.set(name, { name, how: id, places: [] });
          const entry = jobs.get(name);
          if (entry.places.length < 3) entry.places.push(`${rel}:${lineAt(text, m.index)}`);
        }
      }
    }
  };

  walk(cwd);
  return { scanned, jobs: [...jobs.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

export function lineAt(source, index) {
  return String(source).slice(0, index).split(/\r?\n/).length;
}
