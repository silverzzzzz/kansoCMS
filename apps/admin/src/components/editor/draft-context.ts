import { createContext } from 'react'

/**
 * What a block in the body editor needs from the rest of the unsaved page to
 * preview it: the title and the page CSS. Provided by ContentForm.
 */
export const DraftContext = createContext<{ title: string; customCss: string | null } | null>(null)
