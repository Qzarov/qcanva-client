// One light front crosses the viewport, including disjoint holes between ready photos.
export interface ScanBox {
  x: number
  y: number
  width: number
  height: number
}

const inks = {
  pulsar: ['#bb96ff', '#8a73ff', '#ffbaf2', '#a5dbff', '#fffaff', '#7940c4', '#654fd4', '#c449a6', '#297bc9', '#471988'],
  emerald: ['#75f3bb', '#3ca99d', '#d1ff9c', '#95dcff', '#f3fffc', '#117754', '#147674', '#78a630', '#116e99', '#014435'],
  graphite: ['#cad5f1', '#8c98bd', '#f1e5ff', '#a0d8ff', '#ffffff', '#435d7e', '#475a7c', '#6964a0', '#357aa0', '#243449'],
  hearth: ['#ffbc72', '#f67b4e', '#ff9e9b', '#ffe7a2', '#fff8de', '#b25a18', '#bf5229', '#a34248', '#b68436', '#752b18'],
  twilight: ['#98b4ff', '#727fff', '#e3bfff', '#8de4ff', '#f0fbff', '#3059bf', '#4739bd', '#8660b3', '#0c87ae', '#183981'],
}

export function feedBoxes(width: number, height: number): ScanBox[] {
  const gap = 10
  const count = Math.max(2, Math.floor((width + gap) / 166))
  const dx = (width + gap) / count, dy = Math.min(dx, height / 2)
  return Array.from({ length: count * Math.floor(height / dy) }, (_, i) => ({
    x: i % count * dx, y: Math.floor(i / count) * dy, width: dx - gap, height: dy - gap,
  }))
}

export function scanPainter(ctx: CanvasRenderingContext2D) {
  let seed = 87274
  function random() {
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    return (seed >>> 0) / 4294967296
  }
  const sparks = Array.from({ length: 1450 }, (_, i) => ({
    x: random(), y: random(), energy: random(), phase: random() * 13,
    size: 0.38 + 1.2 * random() ** 4, color: [0, 0, 1, 3, 0, 2, 0, 3, 1, 4][i % 10]!,
  }))
  function flare(x: number, y: number, radius: number, color: string) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(radius, 3)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    glow.addColorStop(0, color)
    glow.addColorStop(0.25, color + '72')
    glow.addColorStop(1, color + '00')
    ctx.fillStyle = glow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  return (t: number, width: number, height: number, boxes: ScanBox[], gallery: boolean) => {
    const { theme, palette } = document.documentElement.dataset
    const light = theme === 'light'
    const colors = (inks[palette as keyof typeof inks] ?? inks.emerald).slice(light ? 5 : 0)
    const band = Math.max(54, width * 0.128)
    const front = (-0.35 + 1.71 * (((t + 1.22) / 3.55) % 1)) * width
    const sweep = ctx.createLinearGradient(front - band, height / 2 - band * 0.23, front + band, height / 2 + band * 0.23)
    for (const [stop, alpha] of [[0, '00'], [0.24, '18'], [0.465, '52'], [0.54, '37'], [0.84, '0b'], [1, '00']] as const)
      sweep.addColorStop(stop, colors[0]! + alpha)
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
    for (const [i, box] of boxes.entries()) {
      const { x, y, width: w, height: h } = box
      const knot = front - (y - height / 2) * 0.23
      const fade = Math.exp(-(((x + w / 2 - knot + h * 0.115) / (band + w * 0.36)) ** 2))
      ctx.save()
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2, gallery ? 3 : 14)
      else ctx.rect(x, y, w, h)
      ctx.globalAlpha = (gallery ? 0.02 : 0.048) + 0.07 * fade
      ctx.fillStyle = colors[0]!
      ctx.fill()
      ctx.globalAlpha = 0.15 + 0.38 * fade
      ctx.lineWidth = 0.85
      ctx.strokeStyle = colors[0]!
      ctx.stroke()
      ctx.clip()
      ctx.fillStyle = sweep
      ctx.globalAlpha = light ? 0.56 : 0.82
      ctx.fillRect(x, y, w, h)
      const count = Math.min(295, Math.max(32, Math.round(w * h / 240)))
      for (let j = 0; j < count; j++) {
        const p = sparks[(i * 67 + j) % sparks.length]!
        const sx = x + p.x * w, sy = y + p.y * h + 1.7 * Math.cos(2 * t + p.phase)
        const r = (sx - knot + (sy - y) * 0.23) / band
        const energy = Math.exp(-r * r * 3)
        const size = p.size * (1 + energy * 0.59)
        ctx.fillStyle = colors[p.color]!
        ctx.globalAlpha = (0.2 + 0.75 * energy) * (0.25 + 0.75 * p.energy)
        ctx.fillRect(sx, sy, size, size)
        if (energy > 0.03) {
          ctx.globalAlpha = 0.54 * energy
          ctx.fillRect(sx - energy * 8 * p.energy, sy, energy * 8 * p.energy, 0.65)
        }
      }
      ctx.globalAlpha = 0.93
      flare(knot, y + 1, band * 0.92, colors[2]!)
      flare(knot - h * 0.23, y + h - 1, band, colors[3]!)
      ctx.fillStyle = colors[4]!
      ctx.fillRect(knot - 1, y, 2, 6)
      ctx.restore()
    }
  }
}
