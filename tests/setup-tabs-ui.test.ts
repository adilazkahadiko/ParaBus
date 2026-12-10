import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
const source = (name: string) => readFileSync(new URL(`../services/router-core-sim/public/${name}.js`, import.meta.url), 'utf8').replace(/^export /gm, '');
class El {
  children: El[] = []; parent: El | null = null; dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; listeners: Record<string, (e: any) => any> = {};
  textContent = ''; value: any = ''; checked = false; disabled = false; hidden = false; open = false; className = ''; id = ''; type = ''; tabIndex = 0; elements: El[] = []; focused = false;
  classList = { add: (c: string) => { this.className += ' ' + c; }, remove: (c: string) => { this.className = this.className.split(' ').filter(value => value !== c).join(' '); }, contains: (c: string) => this.className.split(' ').includes(c) };
  get lastElementChild() { return this.children.at(-1); }
  append(...children: El[]) { for (const child of children) { child.remove(); child.parent = this; this.children.push(child); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  replaceChildren(...children: El[]) { for (const child of [...this.children]) child.remove(); this.append(...children); }
  setAttribute(key: string, value: string) { this.attrs[key] = value; } getAttribute(key: string) { return this.attrs[key]; }
  addEventListener(key: string, fn: (e: any) => any) { this.listeners[key] = fn; }
  emit(key: string, payload = {}) { return this.listeners[key]?.({ preventDefault() {}, ...payload }); }
  focus() { this.focused = true; }
  closest(selector: string): El | null { return selector === '[role="tabpanel"]' && this.attrs.role === 'tabpanel' ? this : this.parent?.closest(selector) ?? null; }
  querySelectorAll(selector: string): El[] { return this.children.flatMap(child => {
    const match = selector === '[data-setup-tab]' ? !!child.dataset.setupTab : selector === '[role="tabpanel"]' ? child.attrs.role === 'tabpanel' : selector === 'button.attention' ? child.classList.contains('attention') : selector.startsWith('#') && child.id === selector.slice(1);
    return [...(match ? [child] : []), ...child.querySelectorAll(selector)];
  }); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  showModal() { this.open = true; } close() { this.open = false; this.emit('close'); }
}
test('SETUP tabs restore safely, support mouse/arrow/Home/End and reveal targets without replacing drafts', () => {
  const root = new El(), tabs: El[] = [], panels: El[] = [], storage = new Map([['parabus.setupTab', 'bots']]);
  for (const [id, label] of [['audio', '音声機器'], ['bots', 'Bot'], ['external', '外部操作'], ['app', 'アプリ・データ']]) {
    const tab = new El(), panel = new El(); tab.dataset = { setupTab: id, tabLabel: label }; tab.setAttribute('aria-controls', `setup-panel-${id}`);
    panel.id = `setup-panel-${id}`; panel.setAttribute('role', 'tabpanel'); tabs.push(tab); panels.push(panel); root.append(tab, panel);
  }
  const context: any = { MutationObserver: class { observe() {} }, globalThis: {} }; runInNewContext(source('setup-tabs'), context);
  const api = context.createSetupTabs(root, { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  assert.equal(tabs[1].attrs['aria-selected'], 'true'); const draft = new El(); draft.value = 'unsaved'; panels[1].append(draft);
  tabs[1].emit('keydown', { key: 'ArrowRight' }); assert.equal(tabs[2].attrs['aria-selected'], 'true'); assert.ok(tabs[2].focused);
  tabs[2].emit('keydown', { key: 'End' }); assert.equal(tabs[3].attrs['aria-selected'], 'true');
  tabs[3].emit('keydown', { key: 'Home' }); assert.equal(tabs[0].attrs['aria-selected'], 'true');
  tabs[0].emit('keydown', { key: 'ArrowLeft' }); assert.equal(tabs[3].attrs['aria-selected'], 'true');
  tabs[0].emit('click'); assert.equal(storage.get('parabus.setupTab'), 'audio');
  api.reveal(draft); assert.equal(tabs[1].attrs['aria-selected'], 'true'); assert.equal(draft.value, 'unsaved');
  draft.classList.add('attention'); api.refreshDirty(); assert.equal(tabs[1].textContent, 'Bot ●');
  const fallback = context.createSetupTabs(root, { getItem() { throw 0; }, setItem() { throw 0; } });
  assert.equal(tabs[0].attrs['aria-selected'], 'true'); fallback.select('invalid'); assert.equal(tabs[0].tabIndex, 0);
  const warning = new El(), advanced = new El(); warning.id = 'external-ui-lan-warning'; advanced.id = 'external-control-advanced'; root.append(warning, advanced);
  api.updateAccess(true); assert.equal(advanced.open, true); assert.equal(warning.hidden, false); assert.match(warning.textContent, /公開中（認証なし）/);
  api.updateAccess(true, false); assert.match(warning.textContent, /次回起動から反映/);
  api.updateAccess(false); assert.equal(warning.hidden, true);
});
test('save payload includes only the active editor and no unsaved Bot, port or LAN-publication changes', () => {
  const context: any = {}; runInNewContext(source('setup-settings'), context);
  const saved = { bots: [{ id: 'demo', label: 'Saved', role: 'RX', enabled: false, tokenEnv: 'DEMO_TOKEN', guildId: '', voiceChannelId: '', tokenConfigured: true }], operator: { port: 4173, lanAccess: false } };
  const drafts = { bots: [{ id: 'unsaved', token: 'SYNTHETIC_INPUT' }], port: 4180, lanAccess: true };
  const bot = context.settingsSavePayload(saved, 'bots', drafts); assert.equal(Object.hasOwn(bot, 'operator'), false); assert.equal(bot.bots[0].id, 'unsaved');
  const app = context.settingsSavePayload(saved, 'app', drafts); assert.equal(app.bots[0].id, 'demo'); assert.equal(app.bots[0].token, ''); assert.equal(Object.hasOwn(app.bots[0], 'tokenConfigured'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(app.operator)), { port: 4180 });
  const access = context.settingsSavePayload(saved, 'access', drafts); assert.deepEqual(JSON.parse(JSON.stringify(access.operator)), { lanAccess: true });
  assert.equal(drafts.bots[0].id, 'unsaved'); assert.equal(saved.operator.port, 4173);
});
test('unified external UI has one device list, complete settings and preserves scope drafts across permission saves', async () => {
  const elements = new Map<string, El>(), $ = (id: string) => { if (!elements.has(id)) { const el = new El(); el.id = id; elements.set(id, el); } return elements.get(id)!; };
  const local: any = { state: 'SETUP', enabled: false, activePort: 4175, port: 4175, available: true, url: 'loopback', activeDeviceCount: 0, activeDeviceNames: [], devices: [{ deviceId: 'demo', name: 'Demo Director', revoked: false, readDisplayNames: false, allowedTierBOperations: [] }] };
  const lan: any = { state: 'SETUP', enabled: true, address: '', port: 4176, addresses: ['192.0.2.1'], listening: false, fingerprint: 'a'.repeat(64), selectors: [{ selectorId: 'selector', name: 'Director' }], devices: [{ deviceId: 'demo', enabled: true, addresses: ['192.0.2.10'], groups: [], selectorIds: ['selector'] }] };
  const requests: any[] = [], confirmations: string[] = []; let confirmValue = false;
  const fetch = async (path: string, options: any) => {
    const body = JSON.parse(options.body); requests.push({ path, body }); const state = path.includes('/lan-control') ? lan : local;
    if (body.action === 'permissions') Object.assign(local.devices[0], body);
    if (body.action === 'scope') Object.assign(lan.devices[0], body.scope);
    if (body.action === 'stop') { local.enabled = false; lan.enabled = false; }
    return { ok: true, json: async () => ({ ok: true, data: state }) };
  };
  const context: any = { AbortSignal, CustomEvent, document: { dispatchEvent() {}, hidden: false, getElementById: $, querySelector: () => ({ content: 'synthetic-nonce' }), addEventListener() {}, createElement: () => new El(), createTextNode: (text: string) => Object.assign(new El(), { textContent: text }) },
    window: { addEventListener() {} }, fetch, setTimeout: () => 1, clearTimeout() {}, confirm: (text: string) => { confirmations.push(text); return confirmValue; }, Option: class extends El { constructor(text: string, value: string) { super(); this.textContent = text; this.value = value; } } };
  runInNewContext(source('lan-control') + '\n' + source('external-control'), context);
  const controller = context.mountLanControl(true, fetch, {}, { integrated: true }); context.mountExternalControl(true, fetch, controller);
  const flush = () => new Promise(resolve => setImmediate(resolve)); await flush();
  assert.equal($('lan-control-setup').open, true, 'ON without an IP requires intervention');
  assert.equal($('external-control-devices').children.length, 1);
  let row = $('external-control-devices').children[0], header = row.children[0], settings = row.children[1];
  assert.match(header.children[1].textContent, /別のPCからも.*Director/);
  header.children[2].emit('click'); assert.equal(settings.open, true);
  const fields = settings.children[1].children; assert.equal(fields.filter(child => child.children[0]?.textContent === '操作してよいセレクター').length, 1);
  const ips = fields.find(child => child.children[0]?.textContent.startsWith('許可するIPv4'))!.children[1]; ips.value = '192.0.2.11';
  const permission = fields[0].children[0].children[0]; permission.checked = true; permission.emit('change'); await flush();
  row = $('external-control-devices').children[0]; settings = row.children[1];
  assert.ok(settings.open); assert.equal(ips.value, '192.0.2.11'); assert.ok(settings.children[1].children.some(child => child.children.includes(ips)));
  ips.value = '192.0.0.0/16'; const save = settings.children[1].children.find(child => child.textContent === '機器の設定を保存')!; save.emit('click'); await flush();
  assert.ok(confirmations.some(text => text.includes('ほかのスタジオ'))); assert.equal(requests.some(request => request.body.action === 'scope'), false);
  ips.emit('input'); assert.equal(save.classList.contains('attention'), true);
  confirmValue = true; save.emit('click'); await flush(); assert.equal(requests.at(-1).body.scope.addresses[0], '192.0.0.0/16'); assert.equal(save.classList.contains('attention'), false);
  // Empty selector scopes remain valid for devices using only additional groups,
  // but require an explicit confirmation when LAN use is enabled.
  const deviceFields = () => $('external-control-devices').children[0].children[1].children[1].children;
  const scopeSave = () => deviceFields().find(field => field.dataset.scopeSave === 'demo')!;
  const members = () => deviceFields().find(field => field.children[0]?.textContent === '操作してよいセレクター')!;
  const enabled = () => deviceFields().find(field => field.children.some(child => child.textContent === '別のPCから使う'))!.children[0];
  const currentIps = deviceFields().find(field => field.children[0]?.textContent.startsWith('許可するIPv4'))!.children[1];
  currentIps.value = '192.0.2.10'; members().children[1].children[0].checked = false;
  const scopeCount = () => requests.filter(request => request.body.action === 'scope').length;
  const beforeCancel = scopeCount(); confirmations.length = 0; confirmValue = false;
  scopeSave().emit('click'); await flush();
  assert.equal(scopeCount(), beforeCancel); assert.equal(confirmations.length, 1);
  assert.match(confirmations[0], /担当セレクターが選ばれていません.*プラグインに出力セレクターが表示されません/);
  const groups = deviceFields().find(field => field.children[0]?.textContent.startsWith('追加で許可'))!;
  groups.children[1].children[0].checked = true;
  confirmValue = true; scopeSave().emit('click'); await flush();
  assert.equal(scopeCount(), beforeCancel + 1);
  assert.deepEqual(requests.at(-1).body.scope.selectorIds, []);
  assert.deepEqual(requests.at(-1).body.scope.groups, ['mix']);
  let scopeLabel = $('external-control-devices').children[0].children[0].children[1];
  assert.match(scopeLabel.textContent, /担当：なし/); assert.equal(scopeLabel.className, 'external-device-scope-warning');
  confirmations.length = 0; enabled().checked = false; scopeSave().emit('click'); await flush();
  assert.equal(confirmations.length, 0, 'LAN OFF does not need the empty-selector confirmation');
  scopeLabel = $('external-control-devices').children[0].children[0].children[1];
  assert.equal(scopeLabel.className.includes('warning'), false, 'local-only devices are not warned');
  enabled().checked = true; members().children[1].children[0].checked = true;
  scopeSave().emit('click'); await flush(); assert.equal(confirmations.length, 0, 'assigned selectors need no extra confirmation');
  lan.state = 'READY'; await controller.refresh();
  let reason = deviceFields()[0]; assert.equal(reason.className, 'external-settings-locked');
  assert.equal(reason.textContent, '設定の変更はSETUP中のみできます（今：READY）');
  assert.equal(scopeSave().disabled, true);
  lan.state = 'ON_AIR'; await controller.refresh();
  reason = deviceFields()[0]; assert.match(reason.textContent, /今：ON_AIR/);
  lan.state = 'SETUP'; await controller.refresh();
  assert.equal(deviceFields().some(field => field.className === 'external-settings-locked'), false);
  assert.equal(scopeSave().disabled, false);
  $('external-control-setup-stop').emit('click'); await flush(); assert.ok(requests.some(request => request.body.action === 'stop' && request.path === '/api/external-control'));
});
test('SETUP markup has four ARIA panels, one device list and independent save forms with warnings above the tabs', () => {
  const html = readFileSync(new URL('../services/router-core-sim/public/index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/role="tab"/g) ?? []).length, 4); assert.equal((html.match(/role="tabpanel"/g) ?? []).length, 4);
  assert.equal((html.match(/id="external-control-devices"/g) ?? []).length, 1); assert.equal(html.includes('id="lan-control-devices"'), false);
  for (const id of ['bot-setup-form', 'application-settings-form', 'lan-access-form']) assert.ok(html.includes(`id="${id}"`));
  assert.ok(html.indexOf('id="legacy-post-recovery"') < html.indexOf('role="tablist"')); assert.ok(html.indexOf('id="token-protection-warning"') < html.indexOf('role="tablist"'));
});
