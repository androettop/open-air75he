import { Badge, HStack, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { HScroll } from '../components/common/HScroll'
import { useKeyboardSelect } from '../state/keyboardContext'
import { ROUTES, routeHref, type RouteId } from './routes'

/** Section tabs below the keyboard. */
export function SectionTabs({ route }: { route: RouteId }) {
  const { t } = useTranslation()
  const custom = useKeyboardSelect((k) => k.kind === 'custom' && !k.outdated)
  return (
    <HScroll active={route} fade="surface.canvas" fill>
    <HStack as="nav" aria-label={t('sidebar.sections')} gap="1" h="full" w="max-content" minW="full" justify="center" px={{ base: "4", md: "6" }}>
      {ROUTES.map((r) => {
        const active = r.id === route
        const disabled = (r.needsCustom && !custom) || r.soon === true
        const Icon = r.icon
        return (
          <chakra.a
            key={r.id}
            href={disabled ? undefined : routeHref(r.id)}
            aria-current={active ? 'page' : undefined}
            aria-disabled={disabled || undefined}
            title={r.soon ? t('routes.soon') : undefined}
            display="flex"
            alignItems="center"
            gap="2"
            flexShrink="0"
            px="3.5"
            h="full"
            fontSize="sm"
            fontWeight="500"
            whiteSpace="nowrap"
            color={active ? 'ink.strong' : 'ink.muted'}
            borderBottomWidth="2px"
            borderColor={active ? 'brand.solid' : 'transparent'}
            opacity={disabled ? (r.soon ? 0.6 : 0.4) : 1}
            cursor={disabled ? 'not-allowed' : 'pointer'}
            _hover={disabled ? undefined : { color: 'ink.strong' }}
            css={{ '& svg': { boxSize: '4' } }}
          >
            <Icon />
            {t(`routes.${r.id}.label`)}
            {r.soon && (
              <Badge size="xs" variant="outline" colorPalette="gray">
                {t('routes.soonBadge')}
              </Badge>
            )}
          </chakra.a>
        )
      })}
    </HStack>
    </HScroll>
  )
}
