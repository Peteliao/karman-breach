/**
 * Display-mode helpers shared by the site entry, the game boot and F9 telemetry.
 *
 * iOS installed-PWA (Home Screen) webviews report a layout viewport (`100dvh`,
 * `innerHeight`, `visualViewport.height`) that is ~the home-indicator safe area
 * shorter than the physical screen, leaving a dead black band below the canvas.
 * We tag <html> with `.ios-standalone` so the CSS can compensate that strip
 * without affecting desktop browsers or plain Safari tabs.
 */
export function isStandaloneDisplay(): boolean {
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true
      || (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    /* very old / exotic webviews */
    return false;
  }
}

/** Syncs the `.ios-standalone` class on <html> with the live display mode. */
export function syncDisplayModeClass(): boolean {
  const standalone = isStandaloneDisplay();
  try {
    document.documentElement.classList.toggle('ios-standalone', standalone);
  } catch {
    /* never block boot on a class toggle */
  }
  return standalone;
}
