import { useMemo, useState } from 'react'
import { Box, Button, HStack, Slider, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuMousePointerClick } from 'react-icons/lu'
import { EMPTY_MOD_TAP, KC_MOD_TAP, KC_TOGGLE_KEY, KEY_LAYOUT, MOD_TAP_TERM_MAX, MOD_TAP_TERM_MIN, modTapSlot, toggleKeySlot, type ModTap } from '@open-air75he/protocol'
import { ADVANCED_TINT, keycodeDisplay } from '../app/keycodeDisplay'
import { KeyboardStage } from '../app/stage'
import { isModifier, keyLabel, restored, useLayerSelection, useLayerSlots, useSaveError, type Entry } from '../app/advancedKeys'
import { AdvancedNav, KeyChip, KeyChips, KeyPalette, LayerSelect, OldFirmware } from '../components/advanced/shared'
import { Hint, Panel, Section } from '../components/common/Panel'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import { Keycap } from '../components/keymap/Keycap'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard, useKeyboardSelect } from '../state/keyboardContext'
import { keyId, type Patch } from '../state/patch'

type Kind = 'modtap' | 'toggle'

/** What a function needs to be edited as a list of keys, each sending one or two keycodes. */
interface Model {
  max: number
  slotOf: (code: number) => number | null
  /** Keycode that puts slot `slot` on a key. */
  code: (slot: number) => number
  /** Sublegend of its keys on the keyboard. */
  tag: string
  /** Keys it sends, by slot: tap and hold for a mod tap, the toggled key for a toggle key. */
  codes: (slot: number) => number[]
  /** Patch that stores `codes` in a slot (`fresh`: a new key, back to the default settings). */
  write: (slot: number, codes: readonly number[], fresh: boolean) => Patch
  /** i18n keys of each code's name. */
  labels: readonly ('modtap.tap' | 'modtap.hold' | 'toggle.key')[]
}

function useModel(kind: Kind): Model {
  const { info, modTaps, toggleKeys } = useKeyboard()
  return useMemo<Model>(() => {
    if (kind === 'modtap') {
      return {
        max: Math.min(info?.modTapSlots ?? 0, modTaps.length),
        slotOf: modTapSlot,
        code: (slot) => KC_MOD_TAP + slot,
        tag: 'MT',
        codes: (slot) => [modTaps[slot]?.tap ?? 0, modTaps[slot]?.hold ?? 0],
        write: (slot, [tap, hold], fresh) => ({ modTaps: new Map([[slot, { ...(fresh ? EMPTY_MOD_TAP : (modTaps[slot] ?? EMPTY_MOD_TAP)), tap, hold }]]) }),
        labels: ['modtap.tap', 'modtap.hold'],
      }
    }
    return {
      max: Math.min(info?.toggleKeySlots ?? 0, toggleKeys.length),
      slotOf: toggleKeySlot,
      code: (slot) => KC_TOGGLE_KEY + slot,
      tag: 'TK',
      codes: (slot) => [toggleKeys[slot] ?? 0],
      write: (slot, [code]) => ({ toggleKeys: new Map([[slot, code]]) }),
      labels: ['toggle.key'],
    }
  }, [kind, info, modTaps, toggleKeys])
}

/** Time after which a mod tap is a hold. */
function TermSlider({ slot }: { slot: number }) {
  const { t } = useTranslation()
  const { modTaps, change } = useKeyboard()
  const fail = useSaveError()
  const m: ModTap = modTaps[slot] ?? EMPTY_MOD_TAP
  return (
    <Stack gap="1.5" flexShrink="0">
      <Slider.Root size="sm" value={[m.term]} min={MOD_TAP_TERM_MIN} max={MOD_TAP_TERM_MAX} step={10} onValueChange={(e) => void change({ modTaps: new Map([[slot, { ...m, term: e.value[0] }]]) }).catch(fail)} colorPalette="brand">
        <HStack justify="space-between" gap="2">
          <Slider.Label color="ink.text" fontWeight="normal" truncate>
            {t('modtap.term')}
          </Slider.Label>
          <Text fontFamily="mono" fontSize="sm" flexShrink="0" color="brand.fg">
            {m.term} ms
          </Text>
        </HStack>
        <Slider.Control>
          <Slider.Track>
            <Slider.Range />
          </Slider.Track>
          <Slider.Thumbs />
        </Slider.Control>
      </Slider.Root>
      <Hint>{t('modtap.termHint')}</Hint>
    </Stack>
  )
}

