let context: AudioContext | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function closeWhenIdle(ctx: AudioContext) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    context = undefined;
    if (ctx.state !== 'closed') void ctx.close().catch(() => {});
  }, 30_000);
}

// Unlock sound during confirmation, before awaiting the network.
export function preparePaperSound(): void {
  try {
    if (!context || context.state === 'closed') context = new AudioContext();
    closeWhenIdle(context);
    if (context.state !== 'running') void context.resume().catch(() => {});
  } catch {
    // Audio may be unavailable or blocked by the browser.
  }
}

function crumple(ctx: AudioContext) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * 0.42), rate);
  const samples = buffer.getChannelData(0);

  // Each fold has a soft rustle and several much shorter, brighter cracks.
  function burst(start: number, duration: number, frequency: number, level: number) {
    const offset = Math.round(start * rate);
    const length = Math.round(duration * rate);
    const decay = Math.exp(-4 / length);
    const angle = 2 * Math.PI * frequency / rate;
    const radius = Math.exp(-angle * 0.32);
    const feedback = 2 * radius * Math.cos(angle);
    let a = 0, b = 0, gain = level;
    for (let i = 0; i < length && offset + i < samples.length; i++) {
      const next = (Math.random() * 2 - 1) * (1 - radius) + feedback * a - radius * radius * b;
      samples[offset + i] = samples[offset + i]! + (next - b) * gain * Math.min(1, i / (rate * 0.0007));
      b = a;
      a = next;
      gain *= decay;
    }
  }

  for (const [time, weight] of [[0, 0.6], [0.049, 0.85], [0.13, 1], [0.175, 0.7], [0.244, 0.85], [0.31, 0.45]] as const) {
    burst(time, 0.11, 900 + 1100 * Math.random(), 0.14 * weight);
    for (let i = 0; i < 9; i++) {
      burst(time + Math.random() * 0.053, 0.008 + Math.random() * 0.032,
        1900 + Math.random() * 4600, weight * (0.06 + Math.random() * 0.09));
    }
  }
  return buffer;
}

export function playPaperSound(): void {
  const ctx = context;
  if (!ctx || ctx.state !== 'running') return;
  try {
    closeWhenIdle(ctx);
    const source = ctx.createBufferSource();
    source.buffer = crumple(ctx);
    source.onended = () => source.disconnect();
    source.connect(ctx.destination);
    source.start();
  } catch {
    // A failed effect must never interrupt file operations.
  }
}
