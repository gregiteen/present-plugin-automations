---
type: ui-chunk:chunk
plugin: automations
id: automation-hygiene
title: Automation hygiene, queue recovery and activity
description: Audit unplaced or quarantined tasks, recover missed slots, prune durable queues and read recent activity.
timestamp: "2026-12-30T21:42:00Z"
intents: [audit automation hygiene, recover missed schedule slots, clean durable task queues, inspect recent automation activity]
surfaces: [page]
operations: [hygiene, resume, queue, activity]
---
<section data-design-component="ledger-note" aria-label="Automation hygiene and queue recovery">
  <p data-design-component="ledger-label">Hygiene · recovery · queues</p>
  <h2>Automation hygiene and queue recovery</h2>
  <p>Preview unplaced, quarantined or missed-slot automations with <code>hygiene</code> and <code>resume</code>, inspect live managed activity with <code>activity</code>, and deduplicate stale durable-queue entries across brains with <code>queue</code> before applying changes.</p>
</section>