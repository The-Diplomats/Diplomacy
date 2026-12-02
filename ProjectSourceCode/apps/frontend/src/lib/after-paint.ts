/**
 * Runs `callback` once the browser has painted the current frame: `requestAnimationFrame` fires just
 * before the paint, and a task queued from it runs just after. Returns a cancel function.
 */
export function afterNextPaint(callback: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(callback, 0);
  });
  return () => {
    cancelAnimationFrame(frame);
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  };
}
