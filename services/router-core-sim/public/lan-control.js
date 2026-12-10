/** Local SETUP management. A connection code is never inserted into the DOM,
 * storage, an error, or a log; the user's copy action sends it to the clipboard. */
export function mountLanControl(localSettingsAvailable, fetchRequest = fetch, clipboard = globalThis.navigator?.clipboard, { integrated = false, confirmOperation = message => confirm(message) } = {}) {
  if (!localSettingsAvailable) return;
  const $ = id => document.getElementById(id), nonce = document.querySelector('meta[name="dbr-session-nonce"]')?.content ?? '';
  const form = $('lan-control-form'), list = $('lan-control-devices');
  let busy = false, signature = '', addressSignature = '', hostSignature = '';
  let latest;
  const listeners = new Set();
  const settingsCache = new Map();
  async function post(payload) {
    const response = await fetchRequest('/api/lan-control', { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-dbr-session-nonce': nonce }, body: JSON.stringify(payload), signal: AbortSignal.timeout(4000) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error('LAN操作を変更できません。SETUP・アドレス・ポート・保存先の権限を確認してください。');
    return result.data;
  }
  async function operate(payload) {
    if (busy && payload.action !== 'stop') return;
    busy = true;
    try {
      const result = await post(payload);
      if (payload.action === 'scope') {
        settingsCache.get(payload.deviceId)?.settings.fields.find(field => field.dataset.scopeSave === payload.deviceId)?.classList.remove('attention');
        settingsCache.delete(payload.deviceId);
      }
      if (integrated && payload.action === 'configure') form.querySelector('button[type="submit"]')?.classList.remove('attention');
      render(result); $('lan-control-message').textContent = '保存しました';
    }
    catch (error) { $('lan-control-message').textContent = error.message; }
    finally { busy = false; }
  }
  async function copyCode(deviceId) {
    if (busy) return; busy = true;
    try {
      let result = await post({ action: 'connection-code', deviceId });
      if (result.requiresReissue) {
        if (!(await confirmOperation('この機器の鍵を再発行します。古い鍵・接続コードでは接続できなくなります。再発行しますか？'))) return;
        result = await post({ action: 'connection-code', deviceId, reissue: true });
      }
      if (!result.connectionCode || !clipboard) throw new Error();
      await clipboard.writeText(result.connectionCode);
      $('lan-control-message').textContent = '接続コードをコピーしました。人に見せない・チャットに貼らないでください。';
    } catch { $('lan-control-message').textContent = '接続コードをコピーできません。SETUP・証明書・ブラウザーのクリップボード権限を確認してください。'; }
    finally { busy = false; }
  }
  function render(state) {
    latest = state;
    for (const id of settingsCache.keys()) if (!state.devices.some(device => device.deviceId === id && !device.revoked)) settingsCache.delete(id);
    const setup = state.state === 'SETUP';
    $('lan-control-status').textContent = state.listening ? `TLS 1.3で待ち受け中: ${state.address}:${state.port}` : state.enabled ? 'ON（待ち受け停止中）' : 'OFF';
    $('lan-control-error').textContent = [state.error, state.protectionWarning].filter(Boolean).join(' ');
    $('lan-control-fingerprint').textContent = state.fingerprint ?? '初めてONにしたときに証明書を生成します';
    const badge = $('lan-control-badge'); badge.hidden = !state.enabled;
    badge.textContent = state.listening ? `別PC操作: LAN待ち受け中 ${state.address}:${state.port}` : '別PC操作: ON・待ち受け停止中';
    const addressKey = JSON.stringify([state.addresses, state.address]);
    if (addressSignature !== addressKey) {
      addressSignature = addressKey;
      const select = $('lan-control-address');
      select.replaceChildren(new Option('IPv4アドレスを選んでください', ''), ...state.addresses.map(address => new Option(address, address)));
      if (state.address && !state.addresses.includes(state.address)) select.append(new Option(`${state.address}（使用できません）`, state.address));
      select.value = state.address;
    }
    const hostKey = JSON.stringify([state.enabled, state.address, state.port]);
    if (hostSignature !== hostKey) { hostSignature = hostKey; $('lan-control-port').value = state.port; $('lan-control-enabled').checked = state.enabled; }
    for (const input of form.elements) input.disabled = !setup;
    $('lan-control-stop').disabled = !state.enabled;
    $('lan-control-rotate').disabled = !setup || !state.address;
    if (integrated) {
      $('external-lan-summary').textContent = state.enabled ? `別のPC：ON（${state.address || 'IP未選択'}:${state.port}）` : '別のPC：OFF';
      const details = $('lan-control-setup');
      if (state.enabled && (!state.address || !state.listening) || state.error || state.protectionWarning) details.open = true;
      for (const listener of listeners) listener();
      return;
    }
    const next = JSON.stringify([state.state, state.devices, state.selectors, Boolean(state.fingerprint)]);
    if (signature === next) return;
    signature = next;
    const expanded = new Set([...list.children].filter(row => row.open).map(row => row.dataset.deviceId));
    list.replaceChildren(...state.devices.map(device => deviceRow(state, device, setup, expanded.has(device.deviceId))));
  }
  function deviceRow(state, device, setup, expanded = false) {
      const row = document.createElement('details'); row.dataset.deviceId = device.deviceId; row.open = expanded;
      const summary = document.createElement('summary'); summary.textContent = `${device.name}${device.revoked ? '（取り消し済み）' : ''}`; row.append(summary);
      if (device.revoked) return row;
      if (!integrated && !setup) {
        const reason = document.createElement('p'); reason.className = 'external-settings-locked';
        reason.textContent = `設定の変更はSETUP中のみできます（今：${state.state}）`; row.append(reason);
      }
      const enabledLabel = document.createElement('label'), enabled = document.createElement('input'); enabled.type = 'checkbox'; enabled.checked = device.enabled; enabled.disabled = !setup;
      enabledLabel.append(enabled, document.createTextNode('別のPCから使う')); row.append(enabledLabel);
      const ipsLabel = document.createElement('label'), ips = document.createElement('textarea'); ips.rows = 2; ips.value = device.addresses.join('\n'); ips.disabled = !setup;
      ips.placeholder = '192.0.2.10 または 192.0.2.0/24'; ipsLabel.append(document.createTextNode('許可するIPv4アドレス（完全一致またはCIDR /16〜/32、最大8件、1行に1つ）'), ips); row.append(ipsLabel);
      const selectors = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = '操作してよいセレクター'; selectors.append(legend);
      const choices = [];
      for (const selector of state.selectors) {
        const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.checked = device.selectorIds.includes(selector.selectorId); input.disabled = !setup;
        choices.push({ input, id: selector.selectorId }); label.append(input, document.createTextNode(selector.name)); selectors.append(label);
      }
      row.append(selectors);
      const groups = document.createElement('fieldset'), groupTitle = document.createElement('legend'); groupTitle.textContent = '追加で許可する操作（必要なものだけ）'; groups.append(groupTitle);
      const groupChoices = [];
      for (const [id, title] of [['mix', 'ミュートとフェーダー'], ['cue', 'Cue（PFL）'], ['emergency', '緊急ミュート'], ['tx', 'TXの開始・停止'], ['recording', '録音の開始・停止'], ['scenes', 'シーンの呼び出し']]) {
        const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.checked = device.groups.includes(id); input.disabled = !setup;
        groupChoices.push({ input, id }); label.append(input, document.createTextNode(title)); groups.append(label);
      }
      row.append(groups);
      const save = document.createElement('button'); save.type = 'button'; save.textContent = '機器の設定を保存'; save.disabled = !setup;
      save.dataset.scopeSave = device.deviceId;
      if (integrated) for (const input of [enabled, ips, ...choices.map(choice => choice.input), ...groupChoices.map(choice => choice.input)]) {
        for (const event of ['input', 'change']) input.addEventListener(event, () => save.classList.add('attention'));
      }
      save.addEventListener('click', async () => {
        const selectorIds = choices.filter(choice => choice.input.checked).map(choice => choice.id);
        if (enabled.checked && selectorIds.length === 0 && !(await confirmOperation('担当セレクターが選ばれていません。このままだと、別のPCのプラグインに出力セレクターが表示されません。保存しますか？'))) return;
        const addresses = ips.value.split(/[\s,]+/).filter(Boolean);
        if (addresses.some(address => /\/(1[6-9]|2[0-3])$/.test(address)) && !(await confirmOperation('共用ネットワークでは、ほかのスタジオのPCも含まれる可能性があります。この範囲を保存しますか？'))) return;
        return operate({ action: 'scope', deviceId: device.deviceId, scope: { enabled: enabled.checked, addresses, selectorIds, groups: groupChoices.filter(choice => choice.input.checked).map(choice => choice.id) } });
      });
      const masked = document.createElement('p'); masked.textContent = '接続コード: parabus1:••••••••（鍵を含むため伏せています）';
      const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = '接続コードをコピー'; copy.disabled = !setup || !state.fingerprint || !device.enabled; copy.addEventListener('click', () => copyCode(device.deviceId));
      row.append(save, masked, copy); return row;
    }
  const controller = {
    get state() { return latest; },
    subscribe(callback) { listeners.add(callback); return () => listeners.delete(callback); },
    async refresh() { render(await post({ action: 'status' })); },
    deviceSettings(id, setup) {
      const device = latest?.devices.find(device => device.deviceId === id);
      if (!device || device.revoked) return null;
      const key = JSON.stringify([setup, device, latest.selectors, Boolean(latest.fingerprint)]);
      if (settingsCache.get(id)?.key === key) return settingsCache.get(id).settings;
      const row = deviceRow(latest, device, setup);
      const settings = { fields: [...row.children].slice(1, -1), copy: row.lastElementChild,
        summary: `${device.enabled ? '別のPCからも' : 'このPCのみ'} / 担当：${latest.selectors.filter(selector => device.selectorIds.includes(selector.selectorId)).map(selector => selector.name).join('、') || 'なし'}`,
        enabled: device.enabled, missingSelectors: device.enabled && !latest.selectors.some(selector => device.selectorIds.includes(selector.selectorId)) };
      settingsCache.set(id, { key, settings }); return settings;
    },
  };
  form.addEventListener('submit', event => { event.preventDefault(); void operate({ action: 'configure', enabled: $('lan-control-enabled').checked, address: $('lan-control-address').value, port: Number($('lan-control-port').value) }); });
  if (integrated) for (const event of ['input', 'change']) form.addEventListener(event, () => form.querySelector('button[type="submit"]')?.classList.add('attention'));
  $('lan-control-stop').addEventListener('click', () => operate({ action: 'stop' }));
  $('lan-control-rotate').addEventListener('click', async () => { if ((await confirmOperation('証明書の指紋が変わります。すべての機器で接続コードを貼り直す必要があります。証明書を作り直しますか？'))) void operate({ action: 'rotate', confirmed: true }); });
  const poll = async () => {
    try { if (!busy && !document.hidden) render(await post({ action: 'status' })); }
    catch {
      latest = undefined;
      $('lan-control-error').textContent = 'LAN操作の状態を取得できません。接続を確認してください。';
      if (integrated) $('external-lan-summary').textContent = '別のPC：取得失敗';
      for (const listener of listeners) listener();
    }
    setTimeout(poll, 2000);
  };
  void poll();
  return controller;
}
