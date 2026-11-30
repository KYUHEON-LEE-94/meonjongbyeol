'use client'

import { useEffect, useId, useRef, useState } from 'react'

export type RowMenuItem = {
  label: string
  onSelect: () => void
  tone?: 'danger'
  disabled?: boolean
}

type Pos = { top?: number; bottom?: number; right: number }

const ITEM_BASE =
  'flex min-h-10 w-full items-center rounded-xl px-3 text-left text-sm font-semibold transition-colors focus:outline-none disabled:opacity-50 disabled:pointer-events-none'
const ITEM_DEFAULT = `${ITEM_BASE} text-fg hover:bg-surface-2 focus:bg-surface-2`
const ITEM_DANGER = `${ITEM_BASE} text-danger-ink hover:bg-danger/10 focus:bg-danger/10`

/**
 * 행 단위 '⋯' 더보기 메뉴. 테이블의 overflow 에 잘리지 않도록 fixed 로 띄우고,
 * 스크롤·리사이즈 시 위치가 어긋나므로 닫는다. 바깥 클릭·Esc·Tab 으로 닫힌다.
 */
export default function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [pos, setPos] = useState<Pos | null>(null)
  const open = pos !== null
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const close = (focusTrigger: boolean) => {
    setPos(null)
    if (focusTrigger) btnRef.current?.focus()
  }

  const toggle = () => {
    if (open) {
      close(false)
      return
    }
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const estimated = items.length * 40 + 16
    const right = window.innerWidth - r.right
    setPos(r.bottom + 6 + estimated > window.innerHeight
      ? { bottom: window.innerHeight - r.top + 6, right }
      : { top: r.bottom + 6, right })
  }

  useEffect(() => {
    if (!open) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()

    const onPointer = (e: MouseEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setPos(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPos(null)
        btnRef.current?.focus()
      }
    }
    const onMove = () => setPos(null)
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open])

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      close(false)
      return
    }
    const nodes = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    )
    if (nodes.length === 0) return
    const idx = nodes.indexOf(document.activeElement as HTMLButtonElement)
    let next = -1
    if (e.key === 'ArrowDown') next = (idx + 1) % nodes.length
    else if (e.key === 'ArrowUp') next = (idx - 1 + nodes.length) % nodes.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = nodes.length - 1
    if (next >= 0) {
      e.preventDefault()
      nodes[next].focus()
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
          open ? 'bg-surface-2 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg'
        }`}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {pos && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          style={{ top: pos.top, bottom: pos.bottom, right: pos.right }}
          className="fixed z-60 min-w-44 rounded-2xl bg-panel p-1.5 shadow-[0_24px_64px_-28px_var(--color-shadow)] ring-1 ring-line"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close(false)
                item.onSelect()
              }}
              className={item.tone === 'danger' ? ITEM_DANGER : ITEM_DEFAULT}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
