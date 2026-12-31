---
type: ui-chunk:chunk
plugin: automations
id: pending-control
title: Confirm pending task cancellation
description: Review the local source-owned control, confirm the pending task target, and verify its final cancellation receipt.
timestamp: "2026-11-08T10:14:00Z"
intents: [cancel pending local durable automation, source owned task cancellation receipt, pending task safety controls]
surfaces: [page]
operations: [list, show, cancel]
---
<section data-design-component="ledger-note" aria-label="Confirm pending task cancellation">
  <p data-design-component="ledger-label">Local controls</p>
  <h2>Confirm pending task cancellation</h2>
  <p>The native owner ledger is read-only. Use a verified owning CLI or explicitly authorized source action to inspect and confirm a cancellation. Verify the final owner receipt.</p>
</section>
