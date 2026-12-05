import { adminDataExport } from '@/server/admin-files';

// Admin host only (lib/hosts.ts). POST only: each export is logged against the request.
export const POST = adminDataExport;
