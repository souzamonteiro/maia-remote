// Keep at most one decoded frame waiting while the compositor is busy.
// The peer owns the track. Cancelling this reader must not stop the track.
export function showLatestFrame(track, canvas, fallback) {
  let reader, pending, animation;
  let stopped = false;
  const startup = setTimeout(fail, 5000);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(startup);
    cancelAnimationFrame(animation);
    pending?.close();
    pending = null;
    canvas.removeEventListener('contextlost', fail);
    reader?.cancel().catch(() => {});
  };
  function fail() {
    if (stopped) return;
    stop();
    fallback();
  }
  async function draw() {
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) return fail();
    canvas.addEventListener('contextlost', fail);
    reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
    // Limit GPU submissions to one per refresh. A fast reader alone can
    // move a backlog from the decoder into the GPU command queue.
    function present() {
      const frame = pending;
      pending = null;
      try {
        if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth;
        if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight;
        context.drawImage(frame, 0, 0);
        clearTimeout(startup);
      } catch {
        fail();
      } finally {
        frame.close();
      }
    }
    while (!stopped) {
      const { value: frame, done } = await reader.read();
      if (done) return fail();
      if (stopped) return frame.close();
      if (pending) pending.close();
      else animation = requestAnimationFrame(present);
      pending = frame;
    }
  }
  draw().catch(fail);
  return stop;
}
