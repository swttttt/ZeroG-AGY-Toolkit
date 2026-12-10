import { z } from 'zod';
import { HttpError } from '../http.js';
import { json, parseBody, settingsFile, settingsPullReply, updateSettings } from '../route-util.js';
import { checkShareFolder, ShareError, type UsageShare } from '../usage-share.js';
import type { RouteContext } from './types.js';

/** "" stops sharing. */
const FolderBody = z.object({ dir: z.string().max(1000) });
const PullBody = z.object({ apply: z.boolean().optional(), expect: z.string().optional() });

/** A problem with the shared folder or its files is the user's to fix: 400 with its own code. */
async function shareStep<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof ShareError) throw new HttpError(400, error.message, `share_${error.code}`);
    throw error;
  }
}

/** Multi-device usage and settings through a shared folder. */
export function registerShareRoutes({ deps, routes }: RouteContext, share: UsageShare): void {
  const { settings } = deps;

  routes.set('GET /api/share', async () => json(await share.status()));

  /** Picks (or, with "", stops using) the shared folder; a folder ZeroG cannot write in is refused. */
  routes.set('POST /api/share/folder', async ({ body }) => {
    const dir = parseBody(FolderBody, await body(), 'bad_param').dir.trim();
    if (dir) await shareStep(() => checkShareFolder(dir));
    // The usage views read the new folder from here on: the folder is part of what their reading depends on.
    await updateSettings(settings, { shareDir: dir });
    if (dir) await share.writeNow().catch(() => {});
    return json(await share.status());
  });

  routes.set('POST /api/share/write', async () => {
    await share.writeNow().catch(() => {});
    return json(await share.status());
  });

  /** Stops sharing and removes only this computer's own file; the other computers' files are theirs. */
  routes.set('POST /api/share/remove', async () => {
    const removed = await share.removeOwn();
    await updateSettings(settings, { shareDir: '' });
    return json({ removed, status: await share.status() });
  });

  /** Cross-device settings sync via the shared folder (never includes local paths or proxy credentials). */
  routes.set('POST /api/share/settings/push', async () => json({ ok: true, ...(await shareStep(() => share.pushSettings(deps.version))) }));

  /** Without apply: what the shared file would change, and its digest. With apply and that digest: takes it. */
  routes.set('POST /api/share/settings/pull', async ({ body }) => {
    const input = parseBody(PullBody, await body(), 'bad_param');
    return json(await settingsFile(() => shareStep(async () => settingsPullReply(settings, await share.readSharedSettings(), input))));
  });
}
