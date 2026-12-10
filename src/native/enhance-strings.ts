import type { Locale } from '../shared/api.js';
import { ar } from './strings/ar.js';
import { cs } from './strings/cs.js';
import { de } from './strings/de.js';
import { en } from './strings/en.js';
import { es } from './strings/es.js';
import { fr } from './strings/fr.js';
import { id } from './strings/id.js';
import { it } from './strings/it.js';
import { ja } from './strings/ja.js';
import { ko } from './strings/ko.js';
import { pl } from './strings/pl.js';
import { ptBR } from './strings/pt-BR.js';
import { ru } from './strings/ru.js';
import { th } from './strings/th.js';
import { tr } from './strings/tr.js';
import { vi } from './strings/vi.js';
import { zhCN } from './strings/zh-CN.js';
import { zhTW } from './strings/zh-TW.js';

/**
 * Text for the components ZeroG adds to Antigravity's window, in every UI
 * language, one file per language under ./strings. Kept apart from the ZeroG UI dictionaries so
 * the sidecar bundle carries only these. 简体中文 is the base: every locale must have its keys
 * (checked by tests/enhance.test.ts).
 */
export type EnhanceKey = keyof typeof zhCN;
export type Strings = Record<EnhanceKey, string>;

export const ENHANCE_STRINGS: Record<Locale, Strings> = { 'zh-CN': zhCN, 'zh-TW': zhTW, en, ja, ko, es, fr, de, 'pt-BR': ptBR, ru, it, vi, tr, pl, cs, ar, id, th };
