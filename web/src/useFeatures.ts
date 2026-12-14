import { useEffect, useState } from 'react'
import { fetchFeatures, type Features } from './api'

/**
 * The members' app's switches (admin panel › دسترسی). Read once per page load and shared by every component;
 * until the answer comes, the last one seen on this device is used (off the first time), so a part that is
 * off never flashes into view.
 */
const STORE_KEY = 'planb-features'
const OFF: Features = { skillsProjects: false }

function lastSeen(): Features {
  try {
    return { ...OFF, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }
  } catch {
    return OFF
  }
}

let current: Features = lastSeen()
let pending: Promise<Features> | null = null

function load() {
  pending ??= fetchFeatures()
    .then((features) => {
      current = { ...OFF, ...features }
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(current))
      } catch {
        // Private mode: read again next time.
      }
      return current
    })
    .catch(() => current)
  return pending
}

export function useFeatures(): Features {
  const [features, setFeatures] = useState(current)
  useEffect(() => {
    let live = true
    load().then((f) => live && setFeatures(f))
    return () => {
      live = false
    }
  }, [])
  return features
}
