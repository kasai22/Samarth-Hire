import { logout } from '@/server/logout';

// POST only: a GET link could be triggered cross-site (logout CSRF).
export const POST = logout;
