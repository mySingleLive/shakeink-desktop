import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

const steps = [.25, .5, .75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const initial = { scale: 1, x: 0, y: 0 }
type View = typeof initial
type Point = { clientX: number; clientY: number }
type Drag = Point & { id: number; middle: boolean; start: View }

function constrain(frame: HTMLElement, view: View) {
  // Keep the centre of the image within reach, including below 100%.
  const bound = (value: number, size: number) => {
    const limit = size * view.scale / 2
    return Math.max(-limit, Math.min(limit, value))
  }
  return { ...view, x: bound(view.x, frame.clientWidth), y: bound(view.y, frame.clientHeight) }
}

export function useImageViewport(enabled: boolean) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const moved = useRef(false)
  const [dragging, setDragging] = useState(false)
  const [view, setView] = useState(initial)
  const { scale, x, y } = view

  const stop = useCallback((event?: { pointerId: number }) => {
    const active = drag.current
    if (!active || (event && active.id !== event.pointerId)) return
    drag.current = null
    if (frame.current?.hasPointerCapture(active.id)) frame.current.releasePointerCapture(active.id)
    setDragging(false)
  }, [])
  const pan = useCallback((x: number, y: number) => {
    const el = frame.current
    if (el) setView(prev => constrain(el, { ...prev, x, y }))
  }, [])
  const zoom = useCallback((target: number, pointer?: Point) => {
    const el = frame.current
    if (!el) return
    stop()
    const box = el.getBoundingClientRect()
    const px = pointer ? pointer.clientX - box.left - box.width / 2 : 0
    const py = pointer ? pointer.clientY - box.top - box.height / 2 : 0
    setView(prev => {
      const scale = Math.max(steps[0], Math.min(5, target))
      const ratio = scale / prev.scale
      return constrain(el, { scale, x: px + (prev.x - px) * ratio, y: py + (prev.y - py) * ratio })
    })
  }, [stop])
  const reset = () => { stop(); setView(initial) }
  const center = () => { stop(); pan(0, 0) }
  const increase = steps.find(n => n > scale)
  const decrease = steps.findLast(n => n < scale)
  const zoomIn = () => increase && zoom(increase)
  const zoomOut = () => decrease && zoom(decrease)

  useEffect(() => {
    const el = frame.current
    if (!enabled || !el) return
    const cancel = () => { moved.current = true; stop() }
    const observer = new ResizeObserver(() => setView(prev => constrain(el, prev)))
    observer.observe(el)
    window.addEventListener("blur", cancel)
    return () => {
      observer.disconnect()
      window.removeEventListener("blur", cancel)
      stop()
    }
  }, [enabled, stop])

  useEffect(() => {
    const el = frame.current
    if (!enabled || !el) return
    function wheel(event: WheelEvent) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.deltaY || drag.current) return
      const delta = event.deltaY * [1, 16, el!.clientHeight][event.deltaMode]
      const factor = Math.pow(1.25, -Math.max(-150, Math.min(150, delta)) / 100)
      const next = Math.round(scale * factor * 100) / 100
      zoom(next === scale ? scale - Math.sign(delta) * .01 : next, event)
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [enabled, scale, zoom])

  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current || (event.button !== 0 && event.button !== 1)) return
    const middle = event.button === 1
    if (middle) event.preventDefault()
    moved.current = false
    drag.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, start: view, middle }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(middle)
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    const dx = event.clientX - active.clientX, dy = event.clientY - active.clientY
    if (!active.middle && !moved.current && Math.hypot(dx, dy) < 4) return
    moved.current = true
    if (!active.middle && scale <= 1) return
    setDragging(true)
    pan(active.start.x + dx, active.start.y + dy)
  }
  function toggle(pointer?: Point) {
    if (scale > 1) reset()
    else zoom(2, pointer)
  }
  return {
    frame, scale, offset: !!(x || y), canIncrease: !!increase, canDecrease: !!decrease,
    zoomIn, zoomOut, reset, center, stop,
    transform: x || y || scale !== 1 ? `translate(${x}px, ${y}px) scale(${scale})` : undefined,
    bindings: enabled ? {
      role: "button", tabIndex: 0, "aria-label": scale > 1 ? "还原图片" : "放大图片",
      "data-zoomed": scale > 1 || undefined, "data-dragging": dragging || undefined,
      onPointerDown: start, onPointerMove: move, onPointerUp: stop, onPointerCancel: stop,
      onLostPointerCapture: stop,
      onAuxClick: (event: React.MouseEvent) => event.preventDefault(),
      onClick: (event: React.MouseEvent) => {
        if (!moved.current || !event.detail) toggle(event.detail ? event : undefined)
      },
    } : {},
    key(event: React.KeyboardEvent) {
      switch (event.key) {
        case "+": case "=": zoomIn(); break
        case "-": zoomOut(); break
        case "0": reset(); break
        case "ArrowLeft": pan(x + 36, y); break
        case "ArrowRight": pan(x - 36, y); break
        case "ArrowUp": pan(x, y + 36); break
        case "ArrowDown": pan(x, y - 36); break
        case "Enter": case " ":
          if (event.target !== frame.current) return false
          toggle()
          break
        default: return false
      }
      return true
    },
  }
}
