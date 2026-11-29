import type { ReactNode } from 'react'
import { Grid, HStack, Stack, Text, type GridProps, type StackProps } from '@chakra-ui/react'

/** Settings panel: columns separated by hairlines, stacked on small screens. */
export function Panel({ columns, children, ...rest }: { columns: string; children: ReactNode } & Omit<GridProps, 'columns'>) {
  return (
    <Grid
      templateColumns={{ base: '1fr', lg: columns }}
      borderWidth="1px"
      borderColor="line.subtle"
      rounded="lg"
      bg="surface.raised"
      overflow="hidden"
      css={{
        '& > *': { minW: 0 },
        '& > * + *': { borderTopWidth: { base: '1px', lg: '0' }, borderLeftWidth: { base: '0', lg: '1px' }, borderColor: 'line.subtle' },
      }}
      {...rest}
    >
      {children}
    </Grid>
  )
}

export interface SectionProps extends Omit<StackProps, 'title'> {
  title: ReactNode
  /** Small element right of the title (a counter, a button). */
  aside?: ReactNode
  children: ReactNode
}

/** A panel column. */
export function Section({ title, aside, children, ...rest }: SectionProps) {
  return (
    <Stack gap="3" p="4" {...rest}>
      <HStack justify="space-between" gap="2" minH="6">
        <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
          {title}
        </Text>
        {aside}
      </HStack>
      {children}
    </Stack>
  )
}

/** Help text inside a section. */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <Text fontSize="xs" color="ink.faint" lineHeight="1.45">
      {children}
    </Text>
  )
}
