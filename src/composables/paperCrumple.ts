const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const svgNS = 'http://www.w3.org/2000/svg';

// Keep the resolved layout even when the original grid has already been refreshed.
// Recreate only presentation nodes. In particular, cloning <img> can re-fetch a
// private preview, so copy its decoded pixels instead.
function snapshot(source: Element): Element | null {
  if (source.matches('script,style,video,audio,iframe,object,embed,source,link,svg image,svg use,[role=menu]')) return null;
  const style = getComputedStyle(source);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  let copy: HTMLElement | SVGElement;
  if (source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) {
    const canvas = document.createElement('canvas');
    const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
    const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
    if (width && height) {
      const ratio = Math.min(1, 640 / Math.max(width, height));
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
    }
    copy = canvas;
  } else if (source instanceof SVGElement) {
    copy = document.createElementNS(svgNS, source.localName);
    for (const attr of source.attributes) {
      if (/^(viewBox|d|x[12]?|y[12]?|cx|cy|r[xy]?|points|transform)$/.test(attr.name)) copy.setAttribute(attr.name, attr.value);
    }
  } else {
    copy = document.createElement('div');
  }
  for (const prop of style) {
    if (prop.startsWith('--') || prop.startsWith('animation') || prop.startsWith('transition')) continue;
    const val = style.getPropertyValue(prop);
    if (!val.includes('url(')) copy.style.setProperty(prop, val);
  }
  copy.style.pointerEvents = 'none';
  for (const child of source.childNodes) {
    if (child instanceof Text) copy.append(child.data);
    else if (child instanceof Element) {
      const part = snapshot(child);
      if (part) copy.append(part);
    }
  }
  return copy;
}

function trashTarget() {
  const icon = document.querySelector<SVGElement>('[data-sidebar-trash-btn] svg');
  if (icon) {
    const r = icon.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (r.width && r.height && x > 0 && y > 0 && x < innerWidth && y < innerHeight &&
      getComputedStyle(icon).visibility === 'visible' && icon.closest('[data-sidebar-trash-btn]')?.contains(document.elementFromPoint(x, y))) {
      return { icon, x, y };
    }
  }
  const fallback = document.createElementNS(svgNS, 'svg');
  fallback.setAttribute('viewBox', '0 0 24 24');
  fallback.setAttribute('aria-hidden', 'true');
  fallback.style.cssText = `position:fixed;z-index:2147483645;pointer-events:none;left:16px;bottom:calc(18px + env(safe-area-inset-bottom));
    width:36px;height:36px;box-sizing:border-box;padding:8px;border-radius:50%;background:#263730;stroke:#ebfff0;stroke-width:1.8;fill:none`;
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7');
  fallback.append(path);
  document.body.append(fallback);
  const r = fallback.getBoundingClientRect();
  return { icon: fallback, x: r.x + r.width / 2, y: r.y + r.height / 2, fallback };
}

export const STACK_MS = 280;

function captureSheet(node: Element) {
  const r = node.getBoundingClientRect();
  if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.x >= innerWidth || r.y >= innerHeight) return;
  const identity = ['data-select-key', 'data-folder-file', 'data-file-id', 'data-folder-resource'].find(attr => node.hasAttribute(attr));
  const key = identity && node.getAttribute(identity);
  // Glass cards need a solid backing once detached from the dashboard.
  let backing = 'var(--ui-page)';
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const color = getComputedStyle(parent).backgroundColor;
    if (color.startsWith('rgb(')) {
      backing = color;
      break;
    }
  }
  const radius = getComputedStyle(node).borderRadius;
  const face = snapshot(node);
  if (!(face instanceof HTMLElement)) return;
  Object.assign(face.style, {
    position: 'absolute', inset: '0', margin: '0', transform: 'none', boxSizing: 'border-box',
    width: '100%', height: '100%', overflow: 'hidden',
  });

  const sheet = document.createElement('div');
  sheet.style.cssText = `position:absolute;inset:0;pointer-events:none;overflow:hidden;width:${r.width}px;height:${r.height}px`;
  Object.assign(sheet.style, { background: backing, borderRadius: radius });
  sheet.append(face);
  return { node, identity, key, r, sheet };
}

