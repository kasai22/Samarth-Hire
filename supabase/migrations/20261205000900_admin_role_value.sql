-- D-109: the MVP has a single Admin role. Postgres cannot use an enum value in the transaction that
-- adds it, so the value is added here and used from 20261205001000. Old values (super_admin,
-- operations, finance, analyst, support) cannot be dropped safely; a check constraint retires them.
alter type public.admin_role add value if not exists 'admin';
