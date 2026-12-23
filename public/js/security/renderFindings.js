import { t } from '../i18n.js';
import { renderSastMetadata, findingText } from '../../generated/security/sastMetadata.js';
export function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}
function link(url, text) { return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : escapeHtml(text); }
/** Mobile findings cite their MASVS control first; web findings cite OWASP Top 10. */
function renderReference(finding) {
  const owasp = finding.owasp || {};
  if (finding.masvs?.id) return `${link(finding.masvs.url, finding.masvs.id)}<br><span class="hint">${escapeHtml(owasp.id ?? '')} ${escapeHtml(owasp.name ?? '')}</span>`;
  return `${link(owasp.url, owasp.id ?? '')}<br><span class="hint">${escapeHtml(owasp.name ?? '')}</span>`;
}
function renderFinding(finding, columnCount) {
  const row = `<tr><td><span class="severity ${escapeHtml(finding.severity)}">${escapeHtml(finding.severity)}</span></td><td>${escapeHtml(findingText(finding, 'title', t))}</td><td>${renderReference(finding)}</td><td><code>${escapeHtml(finding.location)}</code></td><td>${escapeHtml(findingText(finding, 'evidence', t))}<br><span class="hint">${t('findings.fix')}: ${escapeHtml(findingText(finding, 'remediation', t))}</span></td></tr>`;
  const metadata = renderSastMetadata(finding, document.documentElement.lang);
  return row + (metadata ? `<tr class="sast-meta-row"><td colspan="${columnCount}">${metadata}</td></tr>` : '');
}
export function renderFindings(result, details) {
  const summary = Object.entries(result.summary).filter(([, count]) => count).map(([severity, count]) => `<span class="severity ${escapeHtml(severity)}">${escapeHtml(severity)} ${count}</span>`).join(' ');
  const columns = [t('findings.severity'), t('findings.title'), result.findings.some(finding => finding.masvs?.id) ? 'MASVS / OWASP' : 'OWASP', t('findings.location'), t('findings.evidence')];
  const rows = result.findings.map(finding => renderFinding(finding, columns.length)).join('');
  const heading = `<div class="scan-summary"><strong>${t('findings.count', { count: result.findings.length })}</strong>${summary}<span class="hint">${escapeHtml(details)}</span></div>`;
  return heading + (result.findings.length ? `<table class="findings"><thead><tr>${columns.map(label => `<th>${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>` : `<p class="result-ok">${t('findings.none')}</p>`);
}
