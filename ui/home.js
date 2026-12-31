/** Automations control ledger. Values come only from the inventory owner. */
const SCREENS = [
  { id: 'scheduled', label: 'Scheduled' }, { id: 'nodes', label: 'Nodes' },
  { id: 'audit', label: 'Audit' }, { id: 'run', label: 'Run' },
];
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (value) => String(value ?? 'unknown').replaceAll('_', ' ').replaceAll('-', ' ');
const date = (value) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : '— not recorded';
const stateClass = (value) => ['error', 'failed', 'offline', 'unreachable', 'unauthorized', 'quarantined', 'unplaced'].includes(value) ? 'bad' : 'neutral';

/** Decode the host wrapper without turning command failures into inventory. */
export function decodeInventory(result) {
  if (result?.success === false || (typeof result?.exitCode === 'number' && result.exitCode !== 0) || (typeof result?.code === 'number' && result.code !== 0)) {
    throw new Error(result.error || 'Inventory command failed');
  }
  let data = result?.output !== undefined ? result.output : result;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { throw new Error('Inventory returned invalid JSON'); }
  }
  if (!data || !Array.isArray(data.nodes) || data.nodes.some((node) => !node || !Array.isArray(node.automations))) {
    throw new Error('Inventory response is incomplete or unsupported');
  }
  return data;
}

