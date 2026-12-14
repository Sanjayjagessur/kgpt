-- Teacher app, Phase 0: Ministry staff role.
-- Kept in its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.user_role add value if not exists 'ministry_admin';
