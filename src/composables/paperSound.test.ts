import { afterEach, describe, expect, it, vi } from 'vitest';
import { playPaperSound, preparePaperSound } from './paperSound';

describe('paper sound', () => {
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('unlocks on confirmation, plays a short rustle on success and releases resources', () => {
    vi.useFakeTimers();
    const samples = new Float32Array(20160);
    const source = { connect: vi.fn(), start: vi.fn(), disconnect: vi.fn(), onended: () => {} };
    const ctx = {
      sampleRate: 48000, state: 'suspended', resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
      createBuffer: vi.fn(() => ({ getChannelData: () => samples })),
      createBufferSource: () => source,
    };
    vi.stubGlobal('AudioContext', class { constructor() { return ctx; } });
    preparePaperSound();
    expect(ctx.resume).toHaveBeenCalledOnce();
    expect(source.start).not.toHaveBeenCalled();
    ctx.state = 'running';
    playPaperSound();
    expect(ctx.createBuffer).toHaveBeenCalledWith(1, samples.length, 48000);
    expect(source.start).toHaveBeenCalledOnce();
    expect(samples.some(value => Math.abs(value) > 0.01)).toBe(true);
    expect(samples.every(Number.isFinite)).toBe(true);
    source.onended();
    expect(source.disconnect).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(30000);
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it('allows deletion without Web Audio', () => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', undefined);
    preparePaperSound();
    playPaperSound();
  });
});
