/**
 * Token FinOps Governor for scheduled plugin automations.
 * Separates Lane 0 (zero-token deterministic hygiene) from Lane 1 (LLM-powered background tasks),
 * enforcing a global kill switch, daily/hourly run caps, and 24-hour per-signature cooldowns.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

export const COST_TIERS = Object.freeze(['zero', 'local', 'frontier']);

const FRONTIER_TASKS = new Set([
  'code-quality:repair-watch --notify --json',
  'operator-alerts:responder-reconcile --json',
  'project-manager:reconcile',
  'meta-harness:usage-drain',
  'openwiki:auto-refresh',
  'skill-manager:optimize',
  'ai-safety:upgrade-plan',
]);

const LOCAL_LLM_TASKS = new Set([
  'automations:dream --all-brains --scheduled',
  'google-accounts:job-mail-check',
]);

export const DEFAULT_FINOPS_POLICY = Object.freeze({
  llmBackgroundEnabled: false,
  maxDailyLlmRuns: 5,
  maxHourlyLlmRuns: 2,
  signatureCooldownHours: 24,
  skipArchivedBrains: true,
  harness: 'agy',
  model: 'gemini-helium-low',
  minAgyQuotaPercent: 10,
});

export function defaultFinOpsPaths(homeDir = os.homedir()) {
  const dir = path.join(homeDir, '.agent', 'skills', 'total-recall', 'config', 'automations');
  return {
    policyPath: path.join(dir, 'finops-policy.json'),
    ledgerPath: path.join(dir, 'finops-ledger.json'),
  };
}

export function taskCostTier(pluginId, task) {
  const declared = String(task?.cost_tier || '').trim().toLowerCase();
  if (COST_TIERS.includes(declared)) return declared;
  const key = `${pluginId}:${String(task?.command || '').trim()}`;
  if (FRONTIER_TASKS.has(key)) return 'frontier';
  if (LOCAL_LLM_TASKS.has(key)) return 'local';
  return 'zero';
}

export function signatureHash(pluginId, command, detail = '') {
  return createHash('sha256')
    .update(JSON.stringify([String(pluginId), String(command), String(detail).slice(0, 200)]))
    .digest('hex')
    .slice(0, 16);
}

export function readFinOpsPolicy(policyPath = defaultFinOpsPaths().policyPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    return { ...DEFAULT_FINOPS_POLICY, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_FINOPS_POLICY };
  }
}

export function writeFinOpsPolicy(patch = {}, policyPath = defaultFinOpsPaths().policyPath) {
  const current = readFinOpsPolicy(policyPath);
  const next = { ...current };
  if (patch.llmBackgroundEnabled !== undefined) {
    if (typeof patch.llmBackgroundEnabled !== 'boolean') throw new Error('llmBackgroundEnabled must be a boolean');
    next.llmBackgroundEnabled = patch.llmBackgroundEnabled;
  }
  if (patch.maxDailyLlmRuns !== undefined) {
    if (!Number.isInteger(patch.maxDailyLlmRuns) || patch.maxDailyLlmRuns < 0) throw new Error('maxDailyLlmRuns must be a non-negative integer');
    next.maxDailyLlmRuns = patch.maxDailyLlmRuns;
  }
  if (patch.maxHourlyLlmRuns !== undefined) {
    if (!Number.isInteger(patch.maxHourlyLlmRuns) || patch.maxHourlyLlmRuns < 0) throw new Error('maxHourlyLlmRuns must be a non-negative integer');
    next.maxHourlyLlmRuns = patch.maxHourlyLlmRuns;
  }
  if (patch.signatureCooldownHours !== undefined) {
    if (!Number.isFinite(patch.signatureCooldownHours) || patch.signatureCooldownHours < 0) throw new Error('signatureCooldownHours must be a non-negative number');
    next.signatureCooldownHours = patch.signatureCooldownHours;
  }
  if (patch.skipArchivedBrains !== undefined) {
    if (typeof patch.skipArchivedBrains !== 'boolean') throw new Error('skipArchivedBrains must be a boolean');
    next.skipArchivedBrains = patch.skipArchivedBrains;
  }
  if (patch.harness !== undefined) {
    if (typeof patch.harness !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(patch.harness)) throw new Error('harness must be a valid harness id');
    next.harness = patch.harness;
  }
  if (patch.model !== undefined) {
    if (typeof patch.model !== 'string' || !patch.model.trim() || patch.model.length > 180 || /[\x00-\x20]/.test(patch.model)) throw new Error('model must be a valid model id');
    next.model = patch.model.trim();
  }
  if (patch.minAgyQuotaPercent !== undefined) {
    if (!Number.isFinite(patch.minAgyQuotaPercent) || patch.minAgyQuotaPercent < 0 || patch.minAgyQuotaPercent > 100) throw new Error('minAgyQuotaPercent must be between 0 and 100');
    next.minAgyQuotaPercent = patch.minAgyQuotaPercent;
  }
  next.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  fs.writeFileSync(policyPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

export function readFinOpsLedger(ledgerPath = defaultFinOpsPaths().ledgerPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      return { runs: Array.isArray(parsed.runs) ? parsed.runs : [], cooldowns: parsed.cooldowns || {} };
    }
  } catch { /* fresh ledger */ }
  return { runs: [], cooldowns: {} };
}

