export function formatReport(result) {
  const { jobs, orphans, consideredFiles, scanned } = result;

  if (!jobs.length) {
    return `cronlink: ${scanned} file(s) checked, no scheduled jobs registered in code. Nothing to check.`;
  }

  const untriggered = jobs.filter((j) => !j.triggers.length);
  const lines = [];

  lines.push(`  jobs registered in code   ${jobs.length}`);
  lines.push(`  with something scheduling them   ${jobs.length - untriggered.length}`);
  lines.push(`  with nothing scheduling them     ${untriggered.length}`);
  lines.push("");

  if (consideredFiles.length) {
    lines.push("  trigger sources read:");
    for (const f of consideredFiles.slice(0, 8)) lines.push(`        ${f.kind.padEnd(16)} ${f.file}`);
    if (consideredFiles.length > 8) lines.push(`        ...and ${consideredFiles.length - 8} more`);
  } else {
    lines.push("  No file in this project schedules anything, so nothing here can run on a timer.");
  }
  lines.push("");

  if (untriggered.length) {
    lines.push(`  ${untriggered.length} job(s) nothing appears to trigger:`);
    for (const job of untriggered.slice(0, 25)) {
      lines.push(`        ${job.name.padEnd(30)} ${job.places[0] || ""}`);
    }
    if (untriggered.length > 25) lines.push(`        ...and ${untriggered.length - 25} more`);
    lines.push(
      "",
      "  A job that exists but is never called looks exactly like a working one:",
      "  it is built, it is tested, it is deployed, and it has never run."
    );
    lines.push("");
  }

  if (orphans.length) {
    lines.push(`  ${orphans.length} name(s) something schedules that no code registers:`);
    for (const o of orphans.slice(0, 12)) lines.push(`        ${o.name.padEnd(30)} ${o.file}`);
    if (orphans.length > 12) lines.push(`        ...and ${orphans.length - 12} more`);
    lines.push("  Usually a rename applied in one place and not the other.", "");
  }

  if (!untriggered.length && !orphans.length) {
    lines.push("  Every registered job has something that schedules it.");
  } else {
    lines.push(
      "  Matching is by name, and a documentation file counts as a trigger source,",
      "  so this is weaker than reading your cloud provider. Check the source named."
    );
  }
  return lines.join("\n");
}
