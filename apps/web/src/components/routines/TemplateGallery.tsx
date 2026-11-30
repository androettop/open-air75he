import { useMemo, useState, type ReactNode } from 'react'
import { Box, Flex, Grid, HStack, Input, InputGroup, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { IconType } from 'react-icons'
import {
  LuBell,
  LuCamera,
  LuCaseUpper,
  LuCirclePlay,
  LuCoffee,
  LuCornerDownLeft,
  LuDices,
  LuFlame,
  LuGamepad2,
  LuGauge,
  LuHash,
  LuHeartPulse,
  LuLayers,
  LuLock,
  LuMoon,
  LuMousePointerClick,
  LuPalette,
  LuPartyPopper,
  LuPlus,
  LuRefreshCw,
  LuRepeat,
  LuScroll,
  LuSearch,
  LuShuffle,
  LuSkipForward,
  LuSlidersHorizontal,
  LuSparkles,
  LuSun,
  LuSunrise,
  LuTimer,
  LuToggleRight,
  LuTrophy,
  LuTriangleAlert,
  LuVolumeX,
  LuZap,
} from 'react-icons/lu'
import { nodeType } from '@open-air75he/protocol'
import { TEMPLATES, TEMPLATE_CATEGORIES, TEMPLATE_IDS, reachable, type TemplateCategory, type TemplateId } from '../../app/routineModel'
import { CATEGORY_COLORS } from './layout'

const ICONS: Record<TemplateId, IconType> = {
  typingColor: LuGauge,
  randomColor: LuShuffle,
  effectCycle: LuRefreshCw,
  bootGreeting: LuSunrise,
  enterBars: LuCornerDownLeft,
  analogBrightness: LuSlidersHorizontal,
  layerColor: LuLayers,
  capsIndicator: LuCaseUpper,
  capsWarning: LuTriangleAlert,
  numLockFlash: LuHash,
  layerFlash: LuZap,
  modeColor: LuToggleRight,
  heartbeat: LuHeartPulse,
  wakeFlash: LuSun,
  pomodoro: LuTimer,
  breakReminder: LuCoffee,
  dimWhenIdle: LuMoon,
  sleepWhenIdle: LuBell,
  doubleShiftCaps: LuLock,
  bothShiftsPrint: LuCamera,
  doubleCtrlMute: LuVolumeX,
  doubleShiftPlay: LuCirclePlay,
  holdNextTrack: LuSkipForward,
  enterCounter: LuTrophy,
  typingStreak: LuFlame,
  holdEscGame: LuGamepad2,
  doubleEscGame: LuGamepad2,
  autoClicker: LuMousePointerClick,
  rapidFire: LuRepeat,
  gamepadToggle: LuGamepad2,
  fnLock: LuLayers,
  scrollLockGame: LuScroll,
  sparkleSpace: LuSparkles,
  dice: LuDices,
  fireworks: LuPartyPopper,
  deepPress: LuPalette,
  autoLock: LuLock,
}

const CATEGORY_TINT: Record<TemplateCategory, string> = { lights: '#d97706', notify: '#e5484d', productivity: '#3e8ed0', gaming: '#8e4ec6', fun: '#2f9e8f' }

/** The flow of a template as dots in node-category colors: trigger → actions… (sensors after). */
function FlowPreview({ id }: { id: TemplateId }) {
  const nodes = useMemo(() => {
    const r = TEMPLATES[id].build('')
    const live = reachable(r)
    return r.nodes.filter((n) => live.has(n.id)).map((n) => ({ id: n.id, color: CATEGORY_COLORS[nodeType(n.type)?.category ?? 'action'] }))
  }, [id])
  return (
    <HStack gap="1" flexWrap="wrap">
      {nodes.map((n, i) => (
        <HStack key={n.id} gap="1">
          {i > 0 && <Box w="2" h="1px" bg="line.strong" />}
          <Box boxSize="2" rounded="full" style={{ background: n.color }} />
        </HStack>
      ))}
    </HStack>
  )
}

function Card({ icon: Icon, tint, title, text, footer, dashed, onClick }: { icon: IconType; tint: string; title: string; text: string; footer?: ReactNode; dashed?: boolean; onClick: () => void }) {
  return (
    <chakra.button
      type="button"
      onClick={onClick}
      display="flex"
      flexDirection="column"
      alignItems="stretch"
      gap="2"
      p="3.5"
      textAlign="left"
      rounded="lg"
      borderWidth="1px"
      borderStyle={dashed ? 'dashed' : 'solid'}
      borderColor="line.subtle"
      bg="surface.canvas"
      cursor="pointer"
      transitionProperty="border-color, transform, box-shadow"
      transitionDuration="120ms"
      _hover={{ borderColor: 'line.strong', transform: 'translateY(-1px)', boxShadow: 'md' }}
      _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '2px' }}
    >
      <HStack gap="2.5">
        <Box display="grid" placeItems="center" boxSize="8" rounded="md" flexShrink={0} style={{ background: `${tint}26`, color: tint }}>
          <Icon size="16" />
        </Box>
        <Text fontSize="sm" fontWeight="600" color="ink.strong" lineClamp={2} lineHeight="1.25">
          {title}
        </Text>
      </HStack>
      <Text fontSize="xs" color="ink.muted" lineClamp={3} lineHeight="1.45" flex="1">
        {text}
      </Text>
      {footer}
    </chakra.button>
  )
}

