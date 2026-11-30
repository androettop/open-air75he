import { createContext } from 'react'
import type { FormatCtx } from './format'

/** Labels for the node cards (stable per language and macro / routine names). */
export const FormatContext = createContext<FormatCtx | null>(null)

/** The routine variables' live values (V1–V8), polled from the keyboard; null when unknown. */
export const LiveVarsContext = createContext<readonly number[] | null>(null)

/** Live values of the routine's sensor nodes, by node id (only while it is stored as shown). */
export const LiveSensorsContext = createContext<ReadonlyMap<string, number> | null>(null)
