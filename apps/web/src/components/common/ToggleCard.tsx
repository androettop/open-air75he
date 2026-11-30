import type { ReactNode } from 'react'
import { Box, HStack, Stack, Switch, Text } from '@chakra-ui/react'

export interface ToggleCardProps {
  icon: ReactNode
  title: string
  /** Line under the title (what the current state means). */
  status: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

/** A setting that is on or off: icon, title, current meaning and a switch. Highlighted when on. */
export function ToggleCard({ icon, title, status, checked, disabled, onChange }: ToggleCardProps) {
  return (
    <HStack
      gap="3"
      p="3"
      rounded="md"
      borderWidth="1px"
      borderColor={checked ? 'brand.solid' : 'line.subtle'}
      opacity={disabled ? 0.5 : 1}
      transitionProperty="border-color"
      transitionDuration="120ms"
    >
      <Box display="grid" placeItems="center" boxSize="9" rounded="md" borderWidth="1px" borderColor="line.subtle" color={checked ? 'brand.fg' : 'ink.muted'} flexShrink="0" fontSize="lg">
        {icon}
      </Box>
      <Stack gap="0" flex="1" minW="0">
        <Text fontSize="sm" fontWeight="600" color="ink.strong">
          {title}
        </Text>
        <Text fontSize="xs" color={checked ? 'brand.fg' : 'ink.faint'} lineClamp={2}>
          {status}
        </Text>
      </Stack>
      <Switch.Root checked={checked} disabled={disabled} onCheckedChange={(e) => onChange(e.checked)} colorPalette="brand">
        <Switch.HiddenInput />
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Switch.Label srOnly>{title}</Switch.Label>
      </Switch.Root>
    </HStack>
  )
}