const countOf = (c: TemplateCategory | 'all') => (c === 'all' ? TEMPLATE_IDS.length : TEMPLATE_IDS.filter((id) => TEMPLATES[id].category === c).length)

function CategoryChip({ category, on, onClick }: { category: TemplateCategory | 'all'; on: boolean; onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <chakra.button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      display="inline-flex"
      alignItems="center"
      gap="1.5"
      h="7"
      px="3"
      rounded="full"
      fontSize="xs"
      fontWeight="500"
      borderWidth="1px"
      borderColor={on ? 'brand.solid' : 'line.subtle'}
      bg={on ? 'brand.subtle' : 'transparent'}
      color={on ? 'brand.fg' : 'ink.text'}
      cursor="pointer"
      _hover={{ bg: on ? 'brand.subtle' : 'surface.hover' }}
    >
      {category !== 'all' && <Box boxSize="1.5" rounded="full" style={{ background: CATEGORY_TINT[category] }} />}
      {t(`routines.templateCategories.${category}`)}
      <Text as="span" color="ink.faint" fontFamily="mono">
        {countOf(category)}
      </Text>
    </chakra.button>
  )
}

/**
 * Shown for an empty slot: start from scratch or from one of the templates, filtered by category
 * or searched by name.
 */
export function TemplateGallery({ slot, onCreate }: { slot: number; onCreate: (id: TemplateId | null) => void }) {
  const { t } = useTranslation()
  const [category, setCategory] = useState<TemplateCategory | 'all'>('all')
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = TEMPLATE_IDS.filter((id) => {
    if (category !== 'all' && TEMPLATES[id].category !== category) return false
    if (!q) return true
    return `${t(`routines.template.${id}`)} ${t(`routines.template.${id}Hint`)}`.toLowerCase().includes(q)
  })
  const chips: (TemplateCategory | 'all')[] = ['all', ...TEMPLATE_CATEGORIES]
  return (
    // A window over the stage: the header stays put, only the cards scroll.
    <Box position="absolute" inset="0" display="flex" justifyContent="center" p={{ base: '3', md: '5' }}>
      <Flex direction="column" w="full" maxW="6xl" h="full" minH="0" rounded="xl" borderWidth="1px" borderColor="line.subtle" bg="surface.raised" boxShadow="lg" overflow="hidden">
        <Stack gap="3" px={{ base: '4', md: '6' }} pt="5" pb="4" borderBottomWidth="1px" borderColor="line.subtle" flexShrink={0}>
          <Stack gap="1">
            <Text fontSize="xl" fontWeight="600" color="ink.strong" letterSpacing="-0.01em">
              {t('routines.galleryTitle', { n: slot + 1 })}
            </Text>
            <Text fontSize="sm" color="ink.muted" maxW="3xl">
              {t('routines.emptyText')}
            </Text>
          </Stack>
          <HStack gap="2" flexWrap="wrap" justify="space-between">
            <HStack gap="1.5" flexWrap="wrap" role="tablist" aria-label={t('routines.templates')}>
              {chips.map((c) => (
                <CategoryChip key={c} category={c} on={c === category} onClick={() => setCategory(c)} />
              ))}
            </HStack>
            <InputGroup startElement={<LuSearch />} w={{ base: 'full', sm: '64' }}>
              <Input size="sm" placeholder={t('routines.searchTemplates')} aria-label={t('routines.searchTemplates')} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
            </InputGroup>
          </HStack>
        </Stack>
        <Box flex="1" minH="0" overflowY="auto" px={{ base: '4', md: '6' }} py="4">
          <Grid templateColumns="repeat(auto-fill, minmax(230px, 1fr))" gap="3">
            {category === 'all' && !q && <Card icon={LuPlus} tint="#8b8b96" title={t('routines.empty')} text={t('routines.emptyHint')} dashed onClick={() => onCreate(null)} />}
            {shown.map((id) => (
              <Card
                key={id}
                icon={ICONS[id]}
                tint={CATEGORY_TINT[TEMPLATES[id].category]}
                title={t(`routines.template.${id}`)}
                text={t(`routines.template.${id}Hint`)}
                footer={<FlowPreview id={id} />}
                onClick={() => onCreate(id)}
              />
            ))}
          </Grid>
          {shown.length === 0 && (
            <Text fontSize="sm" color="ink.muted">
              {t('palette.noResults', { query: query.trim() })}
            </Text>
          )}
        </Box>
      </Flex>
    </Box>
  )
}
