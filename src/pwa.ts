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

  // ---- non-blocking update prompt (never auto-reloads mid-run) ----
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

  let dismissed = false;
  let updating = false;
  let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;

  laterBtn.addEventListener('click', () => {
    dismissed = true;
    updateBar.classList.remove('is-visible');
  });

  updateBtn.addEventListener('click', async () => {
    if (!updateSW || updating) return;
    updating = true;
    updateBtn.disabled = true;
    laterBtn.disabled = true;
    updateBtn.textContent = '更新中…';
    try {
      // Only this explicit player action activates the waiting SW and reloads.
      await updateSW(true);
    } catch {
      updating = false;
      updateBtn.disabled = false;
      laterBtn.disabled = false;
      updateBtn.textContent = '点击更新';
    }
  });

  try {
    updateSW = registerSW({
      immediate: true,
      onOfflineReady() {
        showToast('已就绪 · 支持离线游玩', 3000);
      },
      onNeedRefresh() {
        if (dismissed) return;
        updateBar.classList.add('is-visible');
      },
      onRegisterError(error) {
        console.warn('[PWA] Service Worker 注册失败，游戏仍可在线运行。', error);
      },
    });
  } catch (error) {
    console.warn('[PWA] 当前环境不支持 Service Worker，已跳过离线缓存。', error);
  }
}
