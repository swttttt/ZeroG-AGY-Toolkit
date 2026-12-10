import { z } from 'zod';
import { FontCatalog } from '../fonts.js';
import { refreshFx } from '../fx.js';
import { HttpError } from '../http.js';
import { json, parseBody, settingsFile, updateSettings } from '../route-util.js';
import { redactChangeResult, redactSettings, restoreSecrets } from '../secrets.js';
import { exportSettings, planImport, SettingsFileError } from '../store/settings.js';
import type { RouteContext } from './types.js';

/** A settings change: any object; the settings check every field themselves (and answer 400). */
const SettingsBody = z.record(z.string(), z.unknown());
/** `file` is checked by the import itself, which says what is wrong with it. */
const ImportBody = z.object({ file: z.unknown().optional(), apply: z.boolean().optional() });
const ResetBody = z.object({ apply: z.boolean().optional() });
const RestoreBody = z.object({ id: z.string() });

/** Settings, their files and backups, and what the settings page reads besides (fonts, exchange rates). */
export function registerSettingsRoutes({ deps, routes }: RouteContext): void {
  const { settings, log } = deps;

  routes.set('GET /api/settings', async () => json(redactSettings(settings.get())));

  routes.set('POST /api/settings', async ({ body }) => {
    const patch = parseBody(SettingsBody, await body(), 'invalid_settings');
    return json(redactSettings(await updateSettings(settings, restoreSecrets(patch, settings.get()))));
  });

  // Installed fonts for the font picker: read from the font files on this computer, never sent anywhere.
  const fonts = deps.fonts ?? new FontCatalog();
  routes.set('GET /api/fonts', async ({ url }) => {
    const { result, fresh } = await fonts.list(url.searchParams.get('refresh') === '1');
    if (fresh) log.info('fonts', `read ${result.files} font files in ${result.ms} ms: ${result.fonts.length} families, ${result.skipped} skipped`);
    return json(result);
  });

  routes.set('POST /api/fx/refresh', async () => {
    try {
      return json(await refreshFx(settings));
    } catch (error) {
      log.warn('fx', `rate refresh failed: ${(error as Error).message}`);
      throw new HttpError(502, `Could not fetch exchange rates: ${(error as Error).message}`.slice(0, 300), 'fx_unavailable');
    }
  });

  // Settings files: everything but this computer's own settings; a copy is kept before anything is replaced.
  routes.set('GET /api/settings/export', async () => {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `zerog-settings-${day}.json`, data: JSON.stringify(exportSettings(settings.get(), deps.version), null, 2) };
  });

  /** Without apply: what the file would change. With apply: takes it, after a copy of the current settings. */
  routes.set('POST /api/settings/import', async ({ body }) => {
    const input = parseBody(ImportBody, await body(), 'bad_param');
    return settingsFile(async () => {
      if (input.apply !== true) {
        const { patch: _patch, ...preview } = planImport(input.file, settings.get());
        return json(preview);
      }
      const result = await settings.import(input.file);
      log.info('settings', `imported a settings file: ${result.changed.length} changed, ${result.skipped.length} skipped`);
      return json(redactChangeResult(result));
    });
  });

  /** Without apply: which settings a reset would change. */
  routes.set('POST /api/settings/reset', async ({ body }) => {
    const input = parseBody(ResetBody, await body(), 'bad_param');
    if (input.apply !== true) return json({ changed: settings.resetPlan(), skipped: [] });
    const result = await settings.reset();
    log.info('settings', `reset to defaults: ${result.changed.length} changed`);
    return json(redactChangeResult(result));
  });

  routes.set('GET /api/settings/backups', async () => json({ backups: await settings.backups() }));

  routes.set('POST /api/settings/restore', async ({ body }) => {
    const { id } = parseBody(RestoreBody, await body(), 'bad_param');
    try {
      const result = await settings.restore(id);
      log.info('settings', `restored the copy from ${id}: ${result.changed.length} changed`);
      return json(redactChangeResult(result));
    } catch (error) {
      // Here a bad file is a backup that is not there.
      if (error instanceof SettingsFileError) throw new HttpError(404, error.message, 'no_backup');
      throw error;
    }
  });
}
