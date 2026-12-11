-- Run only after restoring the public schema into the NEW Russian database.
-- psql prompts for the new authenticator's password; not committed to source.
BEGIN;
CREATE ROLE archi_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE archi_authenticator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT archi_app TO archi_authenticator;
GRANT CONNECT ON DATABASE mathlore TO archi_authenticator;
GRANT USAGE ON SCHEMA public TO archi_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO archi_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO archi_app;
-- Only server-authenticated requests can assume archi_app; no anonymous API role.
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  EXECUTE format('CREATE POLICY archi_backend_only ON public.%I FOR ALL TO archi_app USING (true) WITH CHECK (true)',r.tablename);
 END LOOP;
END $$;
COMMIT;
\password archi_authenticator
