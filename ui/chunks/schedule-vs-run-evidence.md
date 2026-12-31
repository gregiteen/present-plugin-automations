---
type: ui-chunk:chunk
plugin: automations
id: schedule-vs-run-evidence
title: Verify that a scheduled automation actually ran
description: Compare the declared schedule and last handled slot with the observed run time and exit state for an automation.
timestamp: "2026-11-08T23:12:00Z"
intents: [verify scheduled automation actually ran, investigate missed schedule slot, compare schedule with observed automation outcome]
surfaces: [page]
panel: automations
operations: [list, show]
---
<section data-design-component="ledger-note">
  <h2>Find observed run evidence</h2>
  <p>Open an automation in the signed owner ledger. Compare its schedule and handled slot with the observed run. For full receipt details use the owning CLI.</p>
</section>
