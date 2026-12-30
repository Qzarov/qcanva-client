// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1')
  vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1')
  vi.stubEnv('VITE_QSPACE_PULSAR_ENABLED', '1')
  localStorage.clear()
  document.head.innerHTML = '<link rel="icon" href="/favicon.png">'
})

afterEach(() => {
  vi.unstubAllEnvs()
  localStorage.clear()
})

it('changes mounted marks, consent, pending and loaded orbits, and the favicon together', async () => {
  const { useTheme } = await import('../composables/useTheme')
  const { logoUrl } = await import('./planet')
  const Mark = (await import('../components/QSpaceMark.vue')).default
  const Motion = (await import('../components/PlanetMotion.vue')).default
  const mark = mount(Mark)
  const start = mount(Motion, { props: { variant: 'synthesis' } })
  const wait = mount(Motion, { props: { variant: 'photon' } })
  const theme = useTheme()
  try {
    for (const palette of ['emerald', 'hearth', 'twilight', 'pulsar', 'graphite'] as const) {
      theme.setPalette(palette)
      await nextTick()
      const base = `/planet/${palette}/`
      expect(logoUrl()).toBe(base + 'q-planet.png')
      expect(document.querySelector('link[rel=icon]')?.getAttribute('href')).toBe(logoUrl())
      expect(mark.get('img').attributes('src')).toBe(logoUrl())
      expect(start.get('source').attributes('srcset')).toBe(base + 'q-orbit-motion.webp')
      expect(wait.get('source').attributes('srcset')).toBe(base + 'q-photon.webp')
      expect(wait.get('img').attributes('src')).toBe(base + 'q-orbit.webp')
      expect(wait.get('picture').attributes('style')).toContain(base + 'q-photon-start.webp')
      expect(wait.get('picture').classes()).toContain('photon-pending')
      await wait.get('img').trigger('load')
      expect(wait.get('picture').classes()).not.toContain('photon-pending')
    }
    theme.setAccent('coral')
    theme.setPreference('light')
    await nextTick()
    expect(logoUrl()).toBe('/planet/graphite/q-planet.png')
    expect(wait.get('picture').classes()).not.toContain('photon-pending')
    window.dispatchEvent(new StorageEvent('storage', { key: 'qcanva:palette:v1', newValue: 'hearth' }))
    await nextTick()
    expect(mark.get('img').attributes('src')).toBe('/planet/hearth/q-planet.png')
  } finally {
    for (const wrapper of [mark, start, wait]) wrapper.unmount()
  }
})

it('leaves the triangle and its favicon alone when the planet is disabled', async () => {
  vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '0')
  const { useTheme } = await import('../composables/useTheme')
  const { logoUrl } = await import('./planet')
  useTheme().setPalette('hearth')
  expect(logoUrl()).toBe('/qcanva-logo.png')
  expect(document.querySelector('link[rel=icon]')?.getAttribute('href')).toBe('/favicon.png')
})

it('keeps the new poster if the old image completes after a palette change', async () => {
  const { useTheme } = await import('../composables/useTheme')
  const Motion = (await import('../components/PlanetMotion.vue')).default
  const wait = mount(Motion, { props: { variant: 'photon' } })
  try {
    const old = wait.get('img').element
    useTheme().setPalette('graphite')
    await nextTick()
    expect(wait.get('img').element).not.toBe(old)
    old.dispatchEvent(new Event('load'))
    await nextTick()
    expect(wait.get('picture').classes()).toContain('photon-pending')
    expect(wait.get('picture').attributes('style')).toContain('/planet/graphite/q-photon-start.webp')
    await wait.get('img').trigger('load')
    expect(wait.get('picture').classes()).not.toContain('photon-pending')
  } finally {
    wait.unmount()
  }
})
