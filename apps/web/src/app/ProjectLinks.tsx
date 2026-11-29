import { HStack, IconButton, Link } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { SiGithub, SiKofi } from 'react-icons/si'
import { Tooltip } from '../components/ui/tooltip'

const GITHUB_URL = 'https://github.com/androettop/open-air75he'
const KOFI_URL = 'https://ko-fi.com/androettop'

/** Project links for the landing page: small icon + label, discreet. */
export function ProjectLinks() {
  const { t } = useTranslation()
  return (
    <HStack gap="4" fontSize="sm">
      <Link href={GITHUB_URL} target="_blank" rel="noreferrer" color="ink.muted" _hover={{ color: 'ink.strong' }} title={t('links.github')}>
        <SiGithub /> GitHub
      </Link>
      <Link href={KOFI_URL} target="_blank" rel="noreferrer" color="ink.muted" _hover={{ color: 'ink.strong' }}>
        <SiKofi /> {t('links.kofi')}
      </Link>
    </HStack>
  )
}

/** The same links as icon buttons with tooltips (app header). */
export function ProjectLinkButtons() {
  const { t } = useTranslation()
  const links = [
    { href: GITHUB_URL, label: t('links.github'), icon: <SiGithub /> },
    { href: KOFI_URL, label: t('links.kofi'), icon: <SiKofi /> },
  ]
  return (
    <>
      {links.map((l) => (
        <Tooltip key={l.href} content={l.label}>
          <IconButton asChild variant="ghost" size="sm" color="ink.muted" aria-label={l.label} css={{ _icon: { width: '4.5', height: '4.5' } }}>
            <a href={l.href} target="_blank" rel="noreferrer">
              {l.icon}
            </a>
          </IconButton>
        </Tooltip>
      ))}
    </>
  )
}
