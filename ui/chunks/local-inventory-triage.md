---
type: ui-chunk:chunk
plugin: automations
id: local-inventory-triage
title: Triage missing automations in local inventory
description: Inspect this machine's source coverage before treating an absent record as a missing automation.
timestamp: "2026-11-08T23:12:00Z"
intents: [why is an automation missing locally, check local automation inventory completeness, narrow fleet automation inventory to this host]
surfaces: [page]
panel: automations
operations: [list, status]
---
<section data-design-component="ledger-note">
  <h2>Start with local source coverage</h2>
  <p>The signed owner ledger shows local source coverage. Check whether the source was read before deciding that a record is absent. Use the owning CLI for other authorized nodes.</p>
</section>
