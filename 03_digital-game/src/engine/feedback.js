function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return true;
  }
}

export function triggerFeedback(kind = 'tap') {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (prefersReducedMotion()) return;

  const patterns = {
    tap: 8,
    clueYes: [12, 30, 18],
    clueNo: [22, 24, 10],
    win: [18, 40, 18, 40, 32],
    loss: [35, 30, 35]
  };

  try {
    navigator.vibrate(patterns[kind] ?? 8);
  } catch {
    // Ignore blocked vibration calls.
  }
}
