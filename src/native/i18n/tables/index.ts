// The language tables besides Chinese, one per language in NATIVE_TRANSLATION_LOCALES.
// Written by `pnpm i18n:native merge`.
import type { Locale } from '../../../shared/api.js';
import type { NativeTable } from '../table.js';
import { table as ja } from './ja.js';
import { table as ko } from './ko.js';
import { table as es } from './es.js';
import { table as fr } from './fr.js';
import { table as de } from './de.js';
import { table as ptBR } from './pt-BR.js';
import { table as ru } from './ru.js';
import { table as vi } from './vi.js';
import { table as tr } from './tr.js';
import { table as th } from './th.js';

export const NATIVE_TABLES: Partial<Record<Locale, () => NativeTable>> = { ja, ko, es, fr, de, 'pt-BR': ptBR, ru, vi, tr, th };
