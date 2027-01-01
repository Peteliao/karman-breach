import { registerSW } from 'virtual:pwa-register';

/* ------------------------------------------------------------------ */
/*  PWA: offline-first cache, safe prompt-to-update, quiet offline UI  */
/* ------------------------------------------------------------------ */

export function setupPwa(): void {
  // ---- quiet offline badge (top-right, only visible when offline) ----
  const netBadge = document.createElement('div');
  netBadge.className = 'kb-pwa-net';
  netBadge.textContent = '离线模式';
  netBadge.setAttribute('aria-live', 'polite');
  document.body.appendChild(netBadge);
  const syncOnlineState = () => {
    netBadge.classList.toggle('is-offline', navigator.onLine === false);
  };
  syncOnlineState();
  window.addEventListener('online', syncOnlineState);
  window.addEventListener('offline', syncOnlineState);

  // ---- transient "offline ready" toast ----
  const toast = document.createElement('div');
  toast.className = 'kb-pwa-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  document.body.appendChild(toast);
  let toastTimer: number | null = null;
  const showToast = (text: string, durationMs = 3000) => {
    toast.textContent = text;
    toast.classList.add('is-visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
      toastTimer = null;
    }, durationMs);
  };

  // ---- update prompt: auto-applies outside a run, manual toast mid-run ----
  const updateBar = document.createElement('div');
  updateBar.className = 'kb-pwa-update';
  updateBar.setAttribute('role', 'status');
  const updateText = document.createElement('span');
  updateText.className = 'kb-pwa-update-text';
  updateText.textContent = '发现新版本';
  const updateBtn = document.createElement('button');
  updateBtn.type = 'button';
  updateBtn.className = 'kb-pwa-btn kb-pwa-btn-primary';
  updateBtn.textContent = '点击更新';
  const laterBtn = document.createElement('button');
  laterBtn.type = 'button';
  laterBtn.className = 'kb-pwa-btn';
  laterBtn.textContent = '稍后';
  updateBar.append(updateText, updateBtn, laterBtn);
  document.body.appendChild(updateBar);

  if (!('serviceWorker' in navigator)) return;

  // Forced map/asset update (v1.9.2): old PWA installs pinned the retired HD
  // fighter/enemy/boss skins and the old manifest inside `kb-hd-assets-v1`
  // (CacheFirst, 90 days). Purge that legacy cache immediately on boot and ask
  // the active SW to check for a new build — even if the player never saw the
  // update bar. The new SW also renames its runtime cache to `kb-hd-assets-v2`.
  try {
    void caches.delete('kb-hd-assets-v1').catch(() => { /* ignore */ });
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).catch(() => { /* ignore */ });
  } catch {
    /* caches API unavailable */
  }

  let dismissed = false;
  let updating = false;
  let pendingRefresh = false;
  let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
  let safeCheckTimer: number | null = null;

  /**
   * A waiting update may only reload the page outside a live run: the landing
   * page (game hidden) or the title screen. While a run is active or paused in
   * a dialog the update stays pending, so a mid-run reload can never wipe the
   * player's progress.
   */
  const isSafeToReload = (): boolean => {
    const gameRoot = document.getElementById('game-root');
    if (!gameRoot || gameRoot.hidden) return true;
    return document.body.dataset.kbRun !== '1';
  };

  const resetUpdateUi = () => {
    updating = false;
    updateBtn.disabled = false;
    laterBtn.disabled = false;
    updateBtn.textContent = '点击更新';
  };

  const applyUpdate = (): void => {
    if (!updateSW || updating || !pendingRefresh) return;
    updating = true;
    updateBtn.disabled = true;
    laterBtn.disabled = true;
    updateBtn.textContent = '更新中…';
    updateBar.classList.add('is-visible');
    try {
      // Sends SKIP_WAITING; the new service worker then takes control and
      // reloads the page once (never mid-run when auto-applied).
      void updateSW(true).catch(resetUpdateUi);
    } catch {
      resetUpdateUi();
    }
  };

  const stopSafeCheck = () => {
    if (safeCheckTimer !== null) {
      window.clearInterval(safeCheckTimer);
      safeCheckTimer = null;
    }
  };

  /**
   * Stale PWA clients used to keep running an old cached bundle forever unless
   * the player noticed the toast and tapped「点击更新」. Apply waiting updates
   * automatically whenever it is safe (landing page / title screen), and keep
   * polling while mid-run so the moment the player exits the run the new
   * version loads.
   */
  const tryApplyUpdate = () => {
    if (!pendingRefresh || dismissed || updating) return;
    if (isSafeToReload()) {
      stopSafeCheck();
      applyUpdate();
    } else {
      updateBar.classList.add('is-visible');
    }
  };

  laterBtn.addEventListener('click', () => {
    dismissed = true;
    updateBar.classList.remove('is-visible');
    stopSafeCheck();
  });

  updateBtn.addEventListener('click', () => {
    pendingRefresh = true;
    applyUpdate();
  });

  try {
    updateSW = registerSW({
      immediate: true,
      onOfflineReady() {
        showToast('已就绪 · 支持离线游玩', 3000);
      },
      onNeedRefresh() {
        if (dismissed) return;
        pendingRefresh = true;
        updateBar.classList.add('is-visible');
        if (isSafeToReload()) {
          applyUpdate();
          return;
        }
        // Mid-run: keep the manual toast AND auto-apply once the run ends.
        if (safeCheckTimer === null) {
          safeCheckTimer = window.setInterval(tryApplyUpdate, 1200);
        }
      },
      onRegisterError(error) {
        console.warn('[PWA] Service Worker 注册失败，游戏仍可在线运行。', error);
      },
    });
  } catch (error) {
    console.warn('[PWA] 当前环境不支持 Service Worker，已跳过离线缓存。', error);
  }
}
