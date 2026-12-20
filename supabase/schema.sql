-- Run in Supabase SQL Editor. All access goes through the server (service role).
create extension if not exists vector with schema extensions;
create table if not exists public.items (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 type text not null check(type in ('lost','found')), title text not null check(length(title) between 1 and 100),
 category text not null, location text not null check(length(location) between 1 and 120),
 description text not null check(length(description) between 1 and 700), contact text not null check(length(contact) between 1 and 120),
 created_at timestamptz not null default now(), embedding extensions.vector(768)
);
create table if not exists public.post_events (id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now());
create index if not exists post_events_owner_time on public.post_events(owner_id,created_at);
create index if not exists items_created on public.items(created_at desc);
alter table public.items enable row level security;
alter table public.post_events enable row level security;
revoke all on public.items,public.post_events from anon,authenticated;
grant all on public.items,public.post_events to service_role;
create or replace function public.create_item(p_id uuid,p_owner uuid,p_type text,p_title text,p_category text,p_location text,p_description text,p_contact text) returns text language plpgsql set search_path=public,extensions as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 if exists(select 1 from post_events where id=p_id and owner_id=p_owner) then return 'duplicate'; end if;
 if exists(select 1 from post_events where id=p_id) then return 'conflict'; end if;
 if (select count(*) from post_events where owner_id=p_owner and created_at>now()-interval '60 seconds')>=5 then return 'limited'; end if;
 insert into post_events(id,owner_id) values(p_id,p_owner);
 insert into items(id,owner_id,type,title,category,location,description,contact) values(p_id,p_owner,p_type,p_title,p_category,p_location,p_description,p_contact);
 return 'created';
end $$;
create or replace function public.delete_item(p_id uuid,p_owner uuid) returns boolean language plpgsql set search_path=public as $$
begin delete from items where id=p_id and owner_id=p_owner; return found; end $$;
create or replace function public.match_items(query_embedding extensions.vector(768),filter_type text default 'all') returns table(id uuid,type text,title text,category text,location text,description text,created_at timestamptz,similarity double precision) language sql stable set search_path=public,extensions as $$
 select i.id,i.type,i.title,i.category,i.location,i.description,i.created_at,1-(i.embedding <=> query_embedding) as similarity
 from items i where i.embedding is not null and (filter_type='all' or i.type=filter_type)
 order by i.embedding <=> query_embedding limit 5;
$$;
revoke execute on function public.create_item(uuid,uuid,text,text,text,text,text,text),public.delete_item(uuid,uuid),public.match_items(extensions.vector,text) from public,anon,authenticated;
grant execute on function public.create_item(uuid,uuid,text,text,text,text,text,text),public.delete_item(uuid,uuid),public.match_items(extensions.vector,text) to service_role;
