// Distances in CSS pixels along two tangent arcs joined by a straight run.
// Transpose the axes for the spark that travels down the left side.
export function flight(across: boolean, span: number, reach: number) {
  const radius = across ? 19 : 15;
  const first = 40;
  const exit = span - 16;
  const start = (radius * Math.PI) / 2;
  const bend = start + exit - first;
  const end = bend + 5 * Math.PI;
  const length = end + reach - 16;
  const corner = bend + 2.5 * Math.PI;
  function at(d: number): [number, number, number] {
    if (d < start) {
      const a = d / radius;
      return [first - radius * Math.cos(a), 6 + radius * (1 - Math.sin(a)), a - Math.PI / 2];
    }
    if (d < bend) return [first + d - start, 6, 0];
    if (d < end) {
      const a = (d - bend) / 10;
      return [exit + 10 * Math.sin(a), 16 - 10 * Math.cos(a), a];
    }
    return [exit + 10, 16 + d - end, Math.PI / 2];
  }
  // A trailing glimmer visits the exact same positions a few pixels later.
  // Only curves need extra samples. Straight sections interpolate on the
  // compositor and have the same speed through both tangent points.
  function frames(lag: number) {
    const stops = new Set([0, 0.12, 0.61, 0.83, 1]);
    for (let i = 0; i <= 12; i++) {
      stops.add((lag + (start * i) / 12) / length);
      stops.add((lag + bend + ((end - bend) * i) / 12) / length);
    }
    return [...stops]
      .filter((t) => t <= 1)
      .sort((a, b) => a - b)
      .map((offset) => {
        const [u, v, angle] = at(Math.max(0, offset * length - lag));
        const x = across ? u : v,
          y = across ? v : u;
        const direction = across ? angle : Math.PI / 2 - angle;
        const shine =
          offset < 0.12
            ? (0.65 * offset) / 0.12
            : offset < 0.61
              ? 0.65 + (0.29 * (offset - 0.12)) / 0.49
              : offset < 0.83
                ? 0.94 - (0.14 * (offset - 0.61)) / 0.22
                : (0.8 * (1 - offset)) / 0.17;
        return {
          offset,
          opacity: shine,
          transform: 'translate3d(' + x + 'px,' + y + 'px,0)' + (lag ? ' rotate(' + direction + 'rad)' : ''),
        };
      });
  }
  const endpoint: XY = across ? [span - 6, reach] : [reach, span - 6];
  return { frames, length, corner, endpoint };
}

// At the end of each run the brightest point turns into the card. The
// remaining flecks peel off the printed stars and meet it inside the glass.
export const arrival = 3380;
type XY = [number, number];
export function homeward(from: XY, across: boolean, order: number, lead = false) {
  // Work in the same coordinates for both sides. A short rounded turn lets
  // the guide keep its momentum, then the lights travel in the empty margins.
  const [u, v]: XY = across ? from : [from[1], from[0]];
  const [glass, wick]: XY = across ? [21, 25] : [25, 21];
  const lane = lead ? 12 : [7, 11, 5, 14, 8][order]!;
  const points = [{ u, v, d: 0 }];
  function curve(ax: number, ay: number, bx: number, by: number, x: number, y: number, n: number) {
    const start = points[points.length - 1]!;
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        m = 1 - t;
      const value = (a: number, b: number, c: number, d: number) =>
        m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
      const tx = value(start.u, ax, bx, x),
        ty = value(start.v, ay, by, y);
      const prev = points[points.length - 1]!;
      points.push({ u: tx, v: ty, d: prev.d + Math.hypot(tx - prev.u, ty - prev.v) });
    }
  }
  if (lead) curve(u, v + 8, u - 9, v + 8, u - 9, v, 8);
  if (v > 21) {
    const edge = u - (lead ? 9 : 2);
    curve(edge, lane + 14, edge, lane, edge - 23, lane, 12);
  }
  const start = points[points.length - 1]!;
  const dx = Math.max(0, start.u - glass);
  curve(
    start.u - dx * 0.39,
    lane,
    glass + dx * 0.3,
    lane + (lead ? 0 : order % 2 ? 4 : -2),
    glass + 22,
    lane,
    12,
  );
  curve(glass + 8, lane, glass, wick - 5, glass, wick, 8);
  const length = points[points.length - 1]!.d;
  return points.map(({ u, v, d }) => {
    const t = d / length;
    const glow = lead ? 0.96 : Math.min(1, t * 7) * (0.73 + 0.21 * Math.cos(2 * Math.PI * t + order));
    const size = lead ? 1 : 0.48 + 0.11 * (order % 3);
    const x = across ? u : v,
      y = across ? v : u;
    return {
      offset: t,
      opacity: glow * Math.min(1, (1 - t) * 16),
      transform: 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + size * (1 - 0.4 * t ** 6) + ')',
    };
  });
}
