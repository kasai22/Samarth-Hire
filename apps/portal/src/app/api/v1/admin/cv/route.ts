import { adminCvDownload } from '@/server/admin-files';

// Admin host only (lib/hosts.ts). POST only: every CV access is reasoned and logged.
export const POST = adminCvDownload;