export function captureCrumple(node: Element | readonly Element[]): (successful?: readonly Element[]) => void {
  if (reduced()) return () => {};
  const nodes = node instanceof Element ? [node] : new Set(node);
  const captured = Array.from(nodes).filter(el => typeof el.animate === 'function').map(captureSheet).filter(sheet => !!sheet);

  return successful => {
    if (reduced()) return;
    const accepted = successful && new Set(successful);
    const group = accepted ? captured.filter(item => accepted.has(item.node)) : captured;
    const top = group[group.length - 1];
    if (!top) return;
    const delay = group.length > 1 ? STACK_MS : 0;
    const { width, height } = top.r;
    const r = {
      x: (Math.min(...group.map(item => item.r.left)) + Math.max(...group.map(item => item.r.right)) - width) / 2,
      y: (Math.min(...group.map(item => item.r.top)) + Math.max(...group.map(item => item.r.bottom)) - height) / 2,
      width, height,
    };
    const target = trashTarget();
    const card = document.createElement('div');
    card.className = 'card-crumple';
    card.inert = true;
    card.setAttribute('aria-hidden', 'true');
    card.style.cssText = `position:fixed;pointer-events:none;z-index:2147483646;left:${r.x}px;top:${r.y}px;
      width:${r.width}px;height:${r.height}px;filter:drop-shadow(0 6px 6px #10192545)`;
    const folds = document.createElement('div');
    folds.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    // Position each snapshot at its source. The common parent remains still
    // until the individual sheets have converged into one slightly fanned deck.
    group.forEach(({ sheet, r: from }, index) => {
      folds.append(sheet);
      if (!delay) return;
      const angle = (index / (group.length - 1)) * 13 - 8;
      sheet.style.boxShadow = '0 2px 8px #10192545';
      sheet.animate([
        { transform: `translate(${from.x - r.x}px,${from.y - r.y}px)` },
        { transform: `translate(${(width - from.width) / 2}px,${(height - from.height) / 2}px) rotate(${angle}deg) scale(${width / from.width},${height / from.height})` },
      ], { duration: delay, easing: 'cubic-bezier(.3,.04,.25,1)', fill: 'both' });
    });
    // Alternating ridges converge at an off-centre pinch, leaving the contents
    // visible under the highlights as the perimeter buckles.
    const creases = document.createElement('div');
    creases.style.cssText = `position:absolute;inset:0;pointer-events:none;background:
      repeating-conic-gradient(from 8deg at 44% 57%,#0007 0deg,#fff5 14deg,#0002 15deg,#0006 30deg,#fff4 40deg),
      repeating-conic-gradient(from -23deg at 72% 30%,transparent 0deg,#0005 28deg,#fff5 29deg,transparent 60deg)`;
    creases.style.opacity = '0';
    creases.style.borderRadius = top.sheet.style.borderRadius;
    folds.append(creases);
    card.append(folds);
    document.body.append(card);
    const duration = 790;
    const dx = target.x - (r.x + r.width / 2), dy = target.y - (r.y + r.height / 2);
    const lift = Math.min(145, Math.max(25, r.y + r.height / 2 - 30));
    const frames: Keyframe[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const fold = Math.min(1, t / 0.56);
      const flight = Math.max(0, (t - 0.23) / 0.77) ** 1.65;
      const x = dx * flight, y = dy * flight - lift * Math.sin(Math.PI * flight);
      const width = (1 - fold + fold * 36 / r.width) * (1 - flight ** 3);
      const height = (1 - fold + fold * 36 / r.height) * (1 - flight ** 3);
      frames.push({ transform: `translate(${x}px,${y}px) rotate(${-15 * fold + flight * 250}deg) scale(${width},${height})` });
    }
    const restores: Array<() => void> = [];
    for (const { node, identity, key } of group) {
      if (!node.isConnected || !identity || !key || node.getAttribute(identity) !== key) continue;
      const hidden = node.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay + duration });
      const observer = new MutationObserver(() => {
        if (node.getAttribute(identity) !== key) restore();
      });
      const restore = () => { observer.disconnect(); hidden.cancel(); };
      observer.observe(node, { attributes: true, attributeFilter: [identity] });
      restores.push(restore);
    }
    const cleanup = () => { restores.forEach(restore => restore()); card.remove(); target.fallback?.remove(); };
    const timer = window.setTimeout(cleanup, delay + duration + 500);
    const flight = card.animate(frames, { delay, duration, fill: 'forwards' });
    flight.oncancel = cleanup;
    // Removing a nested folder can move the trash row during the flight.
    // Translate separately from the animated transform, keeping the start fixed.
    function trackTrash() {
      if (!card.isConnected || !target.icon.isConnected || flight.playState === 'finished') return;
      const box = target.icon.getBoundingClientRect();
      const t = (Number(flight.currentTime) - delay) / duration;
      const weight = Math.max(0, (t - 0.23) / 0.77) ** 1.65;
      card.style.translate = `${(box.x + box.width / 2 - target.x) * weight}px ${(box.y + box.height / 2 - target.y) * weight}px`;
      requestAnimationFrame(trackTrash);
    }
    if (!target.fallback) requestAnimationFrame(trackTrash);
    folds.animate([
      { clipPath: delay ? 'polygon(-16% -16%,30% -16%,55% -16%,78% -16%,116% -16%,116% 33%,116% 66%,116% 116%,70% 116%,45% 116%,20% 116%,-16% 116%,-16% 69%,-16% 32%)' : 'polygon(0 0,30% 0,55% 0,78% 0,100% 0,100% 33%,100% 66%,100% 100%,70% 100%,45% 100%,20% 100%,0 100%,0 69%,0 32%)', transform: 'none' },
      { clipPath: 'polygon(8% 14%,25% 0,52% 10%,71% 0,99% 13%,88% 36%,100% 66%,93% 90%,66% 100%,45% 90%,16% 98%,0 82%,10% 62%,0 29%)', transform: 'perspective(360px) rotateX(24deg) rotateY(-16deg)' },
      { clipPath: 'polygon(4% 27%,26% 5%,50% 9%,70% 0,92% 19%,100% 44%,91% 56%,96% 75%,74% 97%,46% 92%,30% 100%,5% 82%,0 60%,8% 47%)', transform: 'perspective(360px) rotateX(-9deg) rotateY(15deg)' },
    ], { delay, duration: 410, fill: 'forwards' });
    creases.animate([{ opacity: 0 }, { opacity: 1 }], { delay, duration: 340, fill: 'forwards' });
    flight.onfinish = () => {
      card.remove();
      const bounce = target.icon.animate([{ scale: '1' }, { scale: '1.32', offset: 0.32 }, { scale: '1' }], { duration: 230 });
      bounce.onfinish = bounce.oncancel = () => { clearTimeout(timer); cleanup(); };
    };
  };
}
