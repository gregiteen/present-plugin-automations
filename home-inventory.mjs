/** Fixed, local-only owner projection. No caller scopes, raw records or write route. */
import { SOURCES } from './adapters.mjs';
import { redactCredentialDiagnostics } from './diagnostics.mjs';

const limit = 600;
const statuses = new Set(['ok','partial','unsupported','disabled','error','unauthorized','offline','unreachable','unobserved']);
const text = (v,max=240) => typeof v === 'string' ? Array.from(redactCredentialDiagnostics(v)).slice(0,max).join('') : undefined;
const label = row => row.source==='plugin-tasks' && typeof row.command==='string'
  ? (text(row.intent) && !String(row.intent).includes(row.command) ? text(row.intent) : text(row.plugin_name,100) || 'Scheduled plugin task')
  : text(row.name);
const time = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined;
const bool = v => typeof v === 'boolean' ? v : null;
const state = v => statuses.has(v) ? v : 'unknown';
const stableId = /^[a-z-]+:[a-f0-9]{20}$/;

export function projectHomeInventory(value) {
  if (value?.schema_version !== 1 || !Array.isArray(value.nodes) || value.nodes.length !== 1 || value.nodes[0]?.self !== true) throw Error('Local owner inventory required');
  const node = value.nodes[0];
  if (!Array.isArray(node.automations) || !Array.isArray(node.coverage)) throw Error('Invalid owner inventory');
  const eligible = node.automations.filter(row => stableId.test(row?.id || '') && SOURCES.includes(row?.source) && typeof row?.name === 'string');
  const automations = eligible.slice(0,limit).map(row => ({
    id:row.id, source:row.source, name:label(row), state:text(row.state,64) || 'unknown',
    enabled:bool(row.enabled), runner_available:bool(row.runner_available),
    ...(text(row.placement,64) ? { placement:text(row.placement,64) } : {}),
    trigger:{kind:text(row.trigger?.kind,64),summary:text(row.trigger?.summary,160)},
    ...(text(row.last_handled_slot,64) ? {last_handled_slot:text(row.last_handled_slot,64)} : {}),
    last_run:row.last_run ? {state:text(row.last_run.state,64)||'unknown',at:time(row.last_run.at),
      exit_code:Number.isInteger(row.last_run.exit_code)?row.last_run.exit_code:null} : null,
    actions:[],
  }));
  const coverage = node.coverage.filter(row => SOURCES.includes(row?.source))
    .map(row => ({source:row.source,status:state(row.status),checked_at:time(row.checked_at)}));
  const truncated = eligible.length !== node.automations.length || automations.length !== eligible.length;
  return {
    schema_version:1, checked_at:time(value.checked_at), complete:value.complete===true&&!truncated,
    ...(truncated?{truncated:true}:{}),
    nodes:[{node_id:'host-local',hostname:'This node',self:true,status:truncated?'partial':state(node.status),coverage,automations}],
  };
}

export function canReadHomeInventory(auth,req) {
  if (!(auth?.type==='dashboard_session' && auth.local!==true && auth.method!=='mesh' &&
      auth.profile_principal==='local:dashboard' && Array.isArray(auth.scopes) && auth.scopes.includes('*') &&
      typeof req?.cookies?.session==='string' && req.cookies.session.length &&
      req.headers?.['sec-fetch-site'] !== 'cross-site')) return false;
  try { return new URL(req.headers.origin).origin === new URL(req.protocol+'://'+req.get('host')).origin; }
  catch { return false; }
}

export function createHomeInventoryRouter({Router,requireAuth,readInventory}) {
  if (typeof Router!=='function' || typeof requireAuth!=='function' || typeof readInventory!=='function') throw Error('Native Automations owner binding required');
  const router=Router();
  router.post('/api/automations/home-inventory',(_req,res,next)=>{
    res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');next();
  },requireAuth,async(req,res)=>{
    if(!canReadHomeInventory(req.auth,req))return res.status(403).json({ok:false,code:'owner-session-required'});
    if(!req.is('application/json')||!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length||Object.keys(req.query||{}).length)
      return res.status(400).json({ok:false,code:'fixed-local-inventory-only'});
    try{return res.json(projectHomeInventory(await readInventory()));}
    catch{return res.status(503).json({ok:false,code:'automation-inventory-unavailable'});}
  });
  return router;
}
