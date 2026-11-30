import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, IconButton } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu'

function Arrow({ side, fade, onClick }: { side: 'left' | 'right'; fade: string; onClick: () => void }) {
  const { t } = useTranslation()
  const left = side === 'left'
  return (
    <Box
      position="absolute"
      top="0"
      bottom="0"
      {...(left ? { left: '0', ps: '0' } : { right: '0', pe: '0' })}
      w="10"
      display="flex"
      alignItems="center"
      justifyContent={left ? 'flex-start' : 'flex-end'}
      pointerEvents="none"
      zIndex="1"
      style={{ background: `linear-gradient(to ${left ? 'right' : 'left'}, var(--chakra-colors-${fade.replace('.', '-')}) 55%, transparent)` }}
    >
      <IconButton size="2xs" variant="ghost" color="ink.muted" pointerEvents="auto" aria-label={left ? t('common.scrollLeft') : t('common.scrollRight')} onClick={onClick}>
        {left ? <LuChevronLeft /> : <LuChevronRight />}
      </IconButton>
    </Box>
  )
}

/**
 * A row that scrolls sideways when it doesn't fit: arrows on the side that has more, the mouse
 * wheel scrolls it, and the selected item (`[aria-selected=true]`, `[aria-current=page]` or
 * `[data-selected]`) is kept in view when `active` changes.
 */
export function HScroll({ children, active, fade = 'surface.raised', fill = false }: { children: ReactNode; active?: string | number; /** Background colour token behind the row (the arrows fade into it). */ fade?: string; /** Takes the parent's full height. */ fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }))
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      el.scrollLeft += e.deltaY
      e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [update])

  // Keeps the selected item in view, clear of the arrows (40 px each side).
  useEffect(() => {
    const el = ref.current
    const item = el?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"], [data-selected]')
    if (!el || !item) return
    const box = el.getBoundingClientRect()
    const r = item.getBoundingClientRect()
    const margin = 40
    if (r.right > box.right - margin) el.scrollBy({ left: r.right - box.right + margin, behavior: 'smooth' })
    else if (r.left < box.left + margin && el.scrollLeft > 0) el.scrollBy({ left: r.left - box.left - margin, behavior: 'smooth' })
  }, [active])

  const by = (dir: number) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' })
  }

  return (
    <Box position="relative" minW="0" flex="0 1 auto" h={fill ? 'full' : undefined}>
      <Box ref={ref} overflowX="auto" h={fill ? 'full' : undefined} onScroll={update} css={{ scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
        {children}
      </Box>
      {edges.left && <Arrow side="left" fade={fade} onClick={() => by(-1)} />}
      {edges.right && <Arrow side="right" fade={fade} onClick={() => by(1)} />}
    </Box>
  )
}
