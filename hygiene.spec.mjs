import { describe, expect, it, vi } from 'vitest';
import { scheduledTasks } from './adapters.mjs';
import { parseArgs, run } from './cli.mjs';
import { runHygiene } from './hygiene.mjs';
import { PLACEMENT_OFF } from './place.mjs';
import { DEFAULT_QUARANTINE_THRESHOLD, resumeScheduler, runDuePluginTasks, taskRunsOnNode } from './scheduler.mjs';

function makePlugin(id, tasks, record = {}) {
  return {
    plugin: {
      id,
      valid: true,
      pluginsDir: '/tmp/plugins',
      manifest: { name: id, tasks, cli: { subcommands: [] } },
    },
    record: { task_runs: {}, task_incidents: {}, task_outcomes: {}, task_nodes: {}, ...record },
  };
}

function makeCore(entries, { runResult = { ok: true, exitCode: 0, output: '{}', durationMs: 10, timedOut: false } } = {}) {
  const byId = new Map(entries.map(e => [e.plugin.id, e]));
  const events = [];
  const patches = [];
  return {
    events,
    patches,
    byId,
    core: {
      discoverPlugins: () => entries.map(e => e.plugin),
      vaultForPluginsDir: () => '/tmp/vault',
      readPluginRecord: (p) => byId.get(p.id)?.record || null,
      ensurePluginRecord: async (p) => {
        const entry = byId.get(p.id);
        if (!entry.record) entry.record = {};
        return entry.record;
      },
      patchPluginRecord: async (p, patch) => {
        const entry = byId.get(p.id);
        patches.push({ id: p.id, patch });
        entry.record = { ...entry.record, ...patch };
      },
      pluginExecutionEnabled: () => true,
      runPluginCommand: vi.fn(async () => (typeof runResult === 'function' ? runResult() : runResult)),
      appendVfsEvent: vi.fn(async (key, payload) => { events.push({ key, payload }); }),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      getMeshSelf: () => ({ hostname: 'cloud.mesh.test', ip: '100.64.0.1' }),
      meshNodeKey: (v) => String(v).toLowerCase(),
    },
  };
}

