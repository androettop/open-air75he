import { KEY_LAYOUT, type KeyPosition } from '@open-air75he/protocol'

/** Layout key for each `KeyboardEvent.code` (the Fn key never reaches the browser). */
const CODE_KEY: Record<string, string> = {
  Escape: 'Esc', PrintScreen: 'PrintScreen', Insert: 'Insert', Delete: 'Delete', Backquote: '`', Minus: '-', Equal: '=',
  Backspace: 'Backspace', PageUp: 'PageUp', Tab: 'Tab', BracketLeft: '[', BracketRight: ']', Backslash: '\\', PageDown: 'PageDown',
  CapsLock: 'CapsLock', Semicolon: ';', Quote: "'", Enter: 'Enter', NumpadEnter: 'Enter', Home: 'Home', ShiftLeft: 'Left Shift',
  Comma: ',', Period: '.', Slash: '/', ShiftRight: 'Right Shift', ArrowUp: 'Up Arrow', End: 'End', ControlLeft: 'Left Ctrl',
  MetaLeft: 'Left Win', AltLeft: 'Left Alt', Space: 'Space', AltRight: 'Right Alt', ControlRight: 'Right Ctrl',
  ArrowLeft: 'Left Arrow', ArrowDown: 'Down Arrow', ArrowRight: 'Right Arrow',
}
for (let i = 1; i <= 12; i++) CODE_KEY[`F${i}`] = `F${i}`
for (let i = 0; i <= 9; i++) CODE_KEY[`Digit${i}`] = `${i}`
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') CODE_KEY[`Key${c}`] = c

const KEY_INDEX = new Map(KEY_LAYOUT.map((p) => [p.name, p.index]))

/** The Air75 HE key a computer key (`KeyboardEvent.code`) stands for, if any. */
export function keyOf(code: string): KeyPosition | undefined {
  const name = CODE_KEY[code]
  return name === undefined ? undefined : KEY_LAYOUT[KEY_INDEX.get(name) ?? -1]
}
