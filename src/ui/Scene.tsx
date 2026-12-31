import { useEffect, useRef } from 'react'

/** The Aurora Fjord scene of gdsantana.dev. Loaded apart, as only this page shows it. */
export function Scene() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let stop: (() => void) | undefined, left = false
    void Promise.all([import('../theme/mount'), import('ascii.rest/pieces/aurora-fjord')]).then(([{ mount }, piece]) => { if (!left && canvas.current) stop = mount(canvas.current, piece, { fps: 12 }) }, () => {})
    return () => { left = true; stop?.() }
  }, [])
  return <div className="scene" aria-hidden="true"><canvas ref={canvas} /></div>
}
