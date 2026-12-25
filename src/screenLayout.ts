import { MathUtils } from 'three'

export const DEFAULT_LAYOUT = { x: 0, y: 0, z: 0, size: 8, yaw: 0 }
export const YAW_STEP_DEGREES = 3
export type ScreenLayout = typeof DEFAULT_LAYOUT

const STORAGE_KEY = 'xrift-lan-display:screen-layout'
const LIMITS = { x: [-20, 20], y: [-5, 15], z: [-20, 20], size: [5, 20] } as const
const FIELDS = ['x', 'y', 'z', 'size', 'yaw'] as const
const HALF_TURN_STEPS = 180 / YAW_STEP_DEGREES
const listeners = new Set<() => void>()
let currentLayout: ScreenLayout | undefined

function normalizeStep(field: keyof ScreenLayout, value: number) {
  const step = Math.round(value)
  if (field === 'yaw') {
    return MathUtils.euclideanModulo(step + HALF_TURN_STEPS, 2 * HALF_TURN_STEPS) - HALF_TURN_STEPS
  }
  const [min, max] = LIMITS[field]
  return MathUtils.clamp(step, min, max)
}

function readLayout(): ScreenLayout {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    if (value === null) return DEFAULT_LAYOUT

    const saved: Partial<ScreenLayout> | null = JSON.parse(value)
    const layout = { ...DEFAULT_LAYOUT }
    for (const field of FIELDS) {
      const step = saved?.[field]
      if (typeof step === 'number' && Number.isFinite(step)) {
        layout[field] = normalizeStep(field, step)
      }
    }
    return layout
  } catch {
    return DEFAULT_LAYOUT
  }
}

export function getScreenLayout() {
  return currentLayout ??= readLayout()
}

export function subscribeScreenLayout(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function saveLayout(layout: ScreenLayout) {
  currentLayout = layout
  try {
    if (layout === DEFAULT_LAYOUT) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout))
  } catch {
    // Changes still apply for this tab when browser storage is unavailable.
  }
  listeners.forEach((listener) => listener())
}

export function adjustScreenLayout(field: keyof ScreenLayout, step: number) {
  const layout = getScreenLayout()
  const value = normalizeStep(field, layout[field] + step)
  if (value !== layout[field]) saveLayout({ ...layout, [field]: value })
}

export function resetScreenLayout() {
  saveLayout(DEFAULT_LAYOUT)
}
