/** Hide panels in place: drafts and form ownership survive navigation. */
export function createSetupTabs(root, storage) {
  try { if (storage === undefined) storage = globalThis.localStorage; } catch { storage = null; }
  const tabs = [...root.querySelectorAll('[data-setup-tab]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  const key = 'parabus.setupTab';
  function select(id, focus = false) {
    if (!tabs.some(tab => tab.dataset.setupTab === id)) id = 'audio';
    for (const tab of tabs) {
      const active = tab.dataset.setupTab === id;
      tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    }
    for (const panel of panels) panel.hidden = panel.id !== `setup-panel-${id}`;
    try { storage?.setItem(key, id); } catch { /* private mode/storage disabled */ }
  }
  function refreshDirty() {
    for (const tab of tabs) {
      const panel = panels.find(panel => panel.id === tab.getAttribute('aria-controls'));
      const dirty = Boolean(panel?.querySelector('button.attention'));
      tab.textContent = `${tab.dataset.tabLabel}${dirty ? ' ●' : ''}`;
      tab.setAttribute('aria-label', `${tab.dataset.tabLabel}${dirty ? '（未保存）' : ''}`);
    }
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab.dataset.setupTab));
    tab.addEventListener('keydown', event => {
      let index = tabs.indexOf(tab);
      if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = tabs.length - 1;
      else return;
      event.preventDefault(); select(tabs[index].dataset.setupTab, true);
    });
  }
  const observer = new MutationObserver(refreshDirty);
  observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['class'] });
  let saved; try { saved = storage?.getItem(key); } catch { /* audio fallback */ }
  select(saved); refreshDirty();
  return { select, refreshDirty,
    reveal(target) { const panel = target?.closest('[role="tabpanel"]'); if (panel) select(panel.id.replace('setup-panel-', '')); },
    updateAccess(enabled, live = enabled) {
      const warning = root.querySelector('#external-ui-lan-warning');
      warning.hidden = !enabled;
      warning.textContent = live ? 'メインUIのLAN公開中（認証なし）' : 'メインUIのLAN公開設定がON（認証なし・次回起動から反映）';
      if (enabled) root.querySelector('#external-control-advanced').open = true;
    },
  };
}
