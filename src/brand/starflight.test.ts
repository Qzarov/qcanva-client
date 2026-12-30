// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Flight = (root: HTMLElement, previous?: HTMLElement) => boolean
const flight = () => (window as Window & { qSpaceFlight?: Flight }).qSpaceFlight!
let clock: number
let reduced: boolean
const frames = new Map<number, FrameRequestCallback>()
let serial = 0

function render(time: number) {
  clock = time
  const callbacks = [...frames.values()]
  frames.clear()
  callbacks.forEach(callback => callback(time))
}

function screen(startup = false) {
  const node = document.createElement('div')
  if (startup) node.id = 'q-startup'
  node.className = startup ? 'q-loading-screen' : 'q-loading-screen resource-loader'
  node.innerHTML = startup ? '<span class="startup-planet"></span>' : '<picture class="startup-planet"></picture>'
  document.body.appendChild(node)
  return node
}

function start() {
  Function(readFileSync('public/starflight.js', 'utf8'))()
}

beforeEach(() => {
  clock = 0
  serial = 0
  reduced = false
  const noop = () => undefined
  const context = new Proxy({
    createRadialGradient: () => ({ addColorStop: noop }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (target, key) => Reflect.get(target, key) ?? noop })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D)
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++serial, cb)
    return serial
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  document.documentElement.dataset.palette = 'pulsar'
  document.documentElement.dataset.theme = 'dark'
})

afterEach(() => {
  document.body.replaceChildren()
  frames.clear()
  Reflect.deleteProperty(window, 'qSpaceFlight')
  delete document.documentElement.dataset.palette
  delete document.documentElement.dataset.theme
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Starflight', () => {
  it.each([[120, false], [121, true], [280, true], [4260, true]] as const)('uses one sky across a handoff at %i ms and stops drawing after approach', (at, visible) => {
    const boot = screen(true)
    start()
    render(at)
    const sky = boot.querySelector('.flight-sky')
    expect(sky).toBeTruthy()
    const resource = screen()
    expect(flight()(resource)).toBe(true)
    boot.remove()
    expect(resource.querySelector('.flight-sky')).toBe(sky)
    expect(resource.querySelector('.flight-origin') !== null).toBe(visible)
    render(at + 500)
    const zoom = () => Number(resource.style.getPropertyValue('--flight-zoom'))
    expect(zoom()).toBeGreaterThan(0)
    expect(zoom()).toBeLessThan(1)
    const before = zoom()
    render(at + 1000)
    expect(zoom()).toBeGreaterThan(before)
    render(at + 3200)
    expect(zoom()).toBeCloseTo(1)
    expect(resource.querySelector('.flight-origin')).toBeNull()
    expect(frames.size).toBe(0)
  })

  it('joins an already visible intro if the optional script arrives late', () => {
    const boot = screen(true)
    const sign = boot.querySelector<HTMLElement>('.startup-planet')!
    sign.getAnimations = () => [{ animationName: 'flight-assemble', currentTime: 800 } as CSSAnimation]
    start()
    const resource = screen()
    flight()(resource)
    expect(resource.querySelector('.flight-origin')).toBe(sign)
    render(600)
    expect(Number(resource.style.getPropertyValue('--flight-zoom'))).toBeGreaterThan(0.1)
  })

  it('does not fade the same frame twice when the resolver hands off during the approach', () => {
    const boot = screen(true)
    const sign = boot.querySelector<HTMLElement>('.startup-planet')!
    sign.style.opacity = '0.9'
    start()
    render(280)
    const first = screen()
    flight()(first)
    boot.remove()
    render(640)
    expect(Number(sign.style.opacity)).toBeCloseTo(0.45)
    first.remove()
    const second = screen()
    flight()(second, first)
    expect(second.querySelector('.flight-origin')).toBe(sign)
    expect(Number(sign.style.opacity)).toBeCloseTo(0.45)
    render(910)
    expect(second.querySelector('.flight-origin')).toBeNull()
  })

  it('keeps the camera position when the template resolver replaces the loader', () => {
    start()
    const first = screen()
    flight()(first)
    render(1100)
    const sky = first.querySelector('.flight-sky')
    const zoom = first.style.getPropertyValue('--flight-zoom')
    first.remove()
    const second = screen()
    flight()(second, first)
    expect(second.querySelector('.flight-sky')).toBe(sky)
    expect(second.style.getPropertyValue('--flight-zoom')).toBe(zoom)
    second.remove()
    render(1200)
    expect(frames.size).toBe(0)
  })

  it('bends a bounded patch on startup and releases the pointer on a resource handoff', () => {
    const read = vi.fn((_: number, __: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }))
    const context = document.createElement('canvas').getContext('2d')!
    Object.assign(context, { getImageData: read })
    const boot = screen(true)
    start()
    render(420)
    expect(read).not.toHaveBeenCalled()
    const move = () => window.dispatchEvent(new MouseEvent('pointermove', { clientX: 512, clientY: 380 }))
    move()
    render(660)
    expect(read).toHaveBeenCalled()
    expect(read.mock.calls[0]![2]).toBeLessThan(400)
    const resource = screen()
    flight()(resource)
    boot.remove()
    render(1540)
    read.mockClear()
    move()
    render(1750)
    expect(read).not.toHaveBeenCalled()
  })

  it('skips all canvas work for reduced motion and for an unavailable context', () => {
    reduced = true
    const boot = screen(true)
    start()
    expect(flight()(screen())).toBe(false)
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled()
    reduced = false
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    expect(flight()(screen())).toBe(false)
    expect(boot.hasAttribute('data-flight')).toBe(false)
    expect(frames.size).toBe(0)
  })
})
