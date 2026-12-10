import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewLocalFile } from '../../core/file-preview.js';
import { EXT_ID_ATTR, EXT_ROOT_ATTR, loadExtensionRegistry, ZEROG_PUBLIC_THEME_VARS } from '../../shared/extensions.js';
import { HttpError } from '../http.js';
import { json } from '../route-util.js';
import type { RouteContext } from './types.js';

/** File previews and the extension registry. */
export function registerExtensionRoutes({ deps, routes }: RouteContext): void {
  routes.set('GET /api/preview', async ({ url }) => {
    const path = (url.searchParams.get('path') ?? '').trim();
    if (!path) throw new HttpError(400, 'path is required', 'bad_param');
    try {
      return json(await previewLocalFile(path));
    } catch (error) {
      throw new HttpError(400, (error as Error).message, 'preview_failed');
    }
  });

  routes.set('GET /api/extensions/registry', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      join(deps.paths.dataDir, 'extensions-registry.json'),
      // Built, this code is server.mjs in sidecars/hub/app/<version>/.
      join(here, '..', '..', '..', '..', 'plugins', 'registry.json'),
      join(here, '..', '..', 'plugins', 'registry.json'),
      // From the sources: src/server/routes/.
      join(here, '..', '..', '..', 'plugins', 'registry.json'),
      join(process.cwd(), 'plugins', 'registry.json'),
    ];
    for (const file of candidates) {
      try {
        return json(await loadExtensionRegistry(file));
      } catch {
        // try next
      }
    }
    return json({
      schemaVersion: 1,
      updatedAt: new Date().toISOString().slice(0, 10),
      specDoc: 'docs/EXTENSIONS.md',
      conventions: {
        rootAttribute: EXT_ROOT_ATTR,
        idAttribute: EXT_ID_ATTR,
        cssPrefixPattern: 'zgx-<extension-id>-*',
        themeVars: [...ZEROG_PUBLIC_THEME_VARS],
      },
      extensions: [],
    });
  });
}
