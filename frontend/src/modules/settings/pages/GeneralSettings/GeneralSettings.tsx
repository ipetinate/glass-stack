import { useLocale } from '@/core/stores/locale'
import { SettingsSection } from '@/modules/settings/components/SettingsSection/SettingsSection'

export function GeneralSettings() {
  const locale = useLocale(state => state.locale)
  return (
    <div>
      <SettingsSection title="Language">
        <select className="rounded-lg border p-2" aria-label="Language" value={locale}
          onChange={event => useLocale.setState({ locale: event.target.value as typeof locale })}>
          <option value="en-US">English (United States)</option>
          <option value="pt-BR">Português do Brasil</option>
          <option value="fr">Français</option>
          <option value="de">Deutsch</option>
        </select>
      </SettingsSection>
    </div>
  )
}
