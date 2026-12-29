export type Plant = 'rowan' | 'spruce';
type Brush = CanvasRenderingContext2D;
const urls = import.meta.glob('../../assets/winter/wishes/{rowan,spruce}-*.{webp,png}', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

function load(name: string) {
  const image = new Image();
  image.src = urls['../../assets/winter/wishes/' + name]!;
  return image;
}

// A small time map is shared by every instance of the same illustration.
// Decode it once, then look up the soft edge of the growing stem & leaflets.
function artwork(name: string) {
  const image = load(name + '.webp');
  const times = load(name + '-time.png');
  const surface = document.createElement('canvas');
  const ctx = surface.getContext('2d', { willReadFrequently: true })!;
  const ramp = new Uint8ClampedArray(256);
  let ages: Uint8ClampedArray,
    frame: ImageData,
    last = -1;
  function mask(t: number) {
    if (!times.naturalWidth) return;
    if (!frame) {
      surface.width = times.naturalWidth;
      surface.height = times.naturalHeight;
      ctx.drawImage(times, 0, 0);
      ages = ctx.getImageData(0, 0, surface.width, surface.height).data;
      frame = ctx.createImageData(surface.width, surface.height);
    }
    const tick = Math.round(t * 510);
    if (last === tick) return surface;
    last = tick;
    for (let i = 0; i < 256; i++) {
      const p = Math.min(1, Math.max(0, (tick * 0.5 - i + 3) / 13));
      ramp[i] = 255 * p * p * (3 - 2 * p);
    }
    const pixels = frame.data;
    for (let i = 0; i < pixels.length; i += 4) pixels[i + 3] = ramp[ages[i]!]!;
    ctx.putImageData(frame, 0, 0);
    return surface;
  }
  function draw(c: Brush, t: number) {
    const { width, height } = c.canvas;
    c.clearRect(0, 0, width, height);
    if (!image.naturalWidth) return;
    if (t < 1) {
      const reveal = mask(t);
      if (!reveal) return;
      c.drawImage(reveal, 0, 0, width, height);
      c.globalCompositeOperation = 'source-in';
    }
    c.drawImage(image, 0, 0, width, height);
    c.globalCompositeOperation = 'source-over';
  }
  return { image, draw };
}
function pair(plant: Plant) {
  return { top: artwork(plant + '-top'), corner: artwork(plant + '-corner') };
}
const cache: Partial<Record<Plant, ReturnType<typeof pair>>> = {};
export function branches(plant: Plant) {
  return (cache[plant] ??= pair(plant));
}
