---
version: alpha
name: Automation Control Ledger
description: Gray glass operations ledger with amber identity, separating scheduling, source coverage and observed runs.
colors:
  primary: "#f2bd63"
  background: "#42464a"
  surface: "#4c4d49"
  text: "#eae7df"
  muted: "#d4d0c2"
  border: "#747068"
  success: "#a8d5b0"
  error: "#ffb5a9"
  focus: "#b8d9ff"
typography:
  body: { fontFamily: "system-ui, sans-serif", fontSize: 14px, lineHeight: 1.45 }
  label: { fontFamily: "ui-monospace, monospace", fontSize: 12px, fontWeight: 700 }
spacing: { sm: 8px, md: 16px, touch: 48px }
rounded: { md: 14px }
components:
  ledger-note:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    padding: "{spacing.md}"
    rounded: "{rounded.md}"
  ledger-label:
    textColor: "{colors.primary}"
    typography: "{typography.label}"
---

# Automations Control Ledger

## Purpose and first-principles decision
An operator checks which work is automated, where its source is available, and whether an observed run failed. An operator needs automation origins and coverage before interpreting counts. Replace the old chronometer card, fixed schedule chips and terminal output: they obscure these tasks and invent healthy state. Retain external element names and host.run because these are useful host contracts.

The control-ledger arrangement pairs an automation index with selected automation provenance. Its branching vector mark represents one trigger feeding several owned runners; it does not imply active work. One brand, Automations, appears once. The amber accent marks selection and refresh; textual state identifies every failure or unknown. No ambient decoration or hardware imitation.

## Hierarchy and screens
The first visible line states whether inventory is unchecked, loading, complete, partial or failed, plus the last actual attempt. Refresh is the primary read action. Four purpose-defined tabs preserve the requested tasks: Scheduled (automation index, not a promise every item uses cron), Nodes (source coverage per node), Audit (observed outcomes separately from handled slots), Run (only source-advertised actions). These are domain views, not generated CLI screens. Filters cover node, source, trigger and observed state.

The selected record shows trigger, enabled state, runner availability, source, placement and origin independently. Unknown values include a reason. Failed reads clear current inventory. Unsupported sources and unavailable nodes remain visible. Counts derive only from returned records and cannot imply coverage completeness.

## Interaction and safety
Native Present Home reads only through the typed owner Automations service, bound to verified host-local global scope and the signed dashboard owner session. No generic native inventory operation exists. Raw list, activity, status and show are private CLI results; this owner-native endpoint omits raw origins, commands, account details, receipts, peer records and action payloads. Denied, unavailable or changing scope clears inventory immediately and never falls back. A separately authorized legacy host may use explicitly granted source actions and inventory; no default grant is assumed. Reject malformed inventory. Disconnect invalidates pending work; reconnect rebinds theme and scope subscriptions.

Share Present's gray glass stage, object, raised, ink, muted and border tokens plus glass opacity/depth/radius/motion. Retain amber identity; light and dark surfaces blend toward gray, rather than black or stark white. Every control is at least 48px, rounded rectangular (14px maximum radius), with visible focus. Tabs support arrow/Home/End, filters have labels, loading/errors use a live region. Compact phone layout uses two-column filters, and the ledger becomes one column under 600px. Right-click, Shift+F10 and long-press offer source-action review only for an actual host-advertised operation; no execution on opening. Reduced motion removes content reveal and button transitions. Native read-only scope has no mesh scan, JSON dump, Run tab or write control. Source-advertised write controls in the explicitly authorized legacy bridge require confirmation; arbitrary commands and credential inputs are absent.

## Verification
Use real dark host tokens, then inspect at 360, 768 and 1280px. Test unchecked/loading/partial/failed/empty states, malformed/auth-rejected requests, escaping, request races, reconnect, tab keyboard behavior and clipboard rejection. Tests use explicit fixtures; the shipped component has no fixtures or seed state. Live source authenticity is a separate backend verification obligation.

## References reviewed 2026-10-29
- [Custom element lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements)
- [Accessible tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
