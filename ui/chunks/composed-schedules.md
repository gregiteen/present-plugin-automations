---
type: ui-chunk:chunk
plugin: automations
id: composed-schedules
title: Composed command schedules and on-demand runs
description: Bind registered Composable CLI commands to workspace schedules, run them on demand, or remove local schedules safely.
timestamp: "2026-12-30T21:42:00Z"
intents: [schedule composed command, run scheduled command on demand, unschedule local composed automation]
surfaces: [page]
operations: [schedule, run, unschedule]
---
<section data-design-component="ledger-note" aria-label="Composed command schedules">
  <p data-design-component="ledger-label">Composed workflows</p>
  <h2>Composed command schedules and runs</h2>
  <p>Use <code>schedule</code> to bind a registered composed command to a recurring cron window, <code>run</code> to execute a bound command immediately on demand, and <code>unschedule</code> to remove the schedule while keeping the command definition.</p>
</section>