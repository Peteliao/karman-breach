import { registerSW } from 'virtual:pwa-register';
import { runPostUpgradeCleanup } from './systems/LocalCacheCleanup';
import { t } from './i18n';

/* ------------------------------------------------------------------ */
/*  PWA: offline-first cache, safe prompt-to-update, quiet offline UI  */
/* ------------------------------------------------------------------ */

export function setupPwa(): void {
  // ---- quiet offline badge (top-right, only visible when offline) ----
  const netBadge = document.createElement('div');
  netBadge.className = 'kb-pwa-net';
  netBadge.textContent = t('pwa.offline');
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
  updateText.textContent = t('pwa.newVersion');
  const updateBtn = document.createElement('button');
  updateBtn.type = 'button';
  updateBtn.className = 'kb-pwa-btn kb-pwa-btn-primary';
  updateBtn.textContent = t('pwa.update');
  const laterBtn = document.createElement('button');
  laterBtn.type = 'button';
  laterBtn.className = 'kb-pwa-btn';
  laterBtn.textContent = t('pwa.later');
  updateBar.append(updateText, updateBtn, laterBtn);
  document.body.appendChild(updateBar);

  // ---- v3.2.0: post-upgrade local cache cleanup (never blocks boot) ----
  // Runs on the landing page BEFORE the game bundle loads: removes retired
  // CacheStorage buckets, prunes HD terrain entries that are no longer in the
  // current manifest, and drops obsolete localStorage / IndexedDB leftovers
  // from older versions while preserving saves, checkpoints, AI profile,
  // quality, duration preset, mute and site analytics.
  void runPostUpgradeCleanup().then((report) => {
    if (!report) return;
    const cleaned =
      report.cachesRemoved.length +
      report.cacheEntriesRemoved +
      report.localStorageRemoved.length +
      report.indexedDbRemoved.length;
    if (cleaned > 0) {
      showToast(t('pwa.cleaned', { n: cleaned }), 2600);
      try {
        console.info(
          `[KB] 升级缓存清理 v${report.version}: caches=${report.cachesRemoved.join(',') || '-'} ` +
          `entries=${report.cacheEntriesRemoved} ls=${report.localStorageRemoved.join(',') || '-'} ` +
          `idb=${report.indexedDbRemoved.join(',') || '-'}`,
        );
      } catch {
        /* ignore */
      }
    }
  }).catch(() => { /* cleanup is best-effort */ });

  if (!('serviceWorker' in navigator)) return;

  // Ask the active SW to check for a new build on every boot — even if the
  // player never saw the update bar — so stale PWA clients converge quickly.
  try {
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).catch(() => { /* ignore */ });
  } catch {
    /* service worker unavailable */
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
    updateBtn.textContent = t('pwa.update');
  };

  const applyUpdate = (): void => {
    if (!updateSW || updating || !pendingRefresh) return;
    updating = true;
    updateBtn.disabled = true;
    laterBtn.disabled = true;
    updateBtn.textContent = t('pwa.updating');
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
        showToast(t('pwa.ready'), 3000);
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
