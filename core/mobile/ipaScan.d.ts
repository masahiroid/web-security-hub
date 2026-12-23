export const REPORT_ROOT: string;
export const IPA_REPORT_FILES: Readonly<Record<'json' | 'markdown' | 'html' | 'sarif', string>>;
export function scanIpaFile(ipaPath: string, now?: Date): Record<string, unknown>;
