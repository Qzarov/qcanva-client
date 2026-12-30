// Runs before Vue on a direct link. Keep the native WebPs playing between two
// small drawing layers instead of decoding the whole sequence into bitmaps.
;(() => {
  'use strict'
  const { sin, cos, exp, sqrt, max, min, PI, hypot, floor } = Math,
    turn = 2 * PI
  const sat = (x) => min(1, max(0, x)),
    mix = (a, b, v) => a + (b - a) * v
  function smooth(a, b, t) {
    const u = sat((t - a) / (b - a))
    return u * u * (3 - 2 * u)
  }
  const bell = (t, c, r) => exp(-((t - c) ** 2) / (2 * r * r))
  let seed = 653215
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296
  const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const palettes = {
    emerald: [
      '#2eaf92',
      '#5be6a3',
      '#80f5dc',
      '#8acbff',
      '#edfff8',
      '#c5ffa3',
      '#277454',
      '#196b51',
      '#26846a',
      '#306dac',
      '#115038',
      '#657838',
    ],
    twilight: [
      '#6977ff',
      '#89a7ff',
      '#93caff',
      '#9de3ff',
      '#f0f3ff',
      '#d8bcff',
      '#4751bc',
      '#3853af',
      '#2876ae',
      '#2478ac',
      '#222c70',
      '#534697',
    ],
    graphite: [
      '#8197af',
      '#a0b9d3',
      '#cbddf2',
      '#9ccfff',
      '#f5faff',
      '#c3cdd8',
      '#526477',
      '#495b74',
      '#476481',
      '#386898',
      '#2d374c',
      '#5b6374',
    ],
    hearth: [
      '#cb783b',
      '#ffaf5c',
      '#ffd885',
      '#ffa59a',
      '#fff7dc',
      '#ffcfbb',
      '#9a562a',
      '#a05621',
      '#986323',
      '#a04234',
      '#673918',
      '#ae7955',
    ],
    pulsar: [
      '#9276ff',
      '#c097ff',
      '#eda9ff',
      '#9ccfff',
      '#f9ebff',
      '#ffcfbb',
      '#5e50c5',
      '#6744b3',
      '#ac58b3',
      '#386eb5',
      '#372d77',
      '#ae7955',
    ],
  }
  let colors, glows, tint
  function setPalette(key) {
    const ink = palettes[key] || palettes.emerald
    if (ink === colors) return
    colors = ink
    glows = ink.map(kernel)
    tint = ink.slice(0, 6).map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  }
  function kernel(color) {
    const img = canvas(128),
      c = img.getContext('2d'),
      g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [s, v] of [
      [0, 'ff'],
      [0.07, 'e7'],
      [0.21, '98'],
      [0.4, '52'],
      [0.68, '18'],
      [1, '00'],
    ])
      g.addColorStop(s, color + v)
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
    return img
  }

  function glow(c, i, x, y, r, strength, w = 1, angle = 0) {
    if (strength < 0.002 || r < 0.1) return
    c.globalAlpha = sat(strength)
    if (angle) {
      c.save()
      c.translate(x, y)
      c.rotate(angle)
      c.drawImage(glows[i], -r, -r * w, 2 * r, 2 * r * w)
      c.restore()
    } else c.drawImage(glows[i], x - r, y - r * w, 2 * r, 2 * r * w)
  }
  function star(c, x, y, r, lum, tint, light, flare = 0) {
    if (lum < 0.002) return
    const i = light ? 6 : 0
    glow(c, i + tint, x, y, r * 5.4, lum * 0.48)
    if (flare > 0.02) {
      const alpha = lum * flare
      glow(c, i + tint, x, y, r * 11.5, alpha * 0.3)
      glow(c, i + 4, x, y, r * 13, alpha * 0.96, 0.054, -0.23)
      glow(c, i + 4, x, y, r * 8.6, alpha * 0.84, 0.059, PI * 0.5 - 0.23)
    }
    c.globalAlpha = sat(lum)
    c.fillStyle = light ? colors[tint + 6] : '#fffaff'
    c.beginPath()
    c.arc(x, y, r, 0, turn)
    c.fill()
  }
  // The solid globe and its inclined ring separate along their own radii.
  function debris() {
    return Array.from({ length: 1700 }, (_, i) => {
      const a = rand() * turn,
        r = i % 3 ? 0.132 * sqrt(rand()) : 0.217 + rand() * 0.019
      const x = r * cos(a),
        y = r * sin(a) * (i % 3 ? 1 : 0.21)
      return { x: x * 0.95 + y * 0.31, y: y * 0.95 - x * 0.31, b: rand(), s: rand(), j: rand(), m: rand() }
    })
  }
  // Objects are distributed across depths. Their positions converge at the seed,
  // while a forward dolly changes each projected speed independently.
  function world(w, h, inline) {
    const points = [],
      groups = []
    const count = inline ? 320 : Math.min(3200, Math.round((2700 * w * h) / (396 * 736)))
    for (let i = 0; i < count; i++) {
      let x = rand() * 1.22 - 0.61,
        y = rand() * 1.22 - 0.58
      const j = rand(),
        b = rand(),
        v = rand(),
        m = rand()
      if (i % 4 === 0) {
        const r = 0.02 + rand() * 0.6,
          theta = r * 3.8 + (turn * (i % 3)) / 3 + (rand() + rand() - 1) * 0.55
        x = (r * cos(theta) * h) / w
        y = r * sin(theta)
      }
      const z = i % 3 === 0 ? 1.21 + 2.15 * rand() : 1.063 - 0.92 * rand() ** 1.7
      points.push({
        x: x * w,
        y: y * h,
        z,
        b,
        v,
        m,
        j,
        s: 0.4 + 0.7 * rand() + 0.58 * b ** 12,
        color: i % 5,
        phase: turn * rand(),
        hero: false,
      })
    }
    // The short, irregular chains travel with their own stars, including the
    // nearer strands that pass the camera before the others.
    const chains = [
      [
        [0.05, 0.235],
        [0.137, 0.211],
        [0.18, 0.274],
        [0.252, 0.265],
        [0.34, 0.307],
        [0.397, 0.279],
      ],
      [
        [0.607, 0.19],
        [0.71, 0.145],
        [0.792, 0.193],
        [0.91, 0.152],
        [0.862, 0.236],
        [0.792, 0.193],
      ],
      [
        [0.775, 0.402],
        [0.875, 0.348],
        [0.935, 0.421],
        [0.892, 0.494],
        [0.83, 0.522],
      ],
      [
        [0.07, 0.565],
        [0.156, 0.506],
        [0.209, 0.556],
        [0.177, 0.628],
        [0.079, 0.67],
      ],
      [
        [0.669, 0.703],
        [0.772, 0.659],
        [0.845, 0.712],
        [0.898, 0.789],
        [0.796, 0.815],
        [0.729, 0.789],
      ],
      [
        [0.201, 0.827],
        [0.251, 0.767],
        [0.349, 0.811],
        [0.393, 0.875],
        [0.486, 0.894],
      ],
      [
        [0.254, 0.092],
        [0.327, 0.13],
        [0.392, 0.07],
        [0.469, 0.122],
      ],
      [
        [0.472, 0.317],
        [0.568, 0.356],
        [0.626, 0.306],
        [0.714, 0.314],
      ],
      [
        [0.54, 0.905],
        [0.636, 0.858],
        [0.702, 0.914],
        [0.762, 0.955],
      ],
    ]
    const depth = [0.68, 1.19, 0.4, 0.79, 1.01, 0.58, 0.56, 1.32, 0.83]
    for (const [n, arr] of chains.entries()) {
      const chain = []
      for (const [k, [x, y]] of arr.entries()) {
        if (n === 1 && k === 5) {
          chain.push(chain[2])
          continue
        }
        const p = {
          x: (x - 0.5) * w,
          y: (y - 0.459) * h,
          z: depth[n],
          phase: turn * rand(),
          b: 1,
          v: 0.4 + n * 0.021,
          m: 0.32 + n * 0.035,
          j: rand(),
          s: 1.05 + 1.03 * rand(),
          color: (k + n) % 5,
          hero: true,
        }
        points.push(p)
        chain.push(p)
      }
      groups.push(chain)
    }
    return { points, groups }
  }
  function camera(sec) {
    const push = smooth(-0.125, 1.95, sec)
    const distance = exp(-4.12 * (1 - (1 - push) ** 2.4))
    return { z: 0.984 * (1 - (1 - smooth(0.035, 1.98, sec)) ** 1.65), scale: exp(-4.12) / distance, push }
  }
  function project(p, t, cam, spin, lens) {
    const delay = 0.083 + 0.23 * p.v
    const f = max(0, (t - delay) / (0.75 + 0.47 * p.m))
    const radial = 1 - exp(-3.8 * f ** 1.58)
    const aa = spin + 0.62 * (1 - radial) + 0.012 * p.z * t
    const d = p.z - cam
    if (d < 0.016 || radial < 0.0001) return null
    const s = (radial * p.z) / d
    let x = (p.x * cos(aa) - p.y * sin(aa)) * s,
      y = (p.x * sin(aa) + p.y * cos(aa)) * s
    const r = hypot(x, y)
    if (lens > 0 && r > 0) {
      const k = 1 + (1.36 * lens * lens) / (r * r + 1.9 * lens * lens)
      x *= k
      y *= k
    }
    return [x, y, s, radial]
  }
  // A sparse, oblique ribbon behind the foreground stars gives the camera
  // a distant plane. Higher frequencies only show inside the wisps.
  function nebula() {
    const n = canvas(110, 142)
    const ctx = n.getContext('2d')
    if (!ctx) return null
    let seed = 3713
    const noise = Float32Array.from(
      { length: 65536 },
      () => ((seed = Math.imul(seed, 16807) >>> 0) >>> 8) / 16777216,
    )
    const tex = (x, y) => noise[(floor(x) & 255) + 256 * (floor(y) & 255)]
    function smoothNoise(x, y) {
      const a = smooth(0, 1, x - floor(x)),
        b = smooth(0, 1, y - floor(y))
      return mix(mix(tex(x, y), tex(x + 1, y), a), mix(tex(x, y + 1), tex(x + 1, y + 1), a), b)
    }
    const img = ctx.createImageData(n.width, n.height),
      pix = img.data
    for (let y = 0; y < n.height; y++)
      for (let x = 0; x < n.width; x++) {
        const u = x / n.width - 0.5,
          v = y / n.height - 0.459
        const warp = 0.34 * (smoothNoise(u * 4, v * 4) - 0.5)
        const a = 1.44 * u - 0.6 * v,
          b = 0.72 * u + v + warp
        const d = exp(-b * b * 29) + 0.35 * exp(-((b - 0.24) ** 2) * 80)
        let f = 0
        for (let i = 0; i < 6; i++) {
          const k = 5 * 2 ** i
          f += smoothNoise(a * k, (b + 0.08 * warp) * k * 1.85) * 0.56 ** i
        }
        const index = (y * n.width + x) * 4
        const tone = smoothNoise(u * 3, v * 2)
        for (let channel = 0; channel < 3; channel++)
          pix[index + channel] = mix(tint[0][channel], tint[2][channel], tone)
        const feather = 1 - smooth(0.68, 1, Math.max(Math.abs(u) * 2, Math.abs(y / n.height - 0.5) * 2))
        pix[index + 3] = Math.min(125, Math.pow(max(0, f - 0.63), 2) * d * 82) * feather
      }
    ctx.putImageData(img, 0, 0)
    return n
  }
  function make(w, h, inline) {
    const dpr = min(window.devicePixelRatio || 1, 1.5, sqrt(1450000 / (w * h)))
    const W = Math.round(w * dpr),
      H = Math.round(h * dpr)
    const side = inline ? min(w, h) : min(390, w * 0.91, h * 0.58)
    const back = canvas(W, H),
      front = canvas(Math.round(side * dpr))
    const c = back.getContext('2d'),
      g = front.getContext('2d')
    if (!c || !g) return null
    back.className = 'flight-sky'
    front.className = 'flight-light'
    back.setAttribute('aria-hidden', 'true')
    front.setAttribute('aria-hidden', 'true')
    const ox = w * 0.5,
      oy = h * (inline ? 0.5 : 0.459)
    seed = 653215
    const stars = world(w, h, inline)
    const fragments = inline ? [] : debris()
    let mist
    function paint(t, at, full, light) {
      const sec = at === null ? -1 : t - at
      const base = light ? 6 : 0,
        palette = colors.slice(base, base + 6)
      const cam = camera(sec),
        cam0 = camera(sec - 0.018)
      const spin = 0.075 * sin(t * 0.42) - 0.12 * cam.push
      const first = smooth(0, 0.17, t)
      const growth = smooth(0.055, 0.81, t)
      const radius = (cam.scale * side * 109) / 824
      const dissolve = full ? smooth(-0.23, 0.64, sec) : 0
      const rest = full ? 1 - 0.24 * smooth(0.98, 2.4, t) * (1 - dissolve) : 1
      const open = smooth(0.15, 1.85, sec)
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 1
      c.clearRect(0, 0, w, h)
      c.translate(ox, oy)
      c.globalCompositeOperation = light ? 'source-over' : 'lighter'
      const cloud = first * (0.27 + 0.73 * growth)
      glow(c, base, 0, 0, side * (0.33 + 0.58 * growth), cloud * (light ? 0.075 : 0.245), 0.95)
      glow(c, base + 1, 0, -side * 0.035, side * 0.57, cloud * (light ? 0.075 : 0.126))
      for (let j = 0; j < 14; j++) {
        const f = (j - 6.5) / 8,
          n = 1 + 0.15 * sin(j * 3.2),
          r = (0.26 + 0.1 * sin(j * 0.95)) * side,
          expand = (1 + 0.46 * cam.z) * growth
        glow(
          c,
          base + (j % 3),
          side * f * n * expand,
          (sin(f * 3.5 + t * 0.03) * 0.18 + f * 0.82) * h * 0.65 * expand,
          r * growth * (1 + 0.5 * cam.z),
          (0.048 + 0.026 * sin(j * 2.57)) * growth * (1 - 0.66 * open) * (light ? 0.42 : 1),
          0.53,
          0.53 + 0.18 * cos(j * 3.1),
        )
      }
      const fogSize = 0.04 + 0.96 * growth + 0.45 * cam.z
      c.globalAlpha = growth * (0.85 - 0.53 * open)
      if (!inline && growth > 0.015) {
        if (!mist || mist.tint !== tint) {
          mist = nebula()
          if (mist) mist.tint = tint
        }
        if (mist) c.drawImage(mist, -ox * fogSize, -oy * fogSize, w * fogSize, h * fogSize)
      }
      const extX = ox + 18,
        extY = h - oy + 22
      for (const p of stars.points) {
        const pos = project(p, t, cam.z, spin, radius)
        p.pos = pos
        if (!pos) continue
        const [x, y, s, r] = pos
        if (Math.abs(x) > extX || Math.abs(y) > extY) continue
        const depth = smooth(0.035, 0.24, r) * (1 - smooth(4.9, 10.2, s))
        const focus = 1 - 0.64 * smooth(1.2, 2.18, sec)
        const lum =
          depth * rest * (0.53 + 0.47 * focus) * (0.71 + 0.29 * sin(t * (0.8 + 1.27 * p.v) + p.phase))
        const size = p.s * min(2.65, 0.54 + 0.49 * sqrt(s))
        if (lum <= 0.004) continue
        if (p.hero) continue
        if (s < 4 && p.b > 0.41 && sec < 2.2) {
          const b = project(p, t - 0.019, cam0.z, spin, radius)
          if (b) {
            const dx = x - b[0],
              dy = y - b[1],
              l = hypot(dx, dy)
            if (l > 0.65) {
              const f = min(0.85, 19 / l)
              c.strokeStyle = palette[p.color]
              c.lineWidth = min(1.25, size * 0.83)
              c.globalAlpha = lum * (0.14 + 0.33 * p.b ** 3)
              c.beginPath()
              c.moveTo(x - dx * f, y - dy * f)
              c.lineTo(x, y)
              c.stroke()
            }
          }
        }
        if (p.b > 0.937)
          star(c, x, y, size * 0.81, lum * (0.76 + 0.28 * p.v), p.color, light, p.b > 0.987 ? 0.51 : 0)
        else {
          c.globalAlpha = lum * (0.29 + 0.64 * p.b ** 2)
          c.fillStyle = palette[p.color]
          c.fillRect(x - size * 0.5, y - size * 0.5, size, size)
        }
      }
      for (const [n, chain] of stars.groups.entries()) {
        const alpha = smooth(0.19 + (n % 3) * 0.056, 0.84 + (n % 3) * 0.04, t) * (1 - smooth(0.39, 1.46, sec))
        if (alpha <= 0.001) continue
        for (let k = 0; k < chain.length; k++) {
          const p = chain[k],
            pt = p.pos
          if (!pt || pt[2] > 5) continue
          const [x, y, s] = pt,
            tail = chain[k - 1]?.pos
          const fade = alpha * (1 - smooth(1.22, 2.92, s))
          if (tail) {
            const u = smooth(0.26 + 0.076 * k, 0.74 + 0.115 * k, t)
            c.globalAlpha = 0.38 * fade
            c.strokeStyle = palette[(k + n) % 2]
            c.lineWidth = 0.68
            c.beginPath()
            c.moveTo(tail[0], tail[1])
            c.lineTo(mix(tail[0], x, u), mix(tail[1], y, u))
            c.stroke()
          }
          star(
            c,
            x,
            y,
            p.s * min(1.5, s ** 0.45),
            fade * (0.76 + 0.19 * sin(p.phase + t * 2)),
            p.color,
            light,
            k % 3 === 1 ? 0.82 : 0.19,
          )
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, front.width, front.height)
      g.setTransform(dpr, 0, 0, dpr, front.width / 2, front.height / 2)
      g.globalCompositeOperation = 'source-over'
      if (full && sec > -0.24 && sec < 1.41) {
        g.globalCompositeOperation = light ? 'source-over' : 'lighter'
        for (const p of fragments) {
          const d = hypot(p.x, p.y),
            u = sat((sec + 0.23 - 0.83 * d - 0.086 * p.j) / (0.86 + 0.5 * p.s))
          if (u <= 0 || u >= 1) continue
          const k = u * u,
            s = side * (1 + k * (7.2 + 5 * p.m)),
            a = -0.48 * u + 0.1 * k
          const x = (p.x * cos(a) - p.y * sin(a)) * s + (p.m - 0.5) * 25 * u
          const y = (p.x * sin(a) + p.y * cos(a)) * s + (p.j - 0.5) * 27 * u
          if (Math.abs(x) > ox || Math.abs(y) > extY) continue
          const size = 0.44 + 1.14 * p.s
          g.globalAlpha = smooth(0, 0.175, u) * (1 - smooth(0.19, 0.92, u)) * (0.2 + 0.79 * p.b)
          g.fillStyle = palette[p.b > 0.74 ? 4 : p.j > 0.6 ? 1 : 2]
          g.fillRect(x, y, size, size)
        }
      }
      // The unresolved source becomes a disk as the dolly brings its angular
      // radius above a pixel. The bright knot stays on the same projected orbit.
      const focus = full ? smooth(-0.25, 0.23, sec) : smooth(0.13, 0.55, t)
      const seedLight = first * (1 - smooth(0.19, full ? 0.95 : 0.75, t))
      const target = focus * (1 - smooth(0.34, 0.94, sec))
      const luminous = min(1, seedLight + target) * (inline ? 0.78 : 1)
      g.globalCompositeOperation = light ? 'source-over' : 'lighter'
      if (luminous > 0.002) {
        const major = 1 + 1.25 * bell(t, 0.195, 0.108) + 1.04 * bell(sec, 0.31, 0.21)
        glow(g, base + 1, 0, 0, min(side * 0.43, 58 * major), luminous * (light ? 0.29 : 0.67))
        glow(g, base + 2, 0, 0, 28 * major, luminous * 0.63, 0.22, -0.28)
        star(g, 0, 0, 2.75 * major, luminous, 1, light, 1)
      }
      g.globalAlpha = 1
      c.globalAlpha = 1
      return { zoom: cam.scale, dissolve }
    }
    return { back, front, paint }
  }

  // Trace rays backwards through a point lens. Only read the small patch
  // around the pointer. The deflection and its derivative vanish at the edge.
  function bendLight(c, canvas, x, y, mass) {
    const radius = 3.1 * mass
    const left = max(0, floor(x - radius)), top = max(0, floor(y - radius))
    const w = min(canvas.width, Math.ceil(x + radius)) - left
    const h = min(canvas.height, Math.ceil(y + radius)) - top
    if (w < 3 || h < 3) return
    const image = c.getImageData(left, top, w, h)
    const pixels = image.data, src = pixels.slice()
    const u = x - left, v = y - top
    for (let j = 0; j < h; j++) {
      const dy = j + 0.5 - v
      for (let i = 0; i < w; i++) {
        const dx = i + 0.5 - u, r2 = dx * dx + dy * dy
        if (r2 >= radius * radius) continue
        const fade = smooth(0, 1, (1 - sqrt(r2) / radius) * 1.68)
        const k = 1 - mass * mass * fade / (r2 + 0.04)
        const sx = u - 0.5 + dx * k, sy = v - 0.5 + dy * k
        const dest = (j * w + i) * 4
        if (r2 < 0.25 || sx < 0 || sy < 0 || sx >= w - 1 || sy >= h - 1) {
          pixels[dest + 3] = 0
          continue
        }
        // Bilinear interpolation in premultiplied alpha keeps faint lines smooth.
        const ix = floor(sx), iy = floor(sy), fx = sx - ix, fy = sy - iy
        const tl = 4 * (iy * w + ix), tr = tl + 4, bl = tl + w * 4, br = bl + 4
        const a = (1 - fx) * (1 - fy) * src[tl + 3], b = fx * (1 - fy) * src[tr + 3]
        const d = (1 - fx) * fy * src[bl + 3], e = fx * fy * src[br + 3]
        const alpha = a + b + d + e
        pixels[dest + 3] = alpha
        if (alpha > 0.5) {
          for (let n = 0; n < 3; n++)
            pixels[dest + n] = (a * src[tl + n] + b * src[tr + n] + d * src[bl + n] + e * src[br + n]) / alpha
        }
      }
    }
    c.putImageData(image, left, top)
  }

  function startupLens(host, scene) {
    const events = new AbortController()
    const listen = (name, fn) => window.addEventListener(name, fn, {
      signal: events.signal, passive: true, capture: true,
    })
    let x = 0, y = 0, tx = 0, ty = 0, power = 0, pressure = 0, pulse = 0
    let hover = false, held = false, last = performance.now(), spin = 0
    function leave() { hover = held = false }
    function aim(event) {
      if (event.isPrimary === false || (event.type === 'pointerdown' && event.button !== 0)) return
      if (!host.isConnected || host.classList.contains('is-ready') || reduced()
        || window.qSpacePointerAllowed?.(host, event) === false) return leave()
      const bounds = scene.back.getBoundingClientRect()
      tx = (event.clientX - bounds.left) * scene.back.width / (bounds.width || innerWidth)
      ty = (event.clientY - bounds.top) * scene.back.height / (bounds.height || innerHeight)
      if (!hover && power < 0.01) { x = tx; y = ty }
      hover = true
      if (event.type === 'pointerdown') { held = true; pulse = 1 }
    }
    listen('pointermove', aim)
    listen('pointerdown', aim)
    listen('pointerup', (event) => {
      held = false
      if (event.pointerType !== 'mouse') leave()
    })
    listen('pointerout', (event) => { if (!event.relatedTarget) leave() })
    listen('pointercancel', leave)
    listen('blur', leave)
    function stop() { events.abort(); leave() }
    function paint(now, light) {
      if (host.classList.contains('is-ready')) stop()
      const dt = min(0.1, max(0, (now - last) / 1000))
      last = now
      if (!hover && power < 0.003 && pulse < 0.003) return
      const follow = 1 - exp(-19 * dt)
      x += (tx - x) * follow
      y += (ty - y) * follow
      power += ((hover ? 1 : pulse) - power) * (1 - exp(-(hover || pulse > 0.4 ? 12 : 6) * dt))
      pressure += ((held ? 1 : pulse) - pressure) * (1 - exp(-7 * dt))
      pulse *= exp(-8 * dt)
      spin += dt * (0.53 + pressure * 1.86)
      const back = scene.back, c = back.getContext('2d')
      const ratio = min(back.width / innerWidth, back.height / innerHeight)
      const radius = min(1, innerWidth / 540, innerHeight / 288) * (37 + 34 * pressure) * sqrt(power)
      if (radius < 2) return
      try {
        bendLight(c, back, x, y, radius * ratio)
      } catch {
        // Pixel reads can be disabled. Keep the original flight playing.
        stop()
        pulse = power = 0
        return
      }
      c.save()
      c.setTransform(ratio, 0, 0, ratio, x, y)
      for (let j = 0; j < 2; j++) {
        const start = spin * 0.51 - 1.65 + j * PI
        const color = (light ? 6 : 0) + (j ? 3 : 2)
        c.strokeStyle = colors[color]
        for (let k = 0; k < 38; k++) {
          const f = k / 38, a = start + 2.15 * f
          const alpha = power * sin(PI * f) ** 2
          c.globalAlpha = alpha * (0.45 + pressure * 0.32)
          c.lineWidth = 1.2
          c.beginPath()
          c.arc(0, 0, radius, a, a + 0.061)
          c.stroke()
          glow(c, color, radius * cos(a), radius * sin(a), 15, 0.095 * alpha)
        }
        const a = start + 0.99
        star(c, radius * cos(a), radius * sin(a), 1.7 + pressure * 0.6, power, j ? 3 : 2, light, 0.75)
      }
      c.restore()
    }
    return { stop, paint }
  }

  const scenes = new WeakMap()
  function reduced() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  }

  function attach(host, previous) {
    const inline = host.classList.contains('section-flight')
    const boot = host.id === 'q-startup'
    previous ??= boot || inline ? null : document.getElementById('q-startup')
    const source = previous && scenes.get(previous)
    // CSS may already be playing while this optional script is in flight.
    const intro = boot && host.querySelector('.startup-planet')?.getAnimations?.()
      .find((animation) => animation.animationName === 'flight-assemble')
    const began = source?.began ?? performance.now() - (Number(intro?.currentTime) || 0)
    const elapsed = (performance.now() - began) / 1000
    const at = boot ? null : (source?.at ?? max(0.38, elapsed))
    const full = boot || !!(source && (source.at === null ? elapsed > 0.88 : source.full))
    if (inline && (!host.clientWidth || !host.clientHeight)) return false
    const scene =
      source?.scene ??
      make(inline ? host.clientWidth : innerWidth, inline ? host.clientHeight : innerHeight, inline)
    if (!scene) return false
    source?.stop()
    // Preserve even a partial entrance once flight-assemble's 120 ms delay has passed.
    let origin =
      source && !boot && elapsed > 0.12 ? previous.querySelector('.flight-origin,span.startup-planet') : null
    // A resolver can replace its loader midway through the same fade. Its
    // disconnected node already has the fade applied, so keep the original base.
    const initialOpacity = source?.initialOpacity ?? (origin ? Number(getComputedStyle(origin).opacity) : undefined)
    if (origin) {
      if (!full && source.at === null) origin.style.transform = getComputedStyle(origin).transform
      origin.className = 'flight-origin'
      host.prepend(origin)
    }
    host.prepend(scene.back)
    host.append(scene.front)
    host.dataset.flight = boot ? 'synthesis' : 'photon'
    let raf,
      last = -Infinity
    const lens = boot ? startupLens(host, scene) : null
    const stop = () => {
      cancelAnimationFrame(raf)
      lens?.stop()
    }
    function paint(now) {
      const t = max(0, (now - began) * 0.001)
      const root = document.documentElement
      setPalette(root.dataset.palette)
      const state = scene.paint(t, at, full, root.dataset.theme === 'light')
      lens?.paint(now, root.dataset.theme === 'light')
      host.style.setProperty('--flight-zoom', String(state.zoom))
      if (origin) {
        const amount = full ? state.dissolve : smooth(0, 0.52, t - at)
        origin.style.setProperty('--flight-radius', amount * 47 + '%')
        origin.style.opacity = String(initialOpacity * (1 - (full ? amount ** 3 : amount)))
        if (amount === 1) {
          origin.remove()
          origin = null
        }
      }
      last = now
      return boot ? t < 11.9 : t - at < 2.35
    }
    function step(now) {
      if (!host.isConnected) return stop()
      if (reduced()) {
        stop()
        delete host.dataset.flight
        return
      }
      if (now - last < 23 || paint(now)) raf = requestAnimationFrame(step)
      else stop()
    }
    scenes.set(host, { began, at, full, scene, stop, paint, initialOpacity })
    if (paint(performance.now())) raf = requestAnimationFrame(step)
    else stop()
    return true
  }

  // The browser continues the native photon loop after the camera settles.
  // Neither detached screens nor idle loaders retain a running frame callback.
  window.qSpaceFlight = (host, previous) => {
    if (reduced()) return false
    try {
      return attach(host, previous)
    } catch {
      delete host.dataset.flight
      return false
    }
  }
  const startup = document.getElementById('q-startup')
  if (startup && !startup.classList.contains('is-ready')) window.qSpaceFlight(startup)
  new MutationObserver(() => {
    document.querySelectorAll('[data-flight]').forEach((host) => scenes.get(host)?.paint(performance.now()))
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] })
})()