describe('AUTO-HYGIENE-01: placement state machine, auto-place, quarantine & hygiene', () => {
  it('distinguishes disabled-by-operator (off sentinel) from unplaced and quarantined in adapters', () => {
    const rows = scheduledTasks([{
      id: 'demo',
      name: 'Demo',
      valid: true,
      activation: { enabled: true },
      task_nodes: { 'task-off': PLACEMENT_OFF, 'task-placed': 'cloud.mesh.test' },
      task_incidents: { 'task-placed': { failures: 5, quarantined: true, quarantineReason: 'Failed 5 consecutive runs' } },
      tasks: [
        { command: 'task-off', schedule: '0 * * * *', placement: 'selected-node' },
        { command: 'task-unplaced', schedule: '0 * * * *', placement: 'selected-node' },
        { command: 'task-placed', schedule: '0 * * * *', placement: 'selected-node' },
      ],
    }], { node_id: 'cloud.mesh.test' });

    const byCmd = Object.fromEntries(rows.map(r => [r.command, r]));
    expect(byCmd['task-off'].placement_state).toBe('disabled-by-operator');
    expect(byCmd['task-off'].state).toBe('disabled-by-operator');
    expect(byCmd['task-off'].selected_node).toBeNull();
    expect(byCmd['task-unplaced'].placement_state).toBe('unplaced');
    expect(byCmd['task-unplaced'].state).toBe('unplaced');
    expect(byCmd['task-placed'].placement_state).toBe('selected');
    expect(byCmd['task-placed'].state).toBe('quarantined');
    expect(byCmd['task-placed'].quarantined).toBe(true);
    expect(byCmd['task-placed'].consecutive_failures).toBe(5);
  });

  it('auto-places unplaced selected-node tasks on the daemon node while respecting off and auto_place:false', async () => {
    const entry = makePlugin('alpha', [
      { command: 'sync', schedule: '* * * * *', placement: 'selected-node' },
      { command: 'opt-out', schedule: '* * * * *', placement: 'selected-node', auto_place: false },
      { command: 'disabled-one', schedule: '* * * * *', placement: 'selected-node' },
    ], {
      task_nodes: { 'disabled-one': PLACEMENT_OFF },
      task_runs: { sync: '2026-12-25T10:00' },
    });
    const { core, events } = makeCore([entry]);
    const results = await runDuePluginTasks({
      core,
      now: new Date(2026, 11, 25, 10, 1),
      autoPlace: true,
    });

    expect(entry.record.task_nodes).toEqual({
      'disabled-one': PLACEMENT_OFF,
      sync: 'cloud.mesh.test',
    });
    expect(events.some(e => e.payload.kind === 'plugin.task_placed' && e.payload.command === 'sync')).toBe(true);
    expect(results.some(r => r.command === 'sync' && r.ok)).toBe(true);
    expect(taskRunsOnNode({ command: 'disabled-one', placement: 'selected-node' }, entry.record, { hostname: 'cloud.mesh.test' })).toBe(false);
  });

  it('quarantines a chronically failing non-critical task at threshold and skips future slots until reset', async () => {
    const entry = makePlugin('beta', [
      { command: 'flaky', schedule: '* * * * *', placement: 'per-node' },
    ], {
      task_runs: { flaky: '2026-12-25T10:00' },
      task_incidents: { flaky: { firstSlot: '2026-12-25T09:56', failures: DEFAULT_QUARANTINE_THRESHOLD - 1, alerted: true, lastFailedAt: '2026-12-25T09:00:00Z' } },
    });
    const { core } = makeCore([entry], {
      runResult: { ok: false, exitCode: 1, output: 'boom', durationMs: 20, timedOut: false },
    });

    const firstTick = await runDuePluginTasks({
      core,
      now: new Date(2026, 11, 25, 10, 1),
      enableBackoff: false,
      alert: async () => ({ sent: true }),
    });
    expect(firstTick[0].quarantined).toBe(true);
    expect(entry.record.task_incidents.flaky.quarantined).toBe(true);
    expect(core.runPluginCommand).toHaveBeenCalledTimes(1);

    // Next slot must be skipped without dispatching.
    const secondTick = await runDuePluginTasks({
      core,
      now: new Date(2026, 11, 25, 10, 2),
      enableBackoff: false,
      alert: async () => ({ sent: true }),
    });
    expect(secondTick[0]).toMatchObject({ skipped: true, skipReason: 'quarantined' });
    expect(core.runPluginCommand).toHaveBeenCalledTimes(1);

    // resume --apply --reset clears quarantine.
    const resumed = await resumeScheduler({ core, now: new Date(2026, 11, 25, 10, 2), apply: true, reset: true });
    expect(resumed.quarantined).toHaveLength(1);
    expect(entry.record.task_incidents.flaky).toBeUndefined();
  });

  it('previews and applies hygiene repairs via runHygiene and CLI parsing', async () => {
    expect(parseArgs(['hygiene'])).toEqual({ command: 'hygiene', apply: false, node: null, unscheduleQuarantined: false });
    expect(parseArgs(['hygiene', '--apply', '--node', 'cloud', '--unschedule-quarantined'])).toEqual({
      command: 'hygiene', apply: true, node: 'cloud', unscheduleQuarantined: true,
    });
    expect(() => parseArgs(['hygiene', '--unschedule-quarantined'])).toThrow('requires --apply');
    expect(parseArgs(['resume', '--apply', '--reset'])).toEqual({ command: 'resume', apply: true, latest: false, reset: true });

    const entry = makePlugin('gamma', [
      { command: 'sync', schedule: '0 * * * *', placement: 'selected-node' },
      { command: 'off-task', schedule: '0 * * * *', placement: 'selected-node' },
    ], {
      task_nodes: { 'off-task': PLACEMENT_OFF },
      task_incidents: { sync: { failures: 5, quarantined: true, quarantineReason: 'Failed 5 times' } },
    });
    const { core } = makeCore([entry]);
    const placedCalls = [];
    const preview = await runHygiene('/core', { apply: false }, {
      core,
      readBindings: () => [],
      placeTasks: async (r, opts) => { placedCalls.push(opts); return { ok: true, node: 'cloud.mesh.test' }; },
      resumeScheduler: async () => ({ ok: true, applied: false, tasks: [] }),
    });
    expect(preview.summary.unplaced).toBe(1);
    expect(preview.summary.quarantined).toBe(1);
    expect(placedCalls).toHaveLength(0);

    const applied = await runHygiene('/core', { apply: true, node: 'cloud' }, {
      core,
      readBindings: () => [],
      placeTasks: async (r, opts) => { placedCalls.push(opts); return { ok: true, node: 'cloud.mesh.test' }; },
      resumeScheduler: async () => ({ ok: true, applied: true, tasks: [] }),
    });
    expect(applied.ok).toBe(true);
    expect(placedCalls).toHaveLength(1);
    expect(placedCalls[0]).toMatchObject({ plugin: 'gamma', task: 'sync', node: 'cloud' });

    let out = '';
    await run(['hygiene', '--json'], {
      packageRoot: '/core',
      hygiene: async () => ({ ok: true, applied: false, summary: { unplaced: 0 } }),
      write: (chunk) => { out += chunk; },
    });
    expect(JSON.parse(out).ok).toBe(true);
  });
});
