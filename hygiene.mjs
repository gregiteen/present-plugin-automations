/**
 * Automations hygiene engine.
 *
 * Previews or applies deterministic safe repairs on the local node:
 *  - Auto-places unplaced `selected-node` tasks (never overriding explicit `off`)
 *  - Advances stale missed schedule slots via `resumeScheduler`
 *  - Surfaces quarantined and chronically failing tasks/bindings for operator action
 *  - Optionally unschedules quarantined composed bindings with `--unschedule-quarantined`
 */
import os from 'node:os';
import { coreModule } from './adapters.mjs';
import { DEFAULT_AUTOMATIONS_NODE, PLACEMENT_OFF, placeTasks } from './place.mjs';
import { loadCore, resumeScheduler } from './scheduler.mjs';
import { asTasks, manageBinding, readBindings } from './bindings.mjs';

export async function runHygiene(root, options = {}, deps = {}) {
  const apply = options.apply === true;
  const unscheduleQuarantined = options.unscheduleQuarantined === true;
  const targetNode = options.node || DEFAULT_AUTOMATIONS_NODE;
  const projectRoot = deps.projectRoot || options.projectRoot || os.homedir();
  const load = deps.load || (name => coreModule(root, name));
  const core = deps.core || await (deps.loadCore || loadCore)(root);
  const selfNode = deps.selfNode !== undefined ? deps.selfNode : core.getMeshSelf?.();
  const place = deps.placeTasks || ((r, opts) => placeTasks(r, opts, { load, cwd: projectRoot }));
  const resume = deps.resumeScheduler || resumeScheduler;
  const bindingsReader = deps.readBindings || readBindings;
  const unschedule = deps.unscheduleBinding || ((r, id) => manageBinding(r, { command: 'unschedule', name: id }));

  const findings = {
    unplaced: [],
    quarantined: [],
    failing: [],
    missed_slots: [],
  };
  const actions = [];

  for (const plugin of core.discoverPlugins(projectRoot)) {
    if (!plugin.valid || !Array.isArray(plugin.manifest?.tasks) || plugin.manifest.tasks.length === 0) continue;
    if (!core.pluginExecutionEnabled(plugin, { projectRoot })) continue;
    const record = core.readPluginRecord(plugin) || {};
    const taskNodes = record.task_nodes || {};
    const incidents = record.task_incidents || {};

    let tasks = plugin.manifest.tasks;
    if (plugin.id === 'automations') {
      try { tasks = [...tasks, ...asTasks(bindingsReader())]; } catch { /* ignore */ }
    }

    for (const task of tasks) {
      if (task.placement === 'selected-node') {
        const raw = typeof taskNodes[task.command] === 'string' ? taskNodes[task.command].trim() : '';
        if (!raw && task.auto_place !== false) {
          findings.unplaced.push({ plugin: plugin.id, command: task.command, schedule: task.schedule });
          if (apply) {
            try {
              const placed = await place(root, { plugin: plugin.id, task: task.command, node: targetNode, off: false });
              actions.push({ kind: 'place', ok: true, plugin: plugin.id, command: task.command, node: placed.node });
            } catch (error) {
              actions.push({ kind: 'place', ok: false, plugin: plugin.id, command: task.command, error: error.message });
            }
          }
        } else if (raw === PLACEMENT_OFF) {
          // Intentionally disabled by operator; never auto-place.
        }
      }

      const incident = incidents[task.command];
      if (incident?.quarantined === true) {
        findings.quarantined.push({
          plugin: plugin.id,
          command: task.command,
          binding_id: task.binding_id || null,
          composed_command: task.composed_command || null,
          failures: incident.failures || 0,
          quarantined_at: incident.quarantinedAt || null,
          reason: incident.quarantineReason || null,
        });
        if (apply && unscheduleQuarantined && task.binding_id) {
          try {
            const res = await unschedule(root, task.binding_id);
            actions.push({ kind: 'unschedule', ok: res?.ok === true, binding_id: task.binding_id, name: task.composed_command || task.command });
          } catch (error) {
            actions.push({ kind: 'unschedule', ok: false, binding_id: task.binding_id, error: error.message });
          }
        }
      } else if (incident?.failures >= 2) {
        findings.failing.push({
          plugin: plugin.id,
          command: task.command,
          binding_id: task.binding_id || null,
          failures: incident.failures,
          first_slot: incident.firstSlot || null,
          last_failed_at: incident.lastFailedAt || null,
        });
      }
    }
  }

  const resumePreview = await resume({ core, projectRoot, apply });
  findings.missed_slots = resumePreview.tasks || [];
  if (apply && findings.missed_slots.length) {
    actions.push({ kind: 'resume-skip', ok: resumePreview.ok === true, count: findings.missed_slots.length });
  }

  return {
    ok: actions.every(a => a.ok !== false),
    applied: apply,
    node: selfNode?.hostname || os.hostname(),
    target_node: targetNode,
    summary: {
      unplaced: findings.unplaced.length,
      quarantined: findings.quarantined.length,
      failing: findings.failing.length,
      missed_slots: findings.missed_slots.length,
      actions_taken: actions.length,
    },
    findings,
    actions,
  };
}