export function writeFinOpsLedger(ledger, ledgerPath = defaultFinOpsPaths().ledgerPath) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
}

export function evaluateFinOpsGate({ pluginId, task, now = new Date(), policy = DEFAULT_FINOPS_POLICY, ledger = { runs: [], cooldowns: {} } }) {
  const tier = taskCostTier(pluginId, task);
  if (tier === 'zero') return { allow: true, tier, reason: 'zero-token-lane' };

  if (policy.llmBackgroundEnabled !== true) {
    return { allow: false, tier, reason: 'llm-background-paused' };
  }

  const nowMs = now.getTime();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const hourAgo = nowMs - 3_600_000;

  const recentRuns = (ledger.runs || []).filter((r) => Number.isFinite(r?.at) && r.at >= dayStart.getTime());
  if (recentRuns.length >= (policy.maxDailyLlmRuns ?? DEFAULT_FINOPS_POLICY.maxDailyLlmRuns)) {
    return { allow: false, tier, reason: 'daily-llm-budget-exhausted', usedToday: recentRuns.length };
  }

  const hourlyRuns = recentRuns.filter((r) => r.at >= hourAgo);
  if (hourlyRuns.length >= (policy.maxHourlyLlmRuns ?? DEFAULT_FINOPS_POLICY.maxHourlyLlmRuns)) {
    return { allow: false, tier, reason: 'hourly-velocity-cap-reached', usedThisHour: hourlyRuns.length };
  }

  const sig = signatureHash(pluginId, task?.command || '');
  const cooldownUntil = ledger.cooldowns?.[sig];
  if (Number.isFinite(cooldownUntil) && cooldownUntil > nowMs) {
    return { allow: false, tier, reason: 'signature-cooldown-active', cooldownUntil: new Date(cooldownUntil).toISOString() };
  }

  return { allow: true, tier, reason: 'within-budget' };
}

export function recordFinOpsLlmRun(ledger, { pluginId, command, now = new Date(), ok = true, policy = DEFAULT_FINOPS_POLICY }) {
  const nowMs = now.getTime();
  const cutoff = nowMs - 48 * 3_600_000;
  const runs = [...(ledger.runs || []).filter((r) => Number.isFinite(r?.at) && r.at >= cutoff), { pluginId, command, at: nowMs, ok }];
  const cooldowns = { ...(ledger.cooldowns || {}) };
  if (!ok) {
    const hours = Number.isFinite(policy.signatureCooldownHours) ? policy.signatureCooldownHours : DEFAULT_FINOPS_POLICY.signatureCooldownHours;
    cooldowns[signatureHash(pluginId, command)] = nowMs + hours * 3_600_000;
  }
  return { runs, cooldowns };
}