export class AutomationsElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.screen = 'scheduled';
    this.filters = { node: '', source: '', trigger: '', state: '' };
    this.inventory = null;
    this.phase = 'unchecked';
    this.error = '';
    this.feedback = '';
    this.selected = '';
    this.request = 0;
    this.attemptedAt = null;
    this.pendingControl = null;
    this.localOnly = true;
    this.showInventoryJson = false;
    this.boundClick = (event) => this.click(event);
    this.boundChange = (event) => this.change(event);
    this.boundKey = (event) => this.key(event);
    this.contextRecord = '';
    this.boundContext = event => this.openContext(event);
    this.boundPress = event => this.beginPress(event);
    this.boundMove = event => this.movePress(event);
    this.boundRelease = () => this.clearPress();
    this.boundScreen = (event) => {
      if (event.detail?.pluginId === this.host?.pluginId) this.selectScreen(event.detail.screen);
    };
  }

  _applyTheme(theme) {
    this.setAttribute("data-theme", theme === "dark" || theme?.darkMode === true || theme?.surface === "ink-dark" ? "dark" : "light");
  }
  get host() { return this._host; }
  get isScoped() { return typeof this._host?.onScopeChange === 'function'; }
  canInvoke(command) { return !this.isScoped && Array.isArray(this.host?.operations) && this.host.operations.includes(command); }
  isOwnerLocalScope() {
    const scope=this.host?.scope;
    const view=scope?.view;
    return scope?.status==='ready' && view?.node?.local===true && view.node.online===true &&
      typeof view.node.id==='string' && view.node.id!=='' && view.node.id!=='local' &&
      view.workspace?.id==='global' && typeof view.account==='string' && view.account.length>0 && !view.profile;
  }
  set host(value) {
    this.releaseHost();
    this.request++;
    this.inventory=null; this.pendingControl=null; this.contextRecord=''; this.selected=''; this.showInventoryJson=false;
    this._host = value;
    if(this.isScoped){this.localOnly=true;if(this.screen==='run')this.screen='scheduled';}
    if(this.isConnected){this.bindHost();void this.refresh();}
  }
  releaseHost() {
    if(typeof this._unsubTheme==='function')this._unsubTheme();
    if(typeof this._unsubScope==='function')this._unsubScope();
    this._unsubTheme=null;this._unsubScope=null;
  }
  bindHost() {
    this.releaseHost();
    const initial=this.host?.surface?.theme?.();
    if(initial)this._applyTheme(initial);
    if(typeof this.host?.surface?.onThemeChange==='function')this._unsubTheme=this.host.surface.onThemeChange(next=>this._applyTheme(next));
    if(this.isScoped)this._unsubScope=this.host.onScopeChange(()=>{
      this.request++;this.controller?.abort();this.inventory=null;this.pendingControl=null;
      this.contextRecord='';this.selected='';this.showInventoryJson=false;this.localOnly=true;
      this.filters={node:'',source:'',trigger:'',state:''};void this.refresh();
    });
  }
  get screens() { return this.isScoped?SCREENS.filter(screen=>screen.id!=='run'):SCREENS; }

  connectedCallback() {
    if (!this.hasAttribute("data-theme")) {
      const dark = typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-color-scheme: dark)").matches;
      this._applyTheme(this._host?.surface?.theme?.() || (dark ? "dark" : "light"));
    }
    this.shadowRoot.addEventListener('click', this.boundClick);
    this.shadowRoot.addEventListener('change', this.boundChange);
    this.shadowRoot.addEventListener('keydown', this.boundKey);
    this.shadowRoot.addEventListener('contextmenu', this.boundContext);
    this.shadowRoot.addEventListener('pointerdown', this.boundPress);
    this.shadowRoot.addEventListener('pointermove', this.boundMove);
    this.shadowRoot.addEventListener('pointerup', this.boundRelease);
    this.shadowRoot.addEventListener('pointercancel', this.boundRelease);
    window.addEventListener('plugin-show-screen', this.boundScreen);
    this.bindHost();
    this.render();
    if (this.host) void this.refresh();
  }

  disconnectedCallback() {
    this.releaseHost();this.clearPress();
    this.request++;
    this.controller?.abort();
    this.shadowRoot.removeEventListener('click', this.boundClick);
    this.shadowRoot.removeEventListener('change', this.boundChange);
    this.shadowRoot.removeEventListener('keydown', this.boundKey);
    this.shadowRoot.removeEventListener('contextmenu', this.boundContext);
    this.shadowRoot.removeEventListener('pointerdown', this.boundPress);
    this.shadowRoot.removeEventListener('pointermove', this.boundMove);
    this.shadowRoot.removeEventListener('pointerup', this.boundRelease);
    this.shadowRoot.removeEventListener('pointercancel', this.boundRelease);
    window.removeEventListener('plugin-show-screen', this.boundScreen);
  }

  async invoke(command, args = []) {
    if (!this.host?.run || !this.canInvoke(command)) throw new Error('Authenticated automation bridge unavailable for this operation');
    return this.host.run(command, args);
  }

  async refresh() {
    const request = ++this.request;
    this.controller?.abort();
    this.controller = new AbortController();
    this.phase = 'loading'; this.inventory = null; this.error = ''; this.feedback = ''; this.pendingControl = null;
    this.showInventoryJson = false;
    this.attemptedAt = new Date().toISOString();
    this.contextRecord='';
    if(this.isScoped && (!this.isOwnerLocalScope() || typeof this.host?.automationsInventory!=='function')){
      this.phase='error';
      this.error=this.host?.scope?.status==='resolving'?'Resolving signed scope…':'Automations requires an authenticated local owner workspace.';
      this.render();return;
    }
    this.render();
    try {
      const read=this.isScoped?this.host.automationsInventory():this.invoke('list',this.localOnly?['--local']:[]);
      const data=decodeInventory(await read);
      if(this.isScoped && (data.nodes.length!==1 || data.nodes[0]?.node_id!=='host-local' || data.nodes[0].self!==true ||
          data.nodes[0].automations.some(row=>!Array.isArray(row.actions)||row.actions.length)))throw Error('Owner inventory response is outside the selected scope');
      if (request !== this.request || !this.isConnected) return;
      this.inventory = data; this.phase = 'ready';
    } catch (error) {
      if (request !== this.request || !this.isConnected) return;
      this.inventory = null; this.phase = 'error';
      this.error = error.message || 'Automation inventory unavailable';
    }
    this.render();
  }

  records() {
    return (this.inventory?.nodes || []).flatMap((node) => node.automations.map((item) => ({
      ...item, _node: node, _key: `${node.node_id || node.ip || node.hostname}:${item.id || `${item.plugin_id}:${item.command}`}`,
    })));
  }
  filteredRecords() {
    return this.records().filter((item) =>
      (!this.filters.node || this.nodeKey(item._node) === this.filters.node) &&
      (!this.filters.source || item.source === this.filters.source) &&
      (!this.filters.trigger || item.trigger?.kind === this.filters.trigger) &&
      (!this.filters.state || item.state === this.filters.state));
  }
  nodeKey(node) { return String(node.node_id || node.ip || node.hostname || ''); }
  selectedRecord() {
    const records = this.filteredRecords();
    return records.find((item) => item._key === this.selected) || records[0];
  }
  selectScreen(screen, focus = false) {
    if (!this.screens.some((item) => item.id === screen)) return;
    this.screen = screen; this.feedback = ''; this.pendingControl = null; this.contextRecord=''; this.render();
    this.host?.screenChanged?.(screen);
    if (focus) this.shadowRoot.querySelector(`[data-screen="${screen}"]`)?.focus();
  }
  key(event) {
    if(event.key==='Escape' && this.contextRecord){const key=this.contextRecord;this.contextRecord='';this.render();[...this.shadowRoot.querySelectorAll('[data-record]')].find(el=>el.dataset.record===key)?.focus();return;}
    if((event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))&&event.target.closest('[data-record]')){this.openContext(event);return;}
    const tab = event.target.closest('[data-screen]');
    if (!tab) return;
    const screens=this.screens;
    const index = screens.findIndex((item) => item.id === tab.dataset.screen);
    const next = event.key === 'ArrowRight' ? (index + 1) % screens.length
      : event.key === 'ArrowLeft' ? (index + screens.length - 1) % screens.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? screens.length - 1 : null;
    if (next === null) return;
    event.preventDefault(); this.selectScreen(screens[next].id, true);
  }
  change(event) {
    const filter = event.target.dataset.filter;
    if (!(filter in this.filters)) return;
    this.filters[filter] = event.target.value; this.selected = ''; this.pendingControl = null; this.contextRecord=''; this.render();
    this.shadowRoot.querySelector(`[data-filter="${filter}"]`)?.focus();
  }
  availableActions(item) {
    return (Array.isArray(item?.actions)?item.actions:[]).map((action,index)=>({action,index}))
      .filter(({action})=>this.canInvoke(action.command) && ['read','write','destructive','send'].includes(action.effect) && Array.isArray(action.args) && action.args.every(arg=>typeof arg==='string'));
  }
  openContext(event) {
    const button=event.target.closest('[data-record]');
    const item=this.filteredRecords().find(row=>row._key===button?.dataset.record);
    if(!item || !this.availableActions(item).length)return;
    event.preventDefault();
    this.selected=item._key;this.contextRecord=item._key;this.pendingControl=null;
    this.render();this.shadowRoot.querySelector('[data-action="context-controls"]')?.focus();
  }
  beginPress(event) {
    this.clearPress();
    if(event.pointerType!=='touch')return;
    const button=event.target.closest('[data-record]');
    const item=this.filteredRecords().find(row=>row._key===button?.dataset.record);
    if(!item||!this.availableActions(item).length)return;
    this.press={x:event.clientX,y:event.clientY,timer:setTimeout(()=>{
      this.ignoreRecordTapUntil=Date.now()+700; this.openContext({target:button,preventDefault(){}});this.press=null;
    },500)};
  }
  movePress(event) {
    if(this.press && Math.hypot(event.clientX-this.press.x,event.clientY-this.press.y)>12)this.clearPress();
  }
  clearPress(){if(this.press)clearTimeout(this.press.timer);this.press=null;}
  click(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.screen) this.selectScreen(button.dataset.screen, true);
    else if (button.dataset.record) {
      if(Date.now()<(this.ignoreRecordTapUntil||0))return;
      this.selected = button.dataset.record; this.pendingControl = null; this.contextRecord=''; this.render();
      const selected = [...this.shadowRoot.querySelectorAll('[data-record]')].find((item) => item.dataset.record === this.selected);
      selected?.focus();
    } else if (button.dataset.action === 'context-controls') {this.contextRecord='';this.selectScreen('run');}
    else if (button.dataset.action === 'context-close') {this.contextRecord='';this.render();}
    else if (button.dataset.action === 'refresh') void this.refresh();
    else if (button.dataset.action === 'scope' && !this.isScoped && this.canInvoke('list')) { this.localOnly = !this.localOnly; void this.refresh(); }
    else if (button.dataset.action === 'hygiene-apply') void this.runHygieneAction();
    else if (button.dataset.action === 'filter-attention') {
      this.filters.state = button.dataset.state || '';
      this.selected = '';
      this.screen = 'scheduled';
      this.render();
    }
    else if (button.dataset.action === 'inventory-json') this.toggleInventoryJson();
    else if (button.dataset.action === 'confirm-control') void this.executeControl(this.pendingControl?.index, true);
    else if (button.dataset.action === 'dismiss-control') { this.pendingControl = null; this.render(); }
    else if (button.dataset.control) void this.executeControl(Number(button.dataset.control));
  }

  toggleInventoryJson() {
    if (!this.inventory || this.isScoped) return;
    this.showInventoryJson = !this.showInventoryJson;
    this.render();
    if (this.showInventoryJson) {
      const field = this.shadowRoot.querySelector('#inventory-json-value');
      field.focus();
      field.select();
    } else {
      this.shadowRoot.querySelector('[data-action="inventory-json"]').focus();
    }
  }

  async executeControl(index, confirmed = false) {
    const item = this.selectedRecord();
    const action = item?.actions?.[index];
    if (!action || typeof action.command !== 'string' || !Array.isArray(action.args) || !action.args.every((arg) => typeof arg === 'string')) return;
    if (!this.canInvoke(action.command)) {
      this.feedback = 'Action unavailable for this access level'; this.render(); return;
    }
    if (!['read', 'write', 'destructive', 'send'].includes(action.effect)) {
      this.feedback = 'Action unavailable: source did not declare its effect'; this.render(); return;
    }
    if (action.effect !== 'read') {
      if (!confirmed) { this.pendingControl = { key: item._key, index }; this.render(); return; }
      if (this.pendingControl?.key !== item._key || this.pendingControl.index !== index) return;
    }
    this.pendingControl = null;
    this.feedback = 'Submitting source action…'; this.render();
    const request = this.request;
    try {
      const result = await this.invoke(action.command, action.args);
      if (request !== this.request || !this.isConnected) return;
      if (result?.success === false || result?.code > 0 || result?.exitCode > 0) throw new Error(result.error || 'Source rejected the action');
      await this.refresh();
      if (this.isConnected) this.feedback = 'Source action completed; inventory refreshed';
    } catch (error) {
      if (request !== this.request || !this.isConnected) return;
      this.feedback = `Action failed: ${error.message}`;
    }
    if (this.isConnected) this.render();
  }

  async runHygieneAction() {
    if(!this.canInvoke('hygiene'))return;
    this.feedback = 'Running automation hygiene…'; this.render();
    const request = this.request;
    try {
      const result = await this.invoke('hygiene', ['--apply']);
      if (request !== this.request || !this.isConnected) return;
      if (result?.success === false || result?.code > 0 || result?.exitCode > 0) throw new Error(result.error || 'Hygiene failed');
      await this.refresh();
      if (this.isConnected) this.feedback = 'Hygiene applied; inventory refreshed';
    } catch (error) {
      if (request !== this.request || !this.isConnected) return;
      this.feedback = `Hygiene failed: ${error.message}`;
    }
    if (this.isConnected) this.render();
  }

  renderNeedsAttention() {
    if (this.phase !== 'ready') return '';
    const all = this.records();
    const unplaced = all.filter((item) => item.state === 'unplaced').length;
    const quarantined = all.filter((item) => item.state === 'quarantined').length;
    const failing = all.filter((item) => item.source === 'plugin-tasks' && item.last_run?.state === 'failed' && item.state !== 'quarantined').length;
    if (!unplaced && !quarantined && !failing) return '';
    const parts = [
      unplaced ? `${unplaced} unplaced` : '',
      quarantined ? `${quarantined} quarantined` : '',
      failing ? `${failing} failing` : '',
    ].filter(Boolean).join(' · ');
    const canHygiene = this.canInvoke('hygiene');
    return `<div class="attention-bar" role="region" aria-label="Needs attention"><div><strong>Needs attention</strong><small>${escape(parts)}</small></div><div class="attention-actions">${unplaced ? `<button type="button" data-action="filter-attention" data-state="unplaced">Show unplaced</button>` : ''}${quarantined ? `<button type="button" data-action="filter-attention" data-state="quarantined">Show quarantined</button>` : ''}${canHygiene ? `<button type="button" class="refresh" data-action="hygiene-apply">Run hygiene</button>` : ''}</div></div>`;
  }

  renderFilters() {
    const records = this.records();
    const options = (values, selected) => '<option value="">All</option>' + [...new Set(values.filter(Boolean))].sort().map((value) => `<option value="${escape(value)}" ${selected === value ? 'selected' : ''}>${escape(words(value))}</option>`).join('');
    return `<div class="filters${this.isScoped?' scoped':''}">
      ${this.isScoped?'':`<label>Node<select data-filter="node">${'<option value="">All</option>' + (this.inventory?.nodes || []).map((node) => `<option value="${escape(this.nodeKey(node))}" ${this.filters.node === this.nodeKey(node) ? 'selected' : ''}>${escape(node.hostname || node.ip || 'Unnamed node')}</option>`).join('')}</select></label>`}
      <label>Source<select data-filter="source">${options(records.map((item) => item.source), this.filters.source)}</select></label>
      <label>Trigger<select data-filter="trigger">${options(records.map((item) => item.trigger?.kind), this.filters.trigger)}</select></label>
      <label>State<select data-filter="state">${options(records.map((item) => item.state), this.filters.state)}</select></label>
    </div>`;
  }

  renderDetails(item, controls = false) {
    if (!item) return '<section class="detail"><h3>No automation selected</h3><p>Select a record after discovery.</p></section>';
    const knownBool = (value, yes, no) => value === true ? yes : value === false ? no : '— not reported';
    const run = item.last_run;
    return `<section class="detail"><p class="eyebrow">${escape(words(item.source || 'source not reported'))}</p><h3>${escape(item.name || item.intent || item.id || item.command)}</h3>
      <dl>
        <dt>Trigger</dt><dd>${escape(item.trigger?.summary || item.schedule || '— not reported')} <span class="subtle">${escape(item.trigger?.kind || '')}</span></dd>
        <dt>Enabled</dt><dd>${escape(knownBool(item.enabled, 'Enabled', 'Disabled'))}</dd>
        <dt>Runner</dt><dd>${escape(knownBool(item.runner_available, 'Available', 'Unavailable'))}</dd>
        ${this.isScoped?'':`<dt>Node</dt><dd>${escape(item._node.hostname || item._node.ip || '— not reported')}</dd>`}
        <dt>Placement</dt><dd>${escape(words(item.placement || 'not reported'))}</dd>
        ${this.isScoped?'':`<dt>Origin</dt><dd class="mono">${escape(item.origin || item.id || '— not reported')}</dd>`}
        <dt>Last handled slot</dt><dd>${escape(item.last_handled_slot || '— not recorded')}</dd>
        <dt>Observed run</dt><dd>${run ? `${escape(words(run.state))} · ${escape(date(run.at))}${run.exit_code != null ? ` · exit ${escape(run.exit_code)}` : ''}` : '— no run outcome recorded'}</dd>
      </dl>
      ${controls ? this.renderControls(item) : '<p class="note">A handled slot is scheduling evidence. It does not establish a successful run.</p>'}
    </section>`;
  }
  renderControls(item) {
    const actions = this.availableActions(item);
    const pending = this.pendingControl?.key === item._key ? actions.find(entry=>entry.index===this.pendingControl.index)?.action : null;
    return `<div class="source-actions">${actions.length ? actions.map(({action,index}) => `<button data-control="${index}" ${this.feedback === 'Submitting source action…' ? 'disabled' : ''}>${escape(action.label || words(action.command))}<span class="effect">${escape(action.effect || 'effect not declared')}</span></button>`).join('') : '<p>No executable controls were advertised by this source.</p>'}</div>${pending ? `<section class="confirmation" role="group" aria-label="Confirm source action"><p>${escape(pending.label || words(pending.command))}: <strong>${escape(item.name || item.id)}</strong>?</p><div class="source-actions"><button data-action="confirm-control">Confirm ${escape(pending.label || words(pending.command))}</button><button data-action="dismiss-control">Keep unchanged</button></div></section>` : ''}<p class="note">Actions are delegated to the source owner. Available controls depend on its capabilities and your access.</p>`;
  }
  renderScheduled() {
    const records = this.filteredRecords();
    return `${this.renderFilters()}<div class="ledger"><section class="index"><h3>Automation index <span class="count">${records.length}</span></h3>${records.length ? `<ul>${records.map((item) => `<li><button data-record="${escape(item._key)}" aria-pressed="${this.selectedRecord()?._key === item._key}"><span><strong>${escape(item.name || item.intent || item.id || item.command)}</strong><small>${this.isScoped?'':escape(item._node.hostname || item._node.ip)+' · '}${escape(words(item.source || 'source not reported'))}</small></span><span class="state ${stateClass(item.state)}">${escape(words(item.state))}</span></button>${this.contextRecord===item._key&&this.availableActions(item).length?`<div class="context-actions" role="group" aria-label="Automation actions"><button data-action="context-controls">Review source actions</button><button data-action="context-close">Close</button></div>`:''}</li>`).join('')}</ul>` : '<p>No records match these filters.</p>'}</section>${this.renderDetails(this.selectedRecord())}</div>`;
  }
  renderNodes() {
    const nodes = this.inventory?.nodes || [];
    return `<div class="node-grid">${nodes.map((node) => `<section class="node"><header><h3>${escape(node.hostname || node.ip || 'Unnamed node')}</h3><span class="state ${stateClass(node.status)}">${escape(words(node.status))}</span></header><p class="mono">${escape(node.ip || node.node_id || '— address not reported')}</p>${node.error ? `<p class="bad">${escape(node.error)}</p>` : ''}${Array.isArray(node.coverage) && node.coverage.length ? `<ul class="coverage">${node.coverage.map((coverage) => `<li><div><strong>${escape(words(coverage.source))}</strong><span class="state ${stateClass(coverage.status)}">${escape(words(coverage.status))}</span></div>${coverage.error ? `<p>${escape(coverage.error)}</p>` : ''}<small>${escape(date(coverage.checked_at))}</small></li>`).join('')}</ul>` : '<p>— source coverage was not reported. This node cannot establish complete discovery.</p>'}</section>`).join('') || '<p>No mesh nodes were reported.</p>'}</div>`;
  }
  renderAudit() {
    const records = this.filteredRecords();
    return `${this.renderFilters()}<p class="note">Observed outcomes only. Declarations and handled slots do not prove execution.</p><ul class="audit">${records.map((item) => `<li><div><strong>${escape(item.name || item.id || item.command)}</strong><small>${escape(item._node.hostname || item._node.ip)} · ${escape(words(item.source))}</small></div><div><span class="state ${stateClass(item.last_run?.state)}">${escape(item.last_run ? words(item.last_run.state) : 'No observed run')}</span><small>${escape(date(item.last_run?.at))}</small>${item.last_run?.exit_code != null ? `<small>Exit ${escape(item.last_run.exit_code)}</small>` : ''}</div></li>`).join('') || '<li>No records match these filters.</li>'}</ul>`;
  }
  renderRun() {
    const records = this.filteredRecords();
    return `${this.renderFilters()}<div class="ledger"><section class="index"><h3>Choose a source-owned action</h3><p>Only advertised controls are executable.</p><ul>${records.map((item) => `<li><button data-record="${escape(item._key)}" aria-pressed="${this.selectedRecord()?._key === item._key}"><span><strong>${escape(item.name || item.id || item.command)}</strong><small>${escape(item._node.hostname || item._node.ip)} · ${(item.actions || []).length} advertised controls</small></span></button></li>`).join('')}</ul></section>${this.renderDetails(this.selectedRecord(), true)}</div>`;
  }
  render() {
    const focus = this.shadowRoot.activeElement;
    const focusedAction = focus?.dataset.action;
    const status = this.phase === 'loading' ? 'Checking sources' : this.phase === 'error' ? 'Inventory unavailable'
      : this.phase === 'ready' ? (this.inventory.complete === true ? 'Discovery complete' : 'Partial discovery') : 'Not checked';
    const content = this.phase !== 'ready' ? `<div class="empty"><h3>${escape(status)}</h3><p>${escape(this.phase === 'error' ? this.error : this.phase === 'loading' ? 'Reading automation sources and node availability…' : 'Refresh to inspect automation sources.')}</p></div>`
      : this.screen === 'nodes' ? this.renderNodes() : this.screen === 'audit' ? this.renderAudit() : this.screen === 'run' ? this.renderRun() : this.renderScheduled();
    const pending = this.inventory?.pendingCount;
    const threshold = this.inventory?.queueDepthThreshold;
    const queueWarning = this.inventory?.queueDepthWarning === true;
    const hasQueueDepth = Number.isFinite(pending) || Number.isFinite(threshold) || queueWarning;
    const queueDepth = this.phase === 'ready' && hasQueueDepth
      ? `<small class="queue-depth${queueWarning ? ' bad' : ''}" data-queue-warning="${queueWarning}">${queueWarning ? 'Queue depth warning · ' : 'Queue depth '}${Number.isFinite(pending) ? escape(pending) : '— pending not reported'} / ${Number.isFinite(threshold) ? escape(threshold) : '— threshold not reported'}</small>` : '';
    const inventoryJson = this.showInventoryJson ? `
      <label for="inventory-json-value">Inventory JSON</label>
      <p id="inventory-json-help" class="note">Copy the selection with your browser’s Copy command or Ctrl+C / ⌘C.</p>
      <textarea id="inventory-json-value" aria-describedby="inventory-json-help" rows="8" readonly>${escape(JSON.stringify(this.inventory, null, 2))}</textarea>` : '';
    this.shadowRoot.innerHTML = `
      <style>
      :host {
        --automation-bg:color-mix(in srgb,var(--ph-stage-bg,#dce1e3) 55%,#dce1e3);
        --automation-surface:color-mix(in srgb,color-mix(in srgb,var(--ph-obj-bg,#f0eeea) var(--glass-opacity,68%),transparent) 88%,#deddd7);
        --automation-raised:color-mix(in srgb,var(--ph-raised,#e1e3e3) 55%,#e6e2d9);
        --automation-text:color-mix(in srgb,var(--ph-obj-ink,#353b3f) 65%,#3f3c36);
        --automation-muted:color-mix(in srgb,var(--ph-muted,#526169) 60%,#5c5548);
        --automation-border:color-mix(in srgb,var(--ph-obj-border,#c5c9ca) 65%,#c6c2b6);
        --automation-accent:#865b22;
        --automation-accent-ink:#f9f4eb;
        --automation-selected:#e8dcc6;
        --automation-selected-ink:#694917;
        --automation-error:#a03345;
        --automation-focus:#865b22;
        --automation-radius:var(--glass-radius-card,22px);
        --automation-control:min(var(--glass-radius-button,14px),14px);
        --automation-shadow:var(--glass-depth,0 18px 40px -18px #25303a55);
        display:block;min-width:0;min-block-size:100%;overscroll-behavior:contain;
        color:var(--automation-text);background:var(--automation-bg);color-scheme:light;
        font:14px/1.5 var(--ph-font-sans,'Space Grotesk',system-ui,sans-serif);
      }
      :host([data-theme="dark"]) {
        --automation-bg:color-mix(in srgb,var(--ph-stage-bg,#303437) 45%,#42464a);
        --automation-surface:color-mix(in srgb,color-mix(in srgb,var(--ph-obj-bg,#3b3e42) var(--glass-opacity,68%),transparent) 80%,#4c4d49);
        --automation-raised:color-mix(in srgb,var(--ph-raised,#3d4144) 55%,#4d4a42);
        --automation-text:color-mix(in srgb,var(--ph-obj-ink,#e7e8e8) 70%,#eae7df);
        --automation-muted:color-mix(in srgb,var(--ph-muted,#c5c7c9) 45%,#d4d0c2);
        --automation-border:color-mix(in srgb,var(--ph-obj-border,#686c70) 45%,#747068);
        --automation-accent:#edc180;
        --automation-accent-ink:#493518;
        --automation-selected:#70562e;
        --automation-selected-ink:#fff3dc;
        --automation-error:#ffb2ba;
        --automation-focus:#edc180;
        color-scheme:dark;
      }
      *,*::before,*::after { box-sizing:border-box; }
      button,select,textarea { font:inherit;color:inherit;min-height:48px;min-width:44px;max-width:100%;background:var(--automation-raised);border:1px solid var(--automation-border);border-radius:var(--automation-control);padding:8px 12px; }
      button { cursor:pointer;touch-action:manipulation;transition:background-color var(--glass-duration,180ms) var(--glass-ease,ease),border-color var(--glass-duration,180ms) var(--glass-ease,ease); }
      button:disabled { cursor:wait;opacity:.65; }
      button:focus-visible,select:focus-visible,textarea:focus-visible { outline:3px solid var(--automation-focus);outline-offset:2px; }
      .workspace { max-width:76rem;margin:auto;background:var(--automation-surface);border:1px solid var(--automation-border);border-radius:var(--automation-radius);box-shadow:var(--automation-shadow),inset 0 1px rgba(232,232,226,.13);backdrop-filter:blur(20px) saturate(1.08);-webkit-backdrop-filter:blur(20px) saturate(1.08); }
      :host { padding:clamp(10px,2vw,22px); }
      .masthead { padding:18px;display:flex;gap:12px;align-items:center;flex-wrap:wrap; }
      .brand { display:flex;gap:10px;align-items:center;flex:1;min-width:0; }
      svg { width:38px;height:38px;color:var(--automation-accent);flex:none; }
      h2,h3,p { margin:0; } h2 { font-size:clamp(18px,2.5vw,24px);letter-spacing:-.035em;font-weight:600; } h3 { font-size:15px; }
      .eyebrow { text-transform:uppercase;letter-spacing:.08em;font-size:11px;color:var(--automation-muted);margin-bottom:4px; }
      .subtle,small,.note,dt { color:var(--automation-muted); }
      small { display:block;font-size:12px;margin-top:3px;overflow-wrap:anywhere; }
      .refresh { background:var(--automation-accent);border-color:var(--automation-accent);color:var(--automation-accent-ink);font-weight:600; }
      .status-line,.attention-bar { padding:12px 18px;background:var(--automation-raised);border-block:1px solid var(--automation-border);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap; }
      .status-line strong,.attention-bar strong { font-size:13px;font-weight:600; }
      .attention-bar strong,.queue-depth.bad,.bad { color:var(--automation-error); }
      .attention-actions { display:flex;gap:6px;flex-wrap:wrap; }
      .tabs { display:flex;gap:6px;padding:12px 16px 0; }
      .tabs button { flex:1;min-width:0;padding:8px 4px;color:var(--automation-muted); }
      .tabs button[aria-selected=true],.index button[aria-pressed=true] { background:var(--automation-selected);color:var(--automation-selected-ink);border-color:var(--automation-accent);font-weight:600; }
      .body { padding:16px;min-height:200px;animation:reveal var(--glass-duration,180ms) var(--glass-ease,ease); }
      .filters { display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px; }
      .filters.scoped { grid-template-columns:repeat(3,minmax(0,1fr)); }
      label { font-size:12px;color:var(--automation-muted);display:grid;gap:4px;min-width:0; }
      select { width:100%;min-width:0; }
      .ledger { display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:14px; }
      .index,.detail,.node { min-width:0; }
      .index h3 { margin-bottom:8px; } ul { list-style:none;padding:0;margin:0; }
      .index ul { max-height:400px;overflow:auto;overscroll-behavior:contain; }
      .index li+li { margin-top:6px; }
      .index button { width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;text-align:left; }
      strong { overflow-wrap:anywhere; }
      .state { display:inline-block;font:11px/1.4 ui-monospace,monospace;border:1px solid var(--automation-border);border-radius:min(var(--automation-control),7px);padding:3px 6px;overflow-wrap:anywhere; }
      .detail,.node { background:var(--automation-raised);border:1px solid var(--automation-border);border-radius:var(--automation-radius);padding:14px; }
      .detail h3 { font-size:19px;margin-bottom:12px;overflow-wrap:anywhere; }
      dl { display:grid;grid-template-columns:minmax(84px,.75fr) minmax(0,1.2fr);gap:8px 12px;margin:0; }
      dt { font-size:12px; } dd { margin:0;overflow-wrap:anywhere;font-size:13px; }
      .mono { font-family:ui-monospace,monospace;overflow-wrap:anywhere;font-size:12px; }
      .note { font-size:12px;margin-top:12px; } .count { font:12px ui-monospace,monospace;margin-left:4px;color:var(--automation-muted); }
      .node-grid { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px; }
      .node header { display:flex;justify-content:space-between;align-items:start;gap:10px;margin-bottom:4px; }
      .coverage { margin-top:10px; } .coverage li { border-top:1px solid var(--automation-border);padding:10px 0; }
      .coverage li>div,.audit li { display:flex;justify-content:space-between;align-items:center;gap:10px; }
      .coverage strong,.coverage p { font-size:12px; } .coverage p { margin-top:6px; }
      .audit { margin-top:12px; } .audit li { padding:12px 0;border-bottom:1px solid var(--automation-border); } .audit li>div { min-width:0; } .audit li>div:last-child { text-align:right; }
      .source-actions,.context-actions { display:flex;flex-wrap:wrap;gap:8px;margin-top:10px; }
      .context-actions button { width:auto;flex:1;justify-content:center; }
      .effect { display:block;font:11px ui-monospace,monospace;color:var(--automation-muted); }
      .footer { display:flex;align-items:center;justify-content:space-between;padding:8px 16px;gap:12px;border-top:1px solid var(--automation-border); }
      .footer button { background:var(--automation-raised);color:var(--automation-muted);font-size:12px; }
      .feedback { font-size:12px;overflow-wrap:anywhere; } .empty { padding:24px 12px; } .empty p { color:var(--automation-muted);margin-top:8px; }
      .inventory-json { padding:0 16px 16px; } .inventory-json .note { margin:4px 0 8px; }
      .inventory-json textarea { width:100%;resize:vertical;font:12px/1.5 ui-monospace,monospace; }
      @keyframes reveal { from { opacity:.8; } to { opacity:1; } }
      @media(max-width:600px) { .masthead{padding:12px;gap:8px}.brand{gap:8px}svg{width:32px;height:32px}.status-line,.attention-bar{padding:10px 12px}.tabs{padding:10px 10px 0;gap:4px}.body{padding:12px}.filters,.filters.scoped{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.filters.scoped label:last-child{grid-column:1/-1}.ledger{grid-template-columns:minmax(0,1fr)}.detail{padding:12px}.index ul{max-height:268px}.note{margin-top:8px} }
      @media(prefers-reduced-motion:reduce) { .body { animation:none; } button { transition:none; } }
      </style>
      <div class="workspace"><header class="masthead"><div class="brand"><svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M4 20h9m0 0 7-11h12m-19 11 7 11h12M13 20h19" stroke="currentColor" stroke-width="2"/><circle cx="5" cy="20" r="3" fill="currentColor"/><path d="M30 6h6v6h-6zM30 17h6v6h-6zM30 28h6v6h-6z" stroke="currentColor" stroke-width="2"/></svg><div><h2>Automations</h2></div></div><button class="refresh" data-action="refresh" ${this.phase === 'loading' ? 'disabled' : ''}>Refresh</button></header>
      <div class="status-line"><div role="status" aria-live="polite"><strong class="${this.phase === 'error' ? 'bad' : ''}">${escape(status)} · ${this.localOnly ? 'This node' : 'Mesh'}</strong><small>${this.phase === 'ready' ? 'Checked' : 'Last attempt'} ${escape(date(this.phase === 'ready' ? this.inventory.checked_at : this.attemptedAt))}</small>${queueDepth}</div>${!this.isScoped&&this.canInvoke('list')?`<button data-action="scope" ${this.phase === 'loading' ? 'disabled' : ''}>${this.localOnly ? 'Scan mesh' : 'Use this node'}</button>`:''}</div>
      ${this.renderNeedsAttention()}
      <nav class="tabs" role="tablist" aria-label="Automation views">${this.screens.map((screen) => `<button id="tab-${screen.id}" role="tab" aria-controls="panel-${screen.id}" aria-selected="${this.screen === screen.id}" tabindex="${this.screen === screen.id ? '0' : '-1'}" data-screen="${screen.id}">${screen.label}</button>`).join('')}</nav>
      <div class="body" id="panel-${this.screen}" role="tabpanel" aria-labelledby="tab-${this.screen}" tabindex="0" aria-busy="${this.phase === 'loading'}">${content}</div>
      ${this.feedback||!this.isScoped?`<footer class="footer"><span class="feedback" role="status">${escape(this.feedback)}</span>${this.isScoped?'':`<button type="button" data-action="inventory-json" aria-expanded="${this.showInventoryJson}" aria-controls="inventory-json" ${this.inventory ? '' : 'disabled'}>${this.showInventoryJson ? 'Hide inventory JSON' : 'Select inventory JSON'}</button>`}</footer>`:''}
      <div class="inventory-json" id="inventory-json" ${this.showInventoryJson ? '' : 'hidden'}>${inventoryJson}</div></div>`;
    if (focusedAction) this.shadowRoot.querySelector(`[data-action="${focusedAction}"]`)?.focus();
  }
}

if (!customElements.get('tr-automations')) customElements.define('tr-automations', AutomationsElement);
