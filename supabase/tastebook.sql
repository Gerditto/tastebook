-- Tastebook: egyetlen, elkülönített tábla és privát fotótár. Más alkalmazás tábláihoz nem nyúl.
create table public.tastebook_members (email text primary key);
alter table public.tastebook_members enable row level security;
revoke all on public.tastebook_members from anon, authenticated;

create function public.tastebook_allowed() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (select 1 from public.tastebook_members m join auth.users u on lower(u.email) = m.email
                 where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;
revoke all on function public.tastebook_allowed() from public, anon;
grant execute on function public.tastebook_allowed() to authenticated;

create table public.tastebook_docs (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  col text not null check (col in ('recipes', 'log', 'plan', 'shop', 'pantry')),
  id text not null check (id ~ '^[a-z0-9]{1,40}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 262144),
  updated_at timestamptz not null default now(),
  primary key (owner, col, id)
);
alter table public.tastebook_docs enable row level security;
revoke all on public.tastebook_docs from anon;
grant select, insert, update, delete on public.tastebook_docs to authenticated;
create policy tastebook_own on public.tastebook_docs for all to authenticated
  using (owner = (select auth.uid()) and (select public.tastebook_allowed()))
  with check (owner = (select auth.uid()) and (select public.tastebook_allowed()));

create function public.tastebook_merge(p_col text, p_id text, p_patch jsonb) returns jsonb language sql security invoker set search_path = '' as $$
  update public.tastebook_docs set data = data || p_patch, updated_at = now()
   where owner = auth.uid() and col = p_col and id = p_id returning data
$$;
revoke all on function public.tastebook_merge(text, text, jsonb) from public, anon;
grant execute on function public.tastebook_merge(text, text, jsonb) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tastebook', 'tastebook', false, 5242880, array['image/jpeg']);
create policy tastebook_photos on storage.objects for all to authenticated
  using (bucket_id = 'tastebook' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.tastebook_allowed()))
  with check (bucket_id = 'tastebook' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.tastebook_allowed()));
