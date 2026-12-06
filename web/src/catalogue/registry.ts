import { foundations } from './foundations'
import type { CatalogueSection } from './kit'
import { m2a } from './sections-m2a'
import { m2b } from './sections-m2b'

export const SECTIONS: CatalogueSection[] = [...foundations, ...m2a, ...m2b]
