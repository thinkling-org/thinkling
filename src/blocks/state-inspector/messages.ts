import { createTranslator } from '../../lib/i18n.ts'
import de from './locales/de.ts'
import es from './locales/es.ts'
import fr from './locales/fr.ts'
import it from './locales/it.ts'
import ja from './locales/ja.ts'
import ko from './locales/ko.ts'
import pl from './locales/pl.ts'
import pt from './locales/pt.ts'
import ru from './locales/ru.ts'
import uk from './locales/uk.ts'
import zh from './locales/zh.ts'

/** This block's translations, also handed to the host for ctx.t. */
export const catalogs = { de, es, fr, it, ja, ko, pl, pt, ru, uk, zh }

/** Translates this block's own messages. */
export const t = createTranslator(catalogs)
