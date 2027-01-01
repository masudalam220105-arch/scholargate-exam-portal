export async function enterExamFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const current =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
    if (current) return;

    if (typeof docEl.requestFullscreen === 'function') {
      await docEl.requestFullscreen();
    } else if (typeof docEl.webkitRequestFullscreen === 'function') {
      await docEl.webkitRequestFullscreen();
    }
  } catch {
    // Gracefully ignore if browser policy or iframe restricts fullscreen
  }
}

export async function exitExamFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const active = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (!active) return;

    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore errors if document already exited fullscreen
  }
}
