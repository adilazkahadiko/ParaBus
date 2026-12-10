/** Local desktop management only; Bearer credentials never enter desktop state or storage. */
export function mountExternalControl(localSettingsAvailable, fetchRequest = fetch, lanControl, confirmOperation = message => confirm(message)) {
  const $ = id => document.getElementById(id);
  if (!localSettingsAvailable) return;
  const nonce = document.querySelector('meta[name="dbr-session-nonce"]')?.content ?? "";
  const dialog = $("external-control-token-dialog"), tokenNode = $("external-control-token");
  let tokenTimer, busy = false, stopPending = false, devicesSignature = "", statusGeneration = 0;
  let latest;
  const stopButtons = [$("external-control-stop"), $("external-control-setup-stop")].filter(Boolean);
  const renderStop = () => {
    if (!lanControl) return;
    const lan = lanControl.state;
    for (const button of stopButtons) button.disabled = stopPending || !latest?.enabled && !lan?.enabled;
    const badge = $("external-control-status");
    badge.textContent = `PC ${latest ? latest.enabled ? "ON" : "OFF" : "未確認"} · LAN ${lan ? lan.enabled ? "ON" : "OFF" : "未確認"}`;
    badge.className = latest?.stopSaveFailed || lan?.stopSaveFailed || !latest || !lan ? "warning" : "";
  };
  const rowCache = new Map();
  const setStatus = (text, warning, devices = []) => {
    const detail = devices.length ? ` (${devices.join("、")})` : "";
    const badge = $("external-control-status");
    badge.textContent = text;
    badge.title = text + detail;
    badge.className = warning ? "warning" : "";
    $("external-control-setup-status").textContent = `外部操作: ${text}${detail}`;
  };
  const clearToken = () => { clearTimeout(tokenTimer); tokenNode.textContent = ""; if (dialog.open) dialog.close(); };
  dialog.addEventListener("close", clearToken);
  $("external-control-token-close").addEventListener("click", clearToken);
  window.addEventListener("pagehide", clearToken);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearToken(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && dialog.open) clearToken();
  });
  async function post(payload) {
    const response = await fetchRequest("/api/external-control", { method: "POST", cache: "no-store",
      headers: { "content-type": "application/json", "x-dbr-session-nonce": nonce }, body: JSON.stringify(payload), signal: AbortSignal.timeout(4000) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error("操作できません。SETUPと接続状態を確認してください。");
    return result.data;
  }
  async function refresh() {
    const generation = ++statusGeneration;
    const state = await post({ action: "status" });
    if (generation !== statusGeneration) return;
    latest = state;
    setStatus(`${state.stopSaveFailed ? "停止済み（保存に失敗）" : state.enabled ? "有効" : "無効"} / 接続中 ${state.activeDeviceCount} 台`,
      state.stopSaveFailed || state.enabled, state.activeDeviceNames);
    $("external-control-url").textContent = `${state.url}${state.available ? "" : " — 利用不可（ポートの競合・登録ファイルを確認）"}${state.port !== state.activePort ? ` / 再起動後のポート: ${state.port}` : ""}`;
    const setup = state.state === "SETUP";
    $("external-control-enable").disabled = !setup || state.enabled || !state.available;
    if (lanControl) {
      $("external-control-setup-status").textContent = `このPC：${state.enabled ? 'ON' : 'OFF'}（${state.activePort}）${state.stopSaveFailed ? '・停止済み／保存に失敗' : ''}`;
      $("external-control-enable").hidden = state.enabled;
    }
    for (const form of [$("external-control-register"), $("external-control-port-form")]) for (const input of form.elements) input.disabled = !setup;
    if (document.activeElement !== $("external-control-port")) $("external-control-port").value = state.port;
    renderDevices(state, setup);
    renderStop();
  }
  function renderDevices(state, setup) {
    if (lanControl?.state && lanControl.state.state !== 'SETUP') setup = false;
    const signature = JSON.stringify([state.state, lanControl?.state?.state, setup, state.devices, lanControl?.state?.devices, lanControl?.state?.selectors, Boolean(lanControl?.state?.fingerprint)]);
    if (signature === devicesSignature) return;
    devicesSignature = signature;
    const list = $("external-control-devices");
    for (const id of rowCache.keys()) if (!state.devices.some(device => device.deviceId === id)) rowCache.delete(id);
    const expanded = new Set([...list.children].filter(row => lanControl ? row.querySelector('.external-tier-b')?.open : row.lastElementChild?.open).map(row => row.dataset.deviceId));
    list.replaceChildren();
    for (const device of state.devices) {
      const cacheKey = JSON.stringify([state.state, lanControl?.state?.state, setup, device, lanControl?.state?.devices.find(scope => scope.deviceId === device.deviceId), lanControl?.state?.selectors, Boolean(lanControl?.state?.fingerprint)]);
      if (lanControl && rowCache.get(device.deviceId)?.key === cacheKey) { list.append(rowCache.get(device.deviceId).row); continue; }
      const row = document.createElement("li"), controls = document.createElement("div"), name = document.createElement("span");
      row.className = "external-device"; row.dataset.deviceId = device.deviceId;
      controls.className = "external-device-controls"; row.append(controls);
      name.textContent = `${device.name}（${device.revoked ? "取り消し済み" : "登録済み"}） `; controls.append(name);
      if (!device.revoked) {
        const label = document.createElement("label"), readNames = document.createElement("input");
        readNames.type = "checkbox"; readNames.checked = device.readDisplayNames; readNames.disabled = !setup;
        label.append(readNames, document.createTextNode("Discord表示名の読み取り")); controls.append(label);
        const tierB = document.createElement("fieldset"), legend = document.createElement("legend");
        legend.textContent = "段階Bの許可（操作ごとに確認が必要）"; tierB.append(legend);
        tierB.className = "external-tier-b-grid"; legend.className = "visually-hidden";
        const details = document.createElement("details"), summary = document.createElement("summary"), help = document.createElement("p");
        details.className = "external-tier-b"; details.open = expanded.has(device.deviceId);
        summary.textContent = legend.textContent;
        help.textContent = "Stream Deck プラグインでは使いません。Companion など、段階Bに対応した機器向けです。";
        details.append(summary, help, tierB);
        const choices = [];
        const savePermissions = () => operate({ action: "permissions", deviceId: device.deviceId, readDisplayNames: readNames.checked,
          allowedTierBOperations: choices.filter(c => c.input.checked).map(c => c.operation) });
        readNames.addEventListener("change", savePermissions);
        for (const [operation, title] of [["bus.fader.set", "Busフェーダーの大幅上昇"],
          ["send.fader.set", "Sendフェーダーの大幅上昇"], ["tx.fader.set", "TXフェーダーの大幅上昇"], ["emergency.set", "緊急ミュート解除"],
          ["settings.lock.set", "設定ロック解除"], ["bus.limiter.set", "Busリミッター"], ["bus.compressor.set", "Busコンプレッサー"],
          ["scene.recall", "シーン呼び出し"], ["recording.start", "録音開始"], ["recording.stop", "録音停止"]]) {
          const label = document.createElement("label"), input = document.createElement("input");
          input.type = "checkbox"; input.checked = device.allowedTierBOperations.includes(operation); input.disabled = !setup;
          choices.push({ operation, input }); input.addEventListener("change", savePermissions);
          const caption = document.createElement("span"); caption.textContent = title;
          if (operation === "bus.limiter.set" || operation === "bus.compressor.set") {
            const note = document.createElement("small");
            note.textContent = "ParaBus の画面には操作がなく、シーンと外部操作からだけ変更できます"; caption.append(note);
          }
          label.append(input, caption); tierB.append(label);
        }
        row.append(details);
        for (const [action, title] of [["reissue", "再発行"], ["revoke", "取り消し"]]) {
          const button = document.createElement("button"); button.type = "button"; button.textContent = title; button.disabled = !setup;
          if (action === "revoke") button.className = "danger-action";
          button.addEventListener("click", async () => {
            if (lanControl && !(await confirmOperation(action === 'reissue' ? '鍵を再発行しますか？古い鍵と接続コードは使えなくなります。' : 'この機器の鍵を取り消しますか？'))) return;
            return operate({ action, deviceId: device.deviceId });
          }); controls.append(button);
        }
      } else {
        const button = document.createElement("button"); button.type = "button"; button.textContent = "削除"; button.disabled = !setup;
        button.addEventListener("click", async () => { if (lanControl && !(await confirmOperation('取り消し済みの機器を削除しますか？'))) return; return operate({ action: "delete", deviceId: device.deviceId }); }); controls.append(button);
      }
      if (lanControl) {
        const details = document.createElement('details'), summary = document.createElement('summary'), header = document.createElement('div'), settings = document.createElement('button'), body = document.createElement('div');
        const previous = rowCache.get(device.deviceId)?.row;
        details.className = 'external-device-settings'; details.open = previous?.lastElementChild?.open ?? false;
        summary.textContent = '機器の設定'; summary.hidden = true; body.className = 'external-device-settings-body'; details.append(summary, body);
        details.id = `external-device-settings-${device.deviceId}`;
        header.className = 'external-device-header'; header.append(name);
        const scope = lanControl.deviceSettings(device.deviceId, setup), scopeLabel = document.createElement('span');
        scopeLabel.textContent = device.revoked ? '取り消し済み' : scope?.summary ?? '別のPCの設定を読込中'; header.append(scopeLabel);
        if (!device.revoked && scope?.missingSelectors) scopeLabel.className = 'external-device-scope-warning';
        settings.type = 'button'; settings.textContent = '設定'; settings.setAttribute('aria-expanded', String(details.open));
        settings.setAttribute('aria-controls', details.id);
        settings.addEventListener('click', () => { details.open = !details.open; settings.setAttribute('aria-expanded', String(details.open)); });
        header.append(settings); if (scope?.enabled) header.append(scope.copy);
        if (!setup) {
          const reason = document.createElement('p'); reason.className = 'external-settings-locked';
          reason.textContent = `設定の変更はSETUP中のみできます（今：${state.state !== 'SETUP' ? state.state : lanControl.state?.state}）`;
          body.append(reason);
        }
        // Move the existing permission/actions into the one expandable settings area.
        body.append(controls, ...[...row.children].filter(child => child !== controls));
        if (scope) body.append(...scope.fields);
        if (!device.revoked) {
          const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '削除（先に鍵を取り消してください）'; remove.disabled = true; body.append(remove);
        }
        row.replaceChildren(header, details); rowCache.set(device.deviceId, { key: cacheKey, row });
      }
      list.append(row);
    }
  }
  async function operate(payload) {
    const stopping = payload.action === "stop";
    if (stopping ? stopPending : busy || stopPending) return;
    if (stopping) {
      stopPending = true;
      statusGeneration++;
    } else {
      busy = true;
    }
    renderStop();
    clearToken();
    try {
      const result = await post(payload);
      if (result.token) { tokenNode.textContent = result.token; dialog.show(); dialog.querySelector("button").focus(); tokenTimer = setTimeout(clearToken, 60000); }
      if (payload.action === "register") $("external-control-name").value = "";
      $("external-control-message").textContent = "保存しました"; await refresh();
      if (lanControl) await lanControl.refresh();
      if (payload.action === "stop") {
        const message = latest?.enabled || lanControl?.state?.enabled ? "外部操作の停止を確認できません"
          : latest?.stopSaveFailed || lanControl?.state?.stopSaveFailed ? "外部操作は停止済み · 設定の保存に失敗"
          : "外部操作を停止しました";
        $("external-control-message").textContent = message;
        document.dispatchEvent(new CustomEvent("external-stop-result", { detail: message }));
      }
    } catch (error) {
      const message = payload.action === "stop" ? "外部操作の停止結果を確認できません" : error.message;
      $("external-control-message").textContent = message;
      if (payload.action === "stop") {
        latest = undefined;
        document.dispatchEvent(new CustomEvent("external-stop-result", { detail: message }));
      }
    } finally {
      if (stopping) stopPending = false;
      else busy = false;
      renderStop();
    }
  }
  $("external-control-stop").addEventListener("click", () => operate({ action: "stop" }));
  $("external-control-setup-stop")?.addEventListener("click", () => operate({ action: "stop" }));
  $("external-control-enable").addEventListener("click", () => operate({ action: "enable" }));
  $("external-control-register").addEventListener("submit", event => { event.preventDefault(); void operate({ action: "register", name: $("external-control-name").value, readDisplayNames: $("external-control-names").checked }); });
  $("external-control-port-form").addEventListener("submit", event => { event.preventDefault(); void operate({ action: "port", port: Number($("external-control-port").value) }); });
  const poll = async () => {
    try { if (!busy && !stopPending && !document.hidden) await refresh(); }
    catch { latest = undefined; setStatus("接続を確認してください", true); renderStop(); }
    setTimeout(poll, 2000);
  };
  void poll();
  lanControl?.subscribe(() => { if (latest) renderDevices(latest, latest.state === 'SETUP'); renderStop(); });
}
