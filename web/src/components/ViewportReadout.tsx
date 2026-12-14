import { useEffect, useState } from 'react'

/**
 * A diagnostic, shown only when the chat's address has `?vv` (2026-11-23): what the browser reports about the
 * screen while the keyboard is up, and where the message box ended up, to find why it sits above the keyboard
 * on some iPhones. Nothing is sent anywhere; the product owner screenshots it.
 */
export default function ViewportReadout({ composeSelector }: { composeSelector: string }) {
  const [lines, setLines] = useState<string[]>([])

  useEffect(() => {
    // The safe-area inset at the bottom, as CSS sees it.
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom)'
    document.body.appendChild(probe)
    const read = () => {
      const v = window.visualViewport
      const box = document.querySelector(composeSelector)?.getBoundingClientRect()
      const r = (n: number | undefined) => (n === undefined ? '-' : Math.round(n))
      setLines([
        `inner ${r(window.innerHeight)} · client ${r(document.documentElement.clientHeight)} · screen ${r(window.screen.height)}`,
        `vv h ${r(v?.height)} · top ${r(v?.offsetTop)} · pageTop ${r(v?.pageTop)} · scale ${v?.scale?.toFixed(2)}`,
        `scrollY ${r(window.scrollY)} · doc ${r(document.documentElement.scrollHeight)}`,
        `box top ${r(box?.top)} · bottom ${r(box?.bottom)} · safe ${getComputedStyle(probe).paddingBottom}`,
        `ua ${navigator.userAgent.replace(/^.*?\(/, '(').slice(0, 70)}`,
      ])
    }
    read()
    const timer = window.setInterval(read, 400)
    window.visualViewport?.addEventListener('resize', read)
    window.visualViewport?.addEventListener('scroll', read)
    return () => {
      window.clearInterval(timer)
      window.visualViewport?.removeEventListener('resize', read)
      window.visualViewport?.removeEventListener('scroll', read)
      probe.remove()
    }
  }, [composeSelector])

  return (
    <div
      dir="ltr"
      style={{
        position: 'fixed',
        left: 8,
        right: 8,
        top: 'calc(var(--view-top, 0px) + 76px)',
        zIndex: 999,
        padding: '6px 8px',
        borderRadius: 10,
        background: 'rgba(0,0,0,0.78)',
        color: '#7CFC9A',
        font: '11px/1.45 ui-monospace, Menlo, monospace',
        pointerEvents: 'none',
        whiteSpace: 'pre-wrap',
      }}
    >
      {lines.join('\n')}
    </div>
  )
}
