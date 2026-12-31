---
type: ui-chunk:chunk
plugin: automations
id: run-evidence
title: Automation run evidence
description: Inspect the source-owned automation record, schedule, last handled slot and actual outcome by stable ID.
timestamp: "2026-11-08T10:14:00Z"
intents: [inspect automation run outcome, audit handled slot and exit code, show automation by stable ID]
surfaces: [page]
operations: [show]
---
<section data-design-component="ledger-note" aria-label="Automation run evidence">
  <p data-design-component="ledger-label">Observed runs</p>
  <h2>Automation run evidence</h2>
  <p>Inspect the signed local owner ledger. A handled slot records scheduler activity, not execution. For full receipts and authorized source details, use the owning CLI.</p>
</section>
