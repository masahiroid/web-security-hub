'use strict';
import { api } from '../api.js'; import { $ } from '../dom.js'; import { escapeHtml, renderFindings } from './renderFindings.js';
import { t } from '../i18n.js';
const REPORT_LINKS = [['html', 'HTML'], ['markdown', 'Markdown'], ['json', 'JSON'], ['sarif', 'SARIF']];
function renderReportLinks(report) { if (!report?.urls) return ''; const links = REPORT_LINKS.map(([key, label]) => `<a href="${escapeHtml(report.urls[key])}" target="_blank" rel="noopener">${label}</a>`).join(' · '); return `<p class="hint"><strong>${t('label.staticReports')}:</strong> ${links}</p>`; }
function appLine(app) { return [app?.name, app?.bundleId, app?.version && `${app.version}${app.build ? ` (${app.build})` : ''}`, app?.minimumOS && `iOS ${app.minimumOS}+`].filter(Boolean).join(' · '); }
export function wireIpaScan() {
  $('runIpa').addEventListener('click', async () => {
    const status = $('ipaStatus'); const result = $('ipaResult'); const button = $('runIpa');
    status.textContent = t('status.analyzing'); result.innerHTML = ''; button.disabled = true;
    try {
      const data = await api('/security/ipa-scan', { method: 'POST', body: JSON.stringify({ ipaPath: $('ipaPath').value.trim() }) });
      status.textContent = `${t('status.complete')}: ${data.filesInspected} / ${data.filesInArchive} files`;
      result.innerHTML = `<p><strong>${escapeHtml(t('ipa.app'))}:</strong> ${escapeHtml(appLine(data.app))}</p>` + renderFindings(data, `${data.ipa} · ${data.generatedAt}`) + renderReportLinks(data.report);
    } catch (error) { status.textContent = t('status.error', { message: error.message }); }
    finally { button.disabled = false; }
  });
}
