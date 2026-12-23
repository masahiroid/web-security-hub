import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { IPA_REPORT_FILES, REPORT_ROOT, scanIpaFile } from '../../../core/mobile/ipaScan';
import { HTTP_STATUS } from '../config';
import { bodyOf, messageOf, param } from '../lib/http';
import { resolveInside } from '../lib/fileScope';
import { apiRateLimit } from '../lib/rateLimit';

const RUN_ID = /^ipa-[0-9]{14}(?:-[0-9]+)?$/;
const REPORT_FILES: ReadonlySet<string> = new Set(Object.values(IPA_REPORT_FILES));

/** iOS app (IPA) static inspection and its saved reports. Reads only the file the user names; nothing is sent anywhere. */
export function createIpaReportsRoutes(): express.Router {
  const router = express.Router();
  router.use(apiRateLimit());
  router.post('/security/ipa-scan', (request, response) => {
    try {
      const ipaPath = bodyOf(request).ipaPath;
      if (typeof ipaPath !== 'string' || !ipaPath.trim()) throw new Error('IPA ファイルの絶対パスを指定してください');
      response.json(scanIpaFile(ipaPath.trim()));
    } catch (error: unknown) { response.status(HTTP_STATUS.badRequest).json({ error: messageOf(error) }); }
  });
  router.get('/security/ipa-scans/:runId/:file', (request, response) => {
    const runId = param(request, 'runId');
    const file = param(request, 'file');
    if (!RUN_ID.test(runId) || !REPORT_FILES.has(file)) return void response.status(HTTP_STATUS.badRequest).json({ error: 'invalid report path' });
    const target = resolveInside(REPORT_ROOT, path.join(runId, file));
    if (!target || !fs.existsSync(target)) return void response.status(HTTP_STATUS.notFound).json({ error: 'report not found' });
    response.sendFile(path.relative(REPORT_ROOT, target), { root: REPORT_ROOT });
  });
  return router;
}
