import { createContext } from 'react'
import type { FormatCtx } from './format'

/** Labels for the node cards (stable per language and macro / routine names). */
export const FormatContext = createContext<FormatCtx | null>(null)
