import { downloadCv } from '@/server/cv-download';

// POST only: a GET link could be prefetched or triggered cross-site, and every download is logged.
export const POST = downloadCv;
