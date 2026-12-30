import { create } from 'zustand'

const key = 'hd.alpine.light'
export const defaultLight = { density: 100, shafts: 100 }

export const useLight = create<typeof defaultLight>(() => {
  try {
    const { density, shafts } = JSON.parse(localStorage.getItem(key) ?? '{}')
    if ([density, shafts].every(value => Number.isFinite(value) && value >= 0 && value <= 200)) {
      return { density, shafts }
    }
  } catch {
    return defaultLight
  }
  return defaultLight
})

export function setLight(values: Partial<typeof defaultLight>) {
  useLight.setState(values)
  try { localStorage.setItem(key, JSON.stringify(useLight.getState())) } catch { return }
}
