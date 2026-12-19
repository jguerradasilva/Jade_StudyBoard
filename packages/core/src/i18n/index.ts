import { coreEn, type CoreMessages } from './core-en';
import { corePtBR } from './core-pt-BR';
import { pick, type Locale } from './locale';

export * from './locale';
export type { CoreMessages } from './core-en';

const CORE: Record<Locale, CoreMessages> = { en: coreEn, 'pt-BR': corePtBR };

/** The core texts in the active language. */
export function coreMessages(): CoreMessages {
  return pick(CORE);
}
