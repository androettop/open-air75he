"use client"

import {
  Toaster as ChakraToaster,
  Portal,
  Spinner,
  Stack,
  Toast,
} from "@chakra-ui/react"
import { toaster } from "./toaster-store"


// Neutral surface for every toast type; only the indicator icon carries the type's colour.
const NEUTRAL = {
  "&, &[data-type]": {
    bg: "bg.panel",
    color: "fg",
    borderWidth: "1px",
    borderColor: "border",
    "--toast-trigger-bg": "colors.bg.muted",
  },
}

const INDICATOR: Record<string, string> = {
  success: "green.fg",
  error: "red.fg",
  warning: "orange.fg",
  info: "brand.fg",
}

export const Toaster = () => {
  return (
    <Portal>
      <ChakraToaster toaster={toaster} insetInline={{ mdDown: "4" }}>
        {(toast) => (
          <Toast.Root width={{ md: "sm" }} css={NEUTRAL}>
            {toast.type === "loading" ? (
              <Spinner size="sm" color="blue.solid" />
            ) : (
              <Toast.Indicator color={INDICATOR[toast.type ?? "info"] ?? "fg.muted"} />
            )}
            <Stack gap="1" flex="1" maxWidth="100%">
              {toast.title && <Toast.Title>{toast.title}</Toast.Title>}
              {toast.description && (
                <Toast.Description>{toast.description}</Toast.Description>
              )}
            </Stack>
            {toast.action && (
              <Toast.ActionTrigger>{toast.action.label}</Toast.ActionTrigger>
            )}
            {toast.closable && <Toast.CloseTrigger />}
          </Toast.Root>
        )}
      </ChakraToaster>
    </Portal>
  )
}
