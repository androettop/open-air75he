import { Box, HStack, Progress, Text, Wrap } from '@chakra-ui/react'
import type { KeyPosition } from '@open-air75he/protocol'
import { keyName } from '../../app/keys'
import { useLocale } from '../../i18n'

/** "N / total" keys done (tested, measured…) with a thin bar. */
export function KeyProgress({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <Progress.Root value={total > 0 ? (value / total) * 100 : 0} colorPalette="teal" size="xs">
      <HStack justify="space-between" align="baseline" mb="1.5">
        <Progress.Label color="ink.muted" fontWeight="normal" fontSize="sm">
          {label}
        </Progress.Label>
        <Text fontFamily="mono" color="ink.strong">
          <Text as="span" fontSize="xl" fontWeight="600">
            {value}
          </Text>
          <Text as="span" fontSize="sm" color="ink.muted">
            {' '}
            / {total}
          </Text>
        </Text>
      </HStack>
      <Progress.Track rounded="full">
        <Progress.Range />
      </Progress.Track>
    </Progress.Root>
  )
}

/** Key names as small chips (e.g. the keys still left to test). */
export function KeyChips({ keys }: { keys: readonly KeyPosition[] }) {
  const locale = useLocale()
  return (
    <Wrap gap="1.5">
      {keys.map((k) => (
        <Box key={k.index} px="1.5" py="0.5" rounded="sm" borderWidth="1px" borderColor="line.subtle" fontSize="xs" color="ink.text">
          {keyName(k.name, locale)}
        </Box>
      ))}
    </Wrap>
  )
}
