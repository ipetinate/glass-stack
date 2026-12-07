import { create } from 'zustand'
import type { SetupPreferences } from '@/modules/auth/api/auth'

export const useLocale = create<{ locale: SetupPreferences['locale'] }>(() => ({ locale: 'en-US' }))
useLocale.subscribe(({ locale }) => { document.documentElement.lang = locale })
