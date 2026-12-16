import type { CSSProperties } from 'react'
import { matchPath, useLocation } from 'react-router-dom'
import { useFeatures } from '../useFeatures'
import './WinterTheme.css'

// Stagger the flakes from the first frame. CSS handles the motion without a render loop.
const flakes = Array.from({ length: 36 }, (_, i) => {
  const seconds = 12 + ((i * 7) % 11)
  return (
    <span
      key={i}
      style={
        {
          '--x': ((i * 61.803 + 3) % 100).toFixed(2) + '%',
          animationDuration: seconds + 's',
          animationDelay: -(seconds * ((i * 47 + 13) % 109)) / 109 + 's',
          '--wave': (i % 2 ? 1 : -1) * (10 + ((i * 13) % 22)) + 'px',
        } as CSSProperties
      }
    />
  )
})

export default function WinterTheme() {
  const { pathname } = useLocation()
  if (matchPath('/admin/*', pathname) || matchPath('/panel/*', pathname)) return null

  return <CustomerTheme pathname={pathname} />
}

function CustomerTheme({ pathname }: { pathname: string }) {
  const { christmasTheme } = useFeatures()
  if (!christmasTheme) return null

  // Keep active boards, conversations and long-form reading clear.
  const edges = ['/play/*', '/fun/:game', '/social/:peerId', '/privacy'].some((route) => matchPath(route, pathname))
  return (
    <div className={edges ? 'winter-snow edges' : 'winter-snow'} aria-hidden="true">
      {flakes}
    </div>
  )
}
