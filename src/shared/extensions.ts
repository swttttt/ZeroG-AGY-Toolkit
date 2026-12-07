import { readFile } from 'node:fs/promises';
import { z } from 'zod';

/**
 * Third-party companion extension contract & plugin registry schema.
 * See docs/EXTENSIONS.md for naming conventions, injection node rules,
 * reusable CSS variables, and conflict-free coexistence guarantees.
 */

export const EXT_ROOT_ATTR = 'data-zg-ext-root';
export const EXT_ID_ATTR = 'data-zg-ext';
export const EXT_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,39}$/;

/** Reusable CSS custom properties exported on :root by ZeroG's window runtime. */
export const ZEROG_PUBLIC_THEME_VARS = [
  '--zg-surface',
  '--zg-surface-2',
  '--zg-fg',
  '--zg-muted',
  '--zg-border',
  '--zg-accent',
  '--zg-ok',
  '--zg-warn',
  '--zg-bad',
  '--zg-radius',
] as const;

export const ExtensionEntrySchema = z.object({
  id: z.string().regex(EXT_ID_REGEX, 'Extension id must be 2–40 lowercase letters, digits or hyphens'),
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(300),
  author: z.string().min(1).max(80),
  repository: z.string().url(),
  version: z.string().min(1).max(32),
  minZerogVersion: z.string().min(1).max(32),
  capabilities: z.array(z.enum(['window-ui', 'theme', 'mcp', 'cli', 'telemetry'])).min(1),
  rootAttr: z.literal(EXT_ROOT_ATTR).default(EXT_ROOT_ATTR),
  cssPrefix: z.string().regex(/^zgx-[a-z0-9-]+-$/, 'CSS prefix must follow zgx-<id>-'),
  verified: z.boolean().default(false),
});

export const ExtensionRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  updatedAt: z.string(),
  specDoc: z.string(),
  conventions: z.object({
    rootAttribute: z.literal(EXT_ROOT_ATTR),
    idAttribute: z.literal(EXT_ID_ATTR),
    cssPrefixPattern: z.string(),
    themeVars: z.array(z.string()),
  }),
  extensions: z.array(ExtensionEntrySchema),
});

export type ExtensionEntry = z.infer<typeof ExtensionEntrySchema>;
export type ExtensionRegistry = z.infer<typeof ExtensionRegistrySchema>;

export async function loadExtensionRegistry(filePath: string): Promise<ExtensionRegistry> {
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
  return ExtensionRegistrySchema.parse(raw);
}