/** The keys the selected key sends, one row each; a click makes the palette change it. */
function Bindings({ model, codes, selected, onSelect }: { model: Model; codes: readonly number[]; selected: number; onSelect: (i: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  return (
    <Stack gap="2.5">
      {model.labels.map((label, i) => {
        const code = codes[i] ?? 0
        const shown = keycodeDisplay(code, locale, macros)
        return (
          <HStack key={label} gap="3">
            <Keycap
              size={48}
              legend={code ? shown.label : '+'}
              sublegend={isModifier(code) ? (code < 0xe4 ? t('palette.left') : t('palette.right')) : undefined}
              tint={code ? shown.tint : undefined}
              empty={code === 0}
              active={i === selected}
              description={`${t(label)}: ${code ? shown.name : t('advanced.noKey')}`}
              onClick={() => onSelect(i)}
            />
            <Stack gap="0" minW="0">
              <Text fontSize="xs" color="ink.muted">
                {t(label)}
              </Text>
              <Text fontSize="sm" fontWeight="600" color={code ? 'ink.strong' : 'ink.faint'} truncate>
                {code ? shown.name : t('advanced.noKey')}
              </Text>
            </Stack>
          </HStack>
        )
      })}
    </Stack>
  )
}

/** Mod taps or toggle keys of the mode: pick a layer, click a key, choose what it sends. */
function TapKeysPage({ kind }: { kind: Kind }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { info, macros, change } = useKeyboard()
  const model = useModel(kind)
  const { layer, selectLayer, selectedKey, select: selectKey } = useLayerSelection()
  // Which of its keys the palette changes; a new mod tap starts on the hold (the tap is filled in).
  const [binding, setBinding] = useState(0)
  const { entries, used, free, codeAt } = useLayerSlots(layer, model.slotOf, model.max)
  const fail = useSaveError()
  const entry = entries.find((e) => e.key === selectedKey) ?? entries[0]
  const codes = entry ? model.codes(entry.slot) : []
  const last = model.labels.length - 1

  const select = (key: number, b = 0) => {
    selectKey(key)
    setBinding(b)
  }
  const add = (key: number, slot: number) => {
    const fresh = model.labels.map((_, i) => (i === 0 ? codeAt(key) : 0))
    change({ keymap: new Map([[keyId(layer, key), model.code(slot)]]), ...model.write(slot, fresh, true) }).catch(fail)
  }
  const remove = (e: Entry) => {
    change({ keymap: new Map([[keyId(layer, e.key), restored(model.codes(e.slot)[0], layer)]]) }).catch(fail)
  }
  const pick = (code: number) => {
    if (entry) change(model.write(entry.slot, codes.map((c, i) => (i === binding ? code : c)), false)).catch(fail)
  }
  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase !== 'start') return
    if (entries.some((e) => e.key === g.index)) return select(g.index)
    if (free === undefined) return void toaster.create({ type: 'warning', title: t('advanced.full') })
    add(g.index, free)
    select(g.index, codeAt(g.index) ? last : 0)
  }

  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        if (!entries.some((e) => e.key === pos.index)) return { state: 'idle' }
        const selected = pos.index === entry?.key
        return { tint: selected ? undefined : ADVANCED_TINT, state: selected ? 'selected' : 'idle', sublegend: model.tag }
      }),
    [entries, entry, model.tag],
  )

  if (info && model.max === 0) return <OldFirmware ariaLabel={t(`${kind}.keyboardAria`)} />

  const summary = (slot: number) =>
    model
      .codes(slot)
      .filter((c) => c !== 0)
      .map((c) => keycodeDisplay(c, locale, macros).label)
      .join(' / ')
  const code = codes[binding] ?? 0

  return (
    <>
      <KeyboardStage ariaLabel={t(`${kind}.keyboardAria`)} visuals={visuals} onKeyGesture={onKeyGesture} />
      <AdvancedNav />
      <Panel columns="minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.5fr)" flex="1" minH="0">
        <Section
          title={t(`${kind}.title`)}
          minH="0"
          aside={
            <Text fontSize="xs" fontFamily="mono" color="ink.faint">
              {t('advanced.of', { count: used, max: model.max })}
            </Text>
          }
        >
          <LayerSelect layer={layer} onChange={selectLayer} />
          {entries.length > 0 && (
            <KeyChips>
              {entries.map((e) => (
                <KeyChip
                  key={e.key}
                  name={keyLabel(e.key)}
                  summary={summary(e.slot)}
                  selected={e.key === entry?.key}
                  removeLabel={t('advanced.remove', { key: keyLabel(e.key) })}
                  onSelect={() => select(e.key)}
                  onRemove={() => remove(e)}
                />
              ))}
            </KeyChips>
          )}
          <HStack gap="2.5" align="flex-start" color={entry ? 'ink.faint' : 'brand.fg'} fontSize="xs" flexShrink="0">
            <Box pt="0.5" flexShrink="0">
              <LuMousePointerClick />
            </Box>
            <Text lineHeight="1.4">{free === undefined ? t('advanced.full') : t(`${kind}.addHint`)}</Text>
          </HStack>
        </Section>
        {entry ? (
          <Section title={t(`${kind}.editorTitle`, { key: keyLabel(entry.key) })}>
            <Bindings model={model} codes={codes} selected={binding} onSelect={setBinding} />
            {kind === 'modtap' ? <TermSlider slot={entry.slot} /> : <Hint>{t('toggle.keyHint')}</Hint>}
          </Section>
        ) : (
          <Section title={t(`${kind}.introTitle`)}>
            <Text fontSize="sm" color="ink.text" lineHeight="1.5">
              {t(`${kind}.introText`)}
            </Text>
            <Hint>{t('advanced.perLayer')}</Hint>
          </Section>
        )}
        <Section
          title={t(model.labels[Math.min(binding, last)])}
          minH="0"
          aside={
            code !== 0 && (
              <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => pick(0)}>
                {t('advanced.clearKey')}
              </Button>
            )
          }
        >
          <KeyPalette current={code} disabled={!entry} onPick={pick} />
        </Section>
      </Panel>
    </>
  )
}

export function ModTapPage() {
  return <TapKeysPage kind="modtap" />
}

export function ToggleKeyPage() {
  return <TapKeysPage kind="toggle" />
}
