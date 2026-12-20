-- =====================================================================
-- Bubble Ice : base de données Supabase
-- À coller tel quel dans Supabase > SQL Editor > New query > Run.
-- Le script peut être relancé : il ne recrée que ce qui manque.
-- =====================================================================

-- ---------- Boutiques ------------------------------------------------
create table if not exists public.sites (
  id            text primary key,              -- 'roubaix', 'lille', 'lens'
  nom           text not null,
  email_arrets  text not null default ''       -- adresse qui reçoit les arrêts maladie
);

insert into public.sites (id, nom) values
  ('roubaix', 'Bubble Ice Roubaix'),
  ('lille',   'Bubble Ice Lille'),
  ('lens',    'Bubble Ice Lens')
on conflict (id) do nothing;

-- ---------- Profils (1 par personne, lié au compte de connexion) ----
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  code        text unique not null,            -- code personnel, ex. LIL-4821
  prenom      text not null,
  nom         text not null default '',
  role        text not null check (role in ('patron','responsable','employe')),
  site_id     text references public.sites(id),
  actif       boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- Fonctions d'aide pour les règles d'accès -----------------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and actif
$$;

create or replace function public.my_site() returns text
language sql stable security definer set search_path = public as $$
  select site_id from profiles where id = auth.uid() and actif
$$;

-- vrai si l'utilisateur connecté gère cette boutique (patron = toutes)
create or replace function public.manages_site(s text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and actif
      and (role = 'patron' or (role = 'responsable' and site_id = s))
  )
$$;

-- vrai si l'utilisateur connecté gère cette personne
create or replace function public.manages_user(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = u and public.manages_site(p.site_id))
$$;

-- ---------- Feuilles d'heures -----------------------------------------
create table if not exists public.timesheets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  site_id       text not null references public.sites(id),
  work_date     date not null,
  arrivee       time,
  depart        time,
  pauses        jsonb not null default '[]',   -- [{"debut":"15:00","fin":"15:20"}]
  aliments      jsonb not null default '[]',   -- ["Bubble tea taro", "Gaufre"]
  note          text not null default '',
  valide        boolean not null default false,
  valide_par    uuid references public.profiles(id),
  updated_at    timestamptz not null default now(),
  unique (user_id, work_date)
);

-- ---------- Planning ----------------------------------------------------
create table if not exists public.shifts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  site_id     text not null references public.sites(id),
  work_date   date not null,
  debut       time not null,
  fin         time not null,
  poste       text not null default ''
);
-- plusieurs créneaux possibles le même jour (ex. Roubaix 13h-16h puis Lille 20h-minuit)
create unique index if not exists shifts_user_date_debut on public.shifts (user_id, work_date, debut);
create index if not exists shifts_site_date on public.shifts (site_id, work_date);

-- ---------- Messages / notifications ----------------------------------
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  sender_id   uuid references public.profiles(id) on delete set null,
  sender_nom  text not null default '',
  kind        text not null check (kind in ('individuel','general','dispo','systeme')),
  titre       text not null,
  corps       text not null default '',
  ref_date    date,
  site_id     text references public.sites(id),
  created_at  timestamptz not null default now()
);

create table if not exists public.message_recipients (
  message_id  uuid not null references public.messages(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  read_at     timestamptz,
  reponse     text,                              -- pour 'dispo' : 'oui' / 'non'
  primary key (message_id, user_id)
);

-- ---------- Demandes (matériel, tenue, problème…) ---------------------
create table if not exists public.requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  site_id       text not null references public.sites(id),
  categorie     text not null check (categorie in ('materiel','tenue','probleme','autre')),
  destinataire  text not null default 'responsable' check (destinataire in ('responsable','patron')),
  sujet         text not null,
  details       text not null default '',
  statut        text not null default 'ouverte' check (statut in ('ouverte','en_cours','traitee')),
  reponse       text not null default '',
  created_at    timestamptz not null default now()
);

-- ---------- Absences / congés / arrêts --------------------------------
create table if not exists public.absences (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  site_id      text not null references public.sites(id),
  type         text not null check (type in ('conge','absence','maladie')),
  date_debut   date not null,
  date_fin     date not null,
  motif        text not null default '',
  statut       text not null default 'en_attente'
               check (statut in ('en_attente','acceptee','refusee','signalee')),
  reponse      text not null default '',
  decided_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  check (date_fin >= date_debut)
);

-- =====================================================================
-- Règles d'accès (Row Level Security)
-- employé : seulement ses propres données
-- responsable : sa boutique ; patron : tout
-- =====================================================================
alter table public.sites              enable row level security;
alter table public.profiles           enable row level security;
alter table public.timesheets         enable row level security;
alter table public.shifts             enable row level security;
alter table public.messages           enable row level security;
alter table public.message_recipients enable row level security;
alter table public.requests           enable row level security;
alter table public.absences           enable row level security;

drop policy if exists sites_read on public.sites;
create policy sites_read on public.sites for select to authenticated using (true);
drop policy if exists sites_patron on public.sites;
create policy sites_patron on public.sites for update to authenticated using (public.my_role() = 'patron');

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.manages_site(site_id));
-- création / modification des comptes : uniquement par la fonction admin-users (clé service)

drop policy if exists ts_read on public.timesheets;
create policy ts_read on public.timesheets for select to authenticated
  using (user_id = auth.uid() or public.manages_site(site_id));
drop policy if exists ts_insert on public.timesheets;
create policy ts_insert on public.timesheets for insert to authenticated
  with check ((user_id = auth.uid() and site_id = public.my_site() and not valide)
              or public.manages_site(site_id));
drop policy if exists ts_update on public.timesheets;
create policy ts_update on public.timesheets for update to authenticated
  using ((user_id = auth.uid() and not valide) or public.manages_site(site_id))
  with check ((user_id = auth.uid() and not valide) or public.manages_site(site_id));

drop policy if exists sh_read on public.shifts;
create policy sh_read on public.shifts for select to authenticated
  using (user_id = auth.uid() or public.manages_site(site_id));
drop policy if exists sh_write on public.shifts;
create policy sh_write on public.shifts for all to authenticated
  using (public.manages_site(site_id)) with check (public.manages_site(site_id) and public.manages_user(user_id));

drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select to authenticated
  using (sender_id = auth.uid() or public.my_role() = 'patron'
         or exists (select 1 from message_recipients r where r.message_id = messages.id and r.user_id = auth.uid()));

drop policy if exists mr_read on public.message_recipients;
create policy mr_read on public.message_recipients for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));
drop policy if exists mr_update on public.message_recipients;
create policy mr_update on public.message_recipients for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists rq_read on public.requests;
create policy rq_read on public.requests for select to authenticated
  using (user_id = auth.uid()
         or public.my_role() = 'patron'
         or (destinataire = 'responsable' and public.manages_site(site_id)));
drop policy if exists rq_insert on public.requests;
create policy rq_insert on public.requests for insert to authenticated
  with check (user_id = auth.uid() and site_id = public.my_site() and statut = 'ouverte' and reponse = '');
drop policy if exists rq_update on public.requests;
create policy rq_update on public.requests for update to authenticated
  using (public.my_role() = 'patron' or (destinataire = 'responsable' and public.manages_site(site_id)));

drop policy if exists ab_read on public.absences;
create policy ab_read on public.absences for select to authenticated
  using (user_id = auth.uid() or public.manages_site(site_id));
drop policy if exists ab_insert on public.absences;
create policy ab_insert on public.absences for insert to authenticated
  with check (user_id = auth.uid() and site_id = public.my_site()
              and ((type = 'maladie' and statut = 'signalee') or (type <> 'maladie' and statut = 'en_attente')));
drop policy if exists ab_update on public.absences;
create policy ab_update on public.absences for update to authenticated
  using (public.manages_site(site_id));

-- =====================================================================
-- Fonctions appelées par l'appli
-- =====================================================================

-- Envoi d'un message. cible : 'un' | 'site' | 'tous' | 'libres'
-- 'libres' = employés sans créneau au planning et sans absence ce jour-là.
create or replace function public.send_message(
  cible text, titre text, corps text,
  p_user uuid default null, p_site text default null, p_date date default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  me profiles;
  msg_id uuid;
  n int;
  k text;
begin
  select * into me from profiles where id = auth.uid() and actif;
  if me is null or me.role = 'employe' then raise exception 'Accès refusé'; end if;
  if me.role = 'responsable' then p_site := me.site_id; end if;   -- un responsable reste sur sa boutique
  k := case cible when 'un' then 'individuel' when 'libres' then 'dispo' else 'general' end;
  if cible = 'libres' and p_date is null then raise exception 'Date manquante'; end if;

  insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id)
  values (me.id, me.prenom, k, titre, corps, p_date, p_site) returning id into msg_id;

  insert into message_recipients (message_id, user_id)
  select msg_id, p.id from profiles p
  where p.actif and p.id <> me.id and p.role <> 'patron' and public.manages_site(p.site_id)
    and (p_site is null or p.site_id = p_site)
    and case cible
      when 'un'     then p.id = p_user
      when 'site'   then true
      when 'tous'   then true
      when 'libres' then p.role = 'employe'
        and not exists (select 1 from shifts s where s.user_id = p.id and s.work_date = p_date)
        and not exists (select 1 from absences a where a.user_id = p.id and a.statut in ('acceptee','signalee')
                        and p_date between a.date_debut and a.date_fin)
      else false end;
  get diagnostics n = row_count;
  return n;
end $$;

-- Décision sur une demande d'absence + notification à l'employé
create or replace function public.decide_absence(p_id uuid, p_statut text, p_reponse text default '')
returns void language plpgsql security definer set search_path = public as $$
declare a absences; msg_id uuid;
begin
  select * into a from absences where id = p_id;
  if a is null or not public.manages_site(a.site_id) then raise exception 'Accès refusé'; end if;
  if p_statut not in ('acceptee','refusee') then raise exception 'Statut invalide'; end if;
  update absences set statut = p_statut, reponse = coalesce(p_reponse,''), decided_by = auth.uid() where id = p_id;
  insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id)
  values (auth.uid(), (select prenom from profiles where id = auth.uid()), 'systeme',
          case p_statut when 'acceptee' then 'Absence acceptée' else 'Absence refusée' end,
          'Du ' || to_char(a.date_debut,'DD/MM/YYYY') || ' au ' || to_char(a.date_fin,'DD/MM/YYYY')
            || case when coalesce(p_reponse,'') <> '' then E'\n' || p_reponse else '' end,
          a.date_debut, a.site_id)
  returning id into msg_id;
  insert into message_recipients (message_id, user_id) values (msg_id, a.user_id);
end $$;

-- Réponse à une demande + notification
create or replace function public.answer_request(p_id uuid, p_statut text, p_reponse text)
returns void language plpgsql security definer set search_path = public as $$
declare r requests; msg_id uuid;
begin
  select * into r from requests where id = p_id;
  if r is null then raise exception 'Introuvable'; end if;
  if not (public.my_role() = 'patron' or (r.destinataire = 'responsable' and public.manages_site(r.site_id))) then
    raise exception 'Accès refusé';
  end if;
  update requests set statut = p_statut, reponse = coalesce(p_reponse,'') where id = p_id;
  if coalesce(p_reponse,'') <> '' then
    insert into messages (sender_id, sender_nom, kind, titre, corps, site_id)
    values (auth.uid(), (select prenom from profiles where id = auth.uid()), 'systeme', 'Réponse : ' || r.sujet, p_reponse, r.site_id) returning id into msg_id;
    insert into message_recipients (message_id, user_id) values (msg_id, r.user_id);
  end if;
end $$;

grant execute on function public.send_message, public.decide_absence, public.answer_request to authenticated;

-- Notifications en direct dans l'appli
do $$ begin
  alter publication supabase_realtime add table public.message_recipients;
exception when others then null; end $$;

-- Les fonctions internes ne sont pas appelables sans connexion
revoke execute on function public.send_message, public.decide_absence, public.answer_request from public, anon;
revoke execute on function public.my_role(), public.my_site(), public.manages_site(text), public.manages_user(uuid) from public, anon;
grant execute on function public.my_role(), public.my_site(), public.manages_site(text), public.manages_user(uuid) to authenticated;

-- =====================================================================
-- Renforts : un responsable peut mettre au planning de SA boutique un employé d'une autre boutique
-- =====================================================================
create or replace function public.is_active_employee(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = u and actif and role = 'employe')
$$;
revoke execute on function public.is_active_employee(uuid) from public, anon;
grant execute on function public.is_active_employee(uuid) to authenticated;

alter policy sh_write on public.shifts
  using (public.manages_site(site_id))
  with check (public.manages_site(site_id) and (public.manages_user(user_id) or public.is_active_employee(user_id)));

alter policy ts_read on public.timesheets
  using (user_id = auth.uid() or public.manages_site(site_id)
         or exists (select 1 from shifts s where s.user_id = timesheets.user_id and s.work_date = timesheets.work_date and public.manages_site(s.site_id)));

create or replace function public.staff_directory()
returns table (id uuid, prenom text, nom text, site_id text, role text, actif boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.prenom, p.nom, p.site_id, p.role, p.actif from profiles p
  where p.actif and p.role = 'employe' and public.my_role() in ('patron','responsable')
$$;
create or replace function public.busy_slots(p_users uuid[], p_from date, p_to date)
returns table (id uuid, user_id uuid, site_id text, work_date date, debut time, fin time)
language sql stable security definer set search_path = public as $$
  select s.id, s.user_id, s.site_id, s.work_date, s.debut, s.fin from shifts s
  where s.user_id = any(p_users) and s.work_date between p_from and p_to
    and public.my_role() in ('patron','responsable')
$$;
revoke execute on function public.staff_directory(), public.busy_slots(uuid[], date, date) from public, anon;
grant execute on function public.staff_directory(), public.busy_slots(uuid[], date, date) to authenticated;

-- =====================================================================
-- Feuilles d'heures : une par personne, par jour ET par boutique ; plats et boissons comptés
-- =====================================================================
alter table public.timesheets add column if not exists plats int not null default 0 check (plats >= 0);
alter table public.timesheets add column if not exists boissons int not null default 0 check (boissons >= 0);
alter table public.timesheets drop constraint if exists timesheets_user_id_work_date_key;
create unique index if not exists timesheets_user_date_site on public.timesheets (user_id, work_date, site_id);

create or replace function public.works_at(u uuid, d date, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shifts where user_id = u and work_date = d and site_id = s)
$$;
revoke execute on function public.works_at(uuid, date, text) from public, anon;
grant execute on function public.works_at(uuid, date, text) to authenticated;

alter policy ts_insert on public.timesheets
  with check ((user_id = auth.uid() and not valide and (site_id = public.my_site() or public.works_at(user_id, work_date, site_id)))
              or public.manages_site(site_id));
alter policy ts_read on public.timesheets
  using (user_id = auth.uid() or public.manages_site(site_id));

-- Coupures entre deux services le même jour (ni travail ni pause) : [{"debut":"16:00","fin":"20:00"}]
alter table public.timesheets add column if not exists coupures jsonb not null default '[]';

-- =====================================================================
-- Notifications push (téléphone, même appli fermée)
-- =====================================================================
create extension if not exists pg_net;

-- Réglages privés : lisibles seulement par la fonction push (clé service). Aucune policy = aucun accès pour l'appli.
create table if not exists public.push_config (
  id            int primary key default 1 check (id = 1),
  hook_secret   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_public  text,
  vapid_private text
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config (id) values (1) on conflict do nothing;

-- Un abonnement par téléphone/navigateur.
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

-- Enregistrer / retirer l'abonnement de ce téléphone pour la personne connectée.
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language sql security definer set search_path = public as $$
  insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
$$;
create or replace function public.remove_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke execute on function public.save_push(text, text, text), public.remove_push(text) from public, anon;
grant execute on function public.save_push(text, text, text), public.remove_push(text) to authenticated;

-- Appel de la fonction push (après validation de la transaction, sans jamais bloquer l'action).
create or replace function public.push_hook(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  select hook_secret into s from push_config where id = 1;
  perform net.http_post(
    url := 'https://fnmpnexxwixhugfkrblq.supabase.co/functions/v1/push',
    body := p,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', s));
exception when others then null;
end $$;
revoke execute on function public.push_hook(jsonb) from public, anon, authenticated;

create or replace function public.push_on_recipients() returns trigger
language plpgsql security definer set search_path = public as $$
declare items jsonb;
begin
  if tg_op = 'INSERT' then
    select jsonb_agg(jsonb_build_object('m', message_id, 'u', user_id)) into items from nt;
    if items is not null then perform push_hook(jsonb_build_object('type', 'message', 'items', items)); end if;
  else
    select jsonb_agg(jsonb_build_object('m', n.message_id, 'u', n.user_id, 'r', n.reponse)) into items
    from nt n join ot o using (message_id, user_id)
    where n.reponse is not null and n.reponse is distinct from o.reponse;
    if items is not null then perform push_hook(jsonb_build_object('type', 'dispo_reply', 'items', items)); end if;
  end if;
  return null;
end $$;
drop trigger if exists push_recipients_ins on public.message_recipients;
create trigger push_recipients_ins after insert on public.message_recipients
  referencing new table as nt for each statement execute function public.push_on_recipients();
drop trigger if exists push_recipients_upd on public.message_recipients;
create trigger push_recipients_upd after update on public.message_recipients
  referencing old table as ot new table as nt for each statement execute function public.push_on_recipients();

create or replace function public.push_on_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform push_hook(jsonb_build_object('type', tg_argv[0], 'id', new.id));
  return null;
end $$;
drop trigger if exists push_requests_ins on public.requests;
create trigger push_requests_ins after insert on public.requests for each row execute function public.push_on_row('request');
drop trigger if exists push_absences_ins on public.absences;
create trigger push_absences_ins after insert on public.absences for each row execute function public.push_on_row('absence');
revoke execute on function public.push_on_recipients(), public.push_on_row() from public, anon, authenticated;

-- Le destinataire peut retirer un message de sa boîte (l'envoyeur garde ses statistiques).
alter table public.message_recipients add column if not exists masque boolean not null default false;

-- Tutoriel de prise en main : montré une seule fois par compte.
alter table public.profiles add column if not exists tuto_vu boolean not null default false;
create or replace function public.tuto_vu() returns void
language sql security definer set search_path = public as $$
  update profiles set tuto_vu = true where id = auth.uid();
$$;
revoke execute on function public.tuto_vu() from public, anon;
grant execute on function public.tuto_vu() to authenticated;
-- Messages entre tout le monde (demande Rahim) :
-- patron → n'importe qui (autres patrons compris) ; responsable → sa boutique + patrons ;
-- employé → son responsable ou les patrons. Tout le monde peut répondre à quelqu'un qui lui a écrit.
create or replace function public.can_message(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles me, profiles p
    where me.id = auth.uid() and me.actif and p.id = t and p.actif and p.id <> me.id
      and (me.role = 'patron'
           or p.role = 'patron'
           or (me.role = 'responsable' and p.site_id = me.site_id)
           or (me.role = 'employe' and p.role = 'responsable' and p.site_id = me.site_id)
           or exists (select 1 from messages m join message_recipients r on r.message_id = m.id
                      where m.sender_id = p.id and r.user_id = me.id)));
$$;

-- Les personnes à qui je peux écrire (pour la liste « À une personne »).
create or replace function public.contacts()
returns table (id uuid, prenom text, nom text, role text, site_id text)
language sql stable security definer set search_path = public as $$
  select p.id, p.prenom, p.nom, p.role, p.site_id from profiles p
  where public.can_message(p.id)
  order by case p.role when 'patron' then 0 when 'responsable' then 1 else 2 end, p.site_id, p.prenom;
$$;

create or replace function public.send_message(
  cible text, titre text, corps text,
  p_user uuid default null, p_site text default null, p_date date default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  me profiles;
  msg_id uuid;
  n int;
  k text;
begin
  select * into me from profiles where id = auth.uid() and actif;
  if me is null then raise exception 'Accès refusé'; end if;
  if me.role = 'employe' and cible not in ('un', 'responsable', 'patron') then raise exception 'Accès refusé'; end if;
  if cible = 'un' and not public.can_message(p_user) then raise exception 'Accès refusé'; end if;
  if me.role <> 'patron' then p_site := me.site_id; end if;   -- responsable / employé : sa boutique
  k := case cible when 'libres' then 'dispo' when 'site' then 'general' when 'tous' then 'general' else 'individuel' end;
  if cible = 'libres' and p_date is null then raise exception 'Date manquante'; end if;

  insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id)
  values (me.id, me.prenom, k, titre, corps, p_date, coalesce(p_site, me.site_id)) returning id into msg_id;

  if cible = 'un' then
    insert into message_recipients (message_id, user_id) values (msg_id, p_user);
  elsif cible = 'patron' then
    insert into message_recipients (message_id, user_id)
    select msg_id, p.id from profiles p where p.actif and p.role = 'patron' and p.id <> me.id;
  elsif cible = 'responsable' then
    insert into message_recipients (message_id, user_id)
    select msg_id, p.id from profiles p where p.actif and p.role = 'responsable' and p.site_id = me.site_id and p.id <> me.id;
    get diagnostics n = row_count;
    if n = 0 then -- pas de responsable dans la boutique : le message va aux patrons
      insert into message_recipients (message_id, user_id)
      select msg_id, p.id from profiles p where p.actif and p.role = 'patron' and p.id <> me.id;
    end if;
  else
    insert into message_recipients (message_id, user_id)
    select msg_id, p.id from profiles p
    where p.actif and p.id <> me.id and p.role <> 'patron' and public.manages_site(p.site_id)
      and (p_site is null or p.site_id = p_site)
      and case cible
        when 'site'   then true
        when 'tous'   then true
        when 'libres' then p.role = 'employe'
          and not exists (select 1 from shifts s where s.user_id = p.id and s.work_date = p_date)
          and not exists (select 1 from absences a where a.user_id = p.id and a.statut in ('acceptee','signalee')
                          and p_date between a.date_debut and a.date_fin)
        else false end;
  end if;
  select count(*) into n from message_recipients where message_id = msg_id;
  if n = 0 then raise exception 'Aucun destinataire'; end if;
  return n;
end $$;

revoke execute on function public.can_message(uuid), public.contacts(), public.send_message(text, text, text, uuid, text, date) from public, anon;
grant execute on function public.can_message(uuid), public.contacts(), public.send_message(text, text, text, uuid, text, date) to authenticated;

-- Comptes supprimés (demande Rahim) : la personne disparaît de l'Équipe et ne peut plus se connecter,
-- mais ses heures passées restent pour la paie. Seule la fonction admin-users (clé service) s'en sert.
alter table public.profiles add column if not exists supprime boolean not null default false;

-- Coupe toutes les sessions d'un compte (désactivation / suppression) : la personne est déconnectée.
create or replace function public.kill_sessions(u uuid) returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.sessions where user_id = u;
$$;
revoke execute on function public.kill_sessions(uuid) from public, anon, authenticated;
grant execute on function public.kill_sessions(uuid) to service_role;

-- Récap hebdo par mail (demande Rahim) : fonction "recap" (Brevo), dimanche 7 h heure de Paris.
-- pg_cron appelle à 05:00 et 06:00 UTC ; la fonction n'envoie que s'il est 7 h à Paris.
alter table public.push_config add column if not exists recap_to text, add column if not exists recap_from text;
create extension if not exists pg_cron;
create or replace function public.recap_hook() returns void
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  select hook_secret into s from push_config where id = 1;
  perform net.http_post(
    url := 'https://fnmpnexxwixhugfkrblq.supabase.co/functions/v1/recap',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', s),
    timeout_milliseconds := 30000);
end $$;
revoke execute on function public.recap_hook() from public, anon, authenticated;
-- select cron.schedule('recap-hebdo-ete', '0 5 * * 0', 'select public.recap_hook()');
-- select cron.schedule('recap-hebdo-hiver', '0 6 * * 0', 'select public.recap_hook()');

-- « Supprimer » dans Envoyés (demande Rahim) : masque le message pour moi seulement ;
-- les destinataires le gardent.
create table if not exists public.sent_hidden (
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  primary key (user_id, message_id)
);
alter table public.sent_hidden enable row level security;
drop policy if exists sent_hidden_own on public.sent_hidden;
create policy sent_hidden_own on public.sent_hidden for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.sent_hidden to authenticated;

-- ======================================================================
-- Rappels de pointage (demande Rahim, 2026-12-07)
-- Toutes les 5 min : arrivée non pointée 15 min après le début d'un créneau,
-- départ non pointé 30 min après la fin du dernier créneau de la journée.
-- Chaque rappel n'est envoyé qu'une fois (table rappels_envoyes).
-- ======================================================================
create table if not exists public.rappels_envoyes (
  shift_id uuid not null references public.shifts(id) on delete cascade,
  kind     text not null check (kind in ('arrivee','depart')),
  sent_at  timestamptz not null default now(),
  primary key (shift_id, kind)
);
alter table public.rappels_envoyes enable row level security;
revoke all on public.rappels_envoyes from anon, authenticated;

-- Notifications toutes prêtes : la fonction push les transmet telles quelles.
create or replace function public.push_notes(items jsonb) returns void
language sql security definer set search_path = public as $$
  select public.push_hook(jsonb_build_object('type', 'notes', 'items', items))
  where items is not null and jsonb_array_length(items) > 0;
$$;
revoke execute on function public.push_notes(jsonb) from public, anon, authenticated;

create or replace function public.rappels_pointage() returns void
language plpgsql security definer set search_path = public as $$
declare
  n timestamp := now() at time zone 'Europe/Paris';
  items jsonb;
begin
  with s as (
    select sh.*, (sh.work_date + sh.debut) as t0,
           (sh.work_date + sh.fin + case when sh.fin <= sh.debut then interval '1 day' else interval '0' end) as t1
    from shifts sh join profiles p on p.id = sh.user_id and p.actif
    where sh.work_date between (n::date - 1) and n::date
      and not exists (select 1 from absences a where a.user_id = sh.user_id and a.statut in ('acceptee','signalee')
                      and sh.work_date between a.date_debut and a.date_fin)
  ),
  arr as (
    select s.* from s
    where n between s.t0 + interval '15 min' and s.t0 + interval '2 hours'
      and not exists (select 1 from timesheets t where t.user_id = s.user_id and t.work_date = s.work_date
                      and t.site_id = s.site_id and t.arrivee is not null)
  ),
  dep as (
    select s.* from s
    where n between s.t1 + interval '30 min' and s.t1 + interval '6 hours'
      and exists (select 1 from timesheets t where t.user_id = s.user_id and t.work_date = s.work_date
                  and t.site_id = s.site_id and t.arrivee is not null and t.depart is null)
      and not exists (select 1 from s s2 where s2.user_id = s.user_id and s2.work_date = s.work_date
                      and s2.site_id = s.site_id and s2.debut > s.debut)
  ),
  todo as (
    select id, user_id, 'arrivee' as kind, debut, fin from arr
    union all
    select id, user_id, 'depart', debut, fin from dep
  ),
  ins as (
    insert into rappels_envoyes (shift_id, kind) select id, kind from todo
    on conflict do nothing returning shift_id, kind
  )
  select jsonb_agg(jsonb_build_object(
    'users', jsonb_build_array(t.user_id),
    'title', case t.kind when 'arrivee' then 'Tu as pensé à pointer ?' else 'Départ pas encore pointé' end,
    'body', case t.kind when 'arrivee' then 'Ton service a commencé à ' || to_char(t.debut, 'HH24:MI') || '. Touche « J''arrive » dans l''appli.'
                        else 'Ton service finissait à ' || to_char(t.fin, 'HH24:MI') || '. Touche « Je termine » (ou corrige l''heure).' end,
    'url', '#accueil', 'tag', 'rappel-' || t.kind || '-' || t.id))
  into items
  from todo t join ins on ins.shift_id = t.id and ins.kind = t.kind;
  perform push_notes(items);
end $$;
revoke execute on function public.rappels_pointage() from public, anon, authenticated;

-- ======================================================================
-- Échange de créneaux (demande Rahim, 2026-12-07)
-- L'employé propose son créneau -> un collègue de la boutique le prend ->
-- le responsable (ou un patron) valide : le créneau change de nom au planning.
-- ======================================================================
create table if not exists public.shift_swaps (
  id          uuid primary key default gen_random_uuid(),
  shift_id    uuid not null references public.shifts(id) on delete cascade,
  site_id     text not null references public.sites(id),
  from_user   uuid not null references public.profiles(id) on delete cascade,
  to_user     uuid references public.profiles(id) on delete cascade,
  note        text not null default '',
  statut      text not null default 'ouvert' check (statut in ('ouvert','accepte','valide','refuse','annule')),
  decided_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);
create unique index if not exists shift_swaps_open on public.shift_swaps (shift_id) where statut in ('ouvert','accepte');
alter table public.shift_swaps enable row level security;
revoke all on public.shift_swaps from anon, authenticated;   -- tout passe par les fonctions ci-dessous

-- Les échanges que je peux voir, avec les noms et les horaires.
create or replace function public.swaps()
returns table (id uuid, statut text, site_id text, work_date date, debut time, fin time, poste text,
               from_user uuid, from_nom text, to_user uuid, to_nom text, note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select w.id, w.statut, w.site_id, s.work_date, s.debut, s.fin, s.poste,
         w.from_user, fp.prenom, w.to_user, tp.prenom, w.note, w.created_at
  from shift_swaps w join shifts s on s.id = w.shift_id
  join profiles fp on fp.id = w.from_user left join profiles tp on tp.id = w.to_user
  join profiles me on me.id = auth.uid() and me.actif
  where s.work_date >= current_date
    and (w.from_user = me.id or w.to_user = me.id or public.manages_site(w.site_id)
         or (w.statut = 'ouvert' and me.role = 'employe' and me.site_id = w.site_id
             and not exists (select 1 from shifts o where o.user_id = me.id and o.work_date = s.work_date)))
    and (w.statut in ('ouvert','accepte') or w.created_at > now() - interval '7 days')
  order by s.work_date, s.debut;
$$;

create or replace function public.swap_offer(p_shift uuid, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare s shifts; me profiles; wid uuid; items jsonb;
begin
  select * into me from profiles where id = auth.uid() and actif;
  select * into s from shifts where id = p_shift;
  if me is null or s is null or s.user_id <> me.id then raise exception 'Accès refusé'; end if;
  if s.work_date < current_date then raise exception 'Ce créneau est passé'; end if;
  if exists (select 1 from shift_swaps where shift_id = s.id and statut in ('ouvert','accepte')) then
    raise exception 'Ce créneau est déjà proposé'; end if;
  insert into shift_swaps (shift_id, site_id, from_user, note) values (s.id, s.site_id, me.id, coalesce(p_note, ''))
  returning id into wid;
  -- Prévenir les employés de la boutique qui ne travaillent pas ce jour-là.
  select jsonb_agg(jsonb_build_object('users', jsonb_build_array(p.id),
    'title', 'Créneau à reprendre · ' || me.prenom,
    'body', to_char(s.work_date, 'DD/MM') || ' de ' || to_char(s.debut, 'HH24:MI') || ' à ' || to_char(s.fin, 'HH24:MI')
            || coalesce(nullif(' · ' || p_note, ' · '), ''),
    'url', '#planning', 'tag', 'swap-' || wid))
  into items
  from profiles p
  where p.actif and p.role = 'employe' and p.site_id = s.site_id and p.id <> me.id
    and not exists (select 1 from shifts o where o.user_id = p.id and o.work_date = s.work_date)
    and not exists (select 1 from absences a where a.user_id = p.id and a.statut in ('acceptee','signalee')
                    and s.work_date between a.date_debut and a.date_fin);
  perform push_notes(items);
  return wid;
end $$;

create or replace function public.swap_take(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare w shift_swaps; s shifts; me profiles; items jsonb;
begin
  select * into me from profiles where id = auth.uid() and actif;
  select * into w from shift_swaps where id = p_id for update;
  if me is null or w is null or w.statut <> 'ouvert' then raise exception 'Ce créneau n''est plus disponible'; end if;
  select * into s from shifts where id = w.shift_id;
  if me.role <> 'employe' or me.site_id <> w.site_id or me.id = w.from_user then raise exception 'Accès refusé'; end if;
  if exists (select 1 from shifts o where o.user_id = me.id and o.work_date = s.work_date) then
    raise exception 'Tu travailles déjà ce jour-là'; end if;
  update shift_swaps set to_user = me.id, statut = 'accepte' where id = w.id;
  select jsonb_agg(jsonb_build_object('users', jsonb_build_array(p.id),
    'title', case when p.id = w.from_user then me.prenom || ' reprend ton créneau' else 'Échange à valider · ' || me.prenom end,
    'body', to_char(s.work_date, 'DD/MM') || ' ' || to_char(s.debut, 'HH24:MI') || '–' || to_char(s.fin, 'HH24:MI')
            || case when p.id = w.from_user then ' · en attente de validation du responsable.'
                    else ' : ' || me.prenom || ' remplace ' || (select prenom from profiles where id = w.from_user) || '.' end,
    'url', '#planning', 'tag', 'swap-' || w.id))
  into items
  from profiles p
  where p.actif and (p.id = w.from_user or p.role = 'patron' or (p.role = 'responsable' and p.site_id = w.site_id));
  perform push_notes(items);
end $$;

create or replace function public.swap_decide(p_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare w shift_swaps; s shifts; items jsonb;
begin
  select * into w from shift_swaps where id = p_id for update;
  if w is null or not public.manages_site(w.site_id) then raise exception 'Accès refusé'; end if;
  if w.statut <> 'accepte' then raise exception 'Personne n''a encore repris ce créneau'; end if;
  select * into s from shifts where id = w.shift_id;
  if p_ok then
    if exists (select 1 from shifts o where o.user_id = w.to_user and o.work_date = s.work_date) then
      raise exception 'Cette personne a déjà un créneau ce jour-là'; end if;
    update shifts set user_id = w.to_user where id = s.id;
  end if;
  update shift_swaps set statut = case when p_ok then 'valide' else 'refuse' end, decided_by = auth.uid() where id = w.id;
  select jsonb_agg(jsonb_build_object('users', jsonb_build_array(u),
    'title', case when p_ok then 'Échange validé' else 'Échange refusé' end,
    'body', to_char(s.work_date, 'DD/MM') || ' ' || to_char(s.debut, 'HH24:MI') || '–' || to_char(s.fin, 'HH24:MI')
            || case when p_ok then case when u = w.to_user then ' : ce créneau est maintenant à toi.' else ' : tu n''as plus ce créneau.' end
                    else ' : le créneau reste à ' || (select prenom from profiles where id = w.from_user) || '.' end,
    'url', '#planning', 'tag', 'swap-' || w.id))
  into items from unnest(array[w.from_user, w.to_user]) u;
  perform push_notes(items);
end $$;

create or replace function public.swap_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update shift_swaps set statut = 'annule'
  where id = p_id and statut in ('ouvert','accepte')
    and (from_user = auth.uid() or public.manages_site(site_id));
  if not found then raise exception 'Impossible d''annuler'; end if;
end $$;

revoke execute on function public.swaps(), public.swap_offer(uuid, text), public.swap_take(uuid),
  public.swap_decide(uuid, boolean), public.swap_cancel(uuid) from public, anon;
grant execute on function public.swaps(), public.swap_offer(uuid, text), public.swap_take(uuid),
  public.swap_decide(uuid, boolean), public.swap_cancel(uuid) to authenticated;
-- select cron.schedule('rappels-pointage', '*/5 * * * *', 'select public.rappels_pointage()');

-- Compte administrateur (Rahim) : rôle 'admin', créé via admin-users action "admin" (BOOTSTRAP_SECRET).
-- Caché de l'Équipe et du planning ; ne voit que ses messages ; les patrons peuvent lui répondre.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('patron','responsable','employe','admin'));

-- L'expéditeur voit les destinataires de ses messages (et qui a lu), même sans gérer ces personnes (ex. compte admin).
create or replace function public.is_sender(msg uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from messages where id = msg and sender_id = auth.uid());
$$;
alter policy mr_read on public.message_recipients
  using (user_id = auth.uid() or public.manages_user(user_id) or public.is_sender(message_id));

-- Pastille de l'icône (fonction push) : messages non lus + absences et demandes à traiter.
create or replace function public.badge_count(u uuid) returns int
language sql stable security definer set search_path = public as $$
  with me as (select * from profiles where id = u)
  select (
    (select count(*) from message_recipients r where r.user_id = u and r.read_at is null and not coalesce(r.masque, false))
    + coalesce((select count(*) from absences a, me where me.role in ('patron','responsable') and a.statut = 'en_attente' and a.user_id <> u
                and (me.role = 'patron' or a.site_id = me.site_id)), 0)
    + coalesce((select count(*) from requests q, me where me.role in ('patron','responsable') and q.statut = 'ouverte' and q.user_id <> u
                and (me.role = 'patron' or q.site_id = me.site_id)), 0)
  )::int;
$$;
revoke execute on function public.badge_count(uuid) from public, anon, authenticated;

-- Vidéo surprise (demande Rahim, 2026-12-07) : adresse d'une vidéo jouée une seule fois à l'ouverture, puis effacée.
alter table public.profiles add column if not exists surprise text;
create or replace function public.surprise_vue() returns void
language sql security definer set search_path = public as $$
  update profiles set surprise = null where id = auth.uid();
$$;
revoke execute on function public.surprise_vue() from public, anon;
grant execute on function public.surprise_vue() to authenticated;

-- v2026-12-07.12 : le compte administrateur voit et corrige tout (comme un patron),
-- mais n'écrit qu'aux patrons et ne répond pas aux absences / demandes (ces réponses partent aux employés).
-- Appliqué sur le projet via migrations : admin_full_access, admin_staff_dir_and_msg_guard, admin_no_staff_replies.
--   manages_site(s)   : role in ('patron','admin') ou responsable de s
--   busy_slots / staff_directory : my_role() in ('patron','responsable','admin')
--   rq_read           : ... or my_role() in ('patron','admin') ...
--   rq_update / ab_update : excluent my_role() = 'admin'
--   decide_absence / answer_request : refusent l'admin
--   send_message      : l'admin ne peut viser que 'un' (can_message => patrons) ou 'patron'

-- v2026-12-07.14 : horaires des boutiques (migration sites_horaires) ; sites_patron autorise aussi l'admin.
-- sites.horaires = {"ouverture":"14:30","fermeture":{"0":"01:00",…,"6":"02:00"}} (0 = dimanche ; après minuit = nuit suivante).

-- v2026-12-07.15 : saisie après coup par l'employé (migrations ts_self_window*) :
-- ts_open_day(d) = d entre le 1er du mois (mois précédent pendant les 7 premiers jours) et aujourd'hui (Paris), jamais avant le 2026-12-01.
-- ts_insert / ts_update (branche employé) exigent ts_open_day(work_date) ; les responsables et patrons ne sont pas limités.

-- v2026-12-07.16 : suppression d'une feuille d'heures par un patron ou l'administrateur (migration ts_remove_patron) :
-- policy ts_remove on timesheets for delete using (my_role() in ('patron','admin')).

-- Actualités (v2026-12-08.4, demande Rahim) : publiées par les patrons et l'admin, affichées sur fond jaune
-- à l'Accueil des employés et responsables (toutes boutiques ou une seule) jusqu'à leur date de fin.
create table if not exists public.news (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete set null,
  author_nom text not null default '',
  titre text not null check (length(titre) between 1 and 120),
  corps text not null default '' check (length(corps) <= 2000),
  site_id text references public.sites(id),         -- null = toutes les boutiques
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists news_expires on public.news (expires_at);
alter table public.news enable row level security;

-- Patrons et admin : tout voir et tout gérer. Les autres : seulement les actualités en cours de leur boutique.
create policy news_read on public.news for select to authenticated using (
  public.my_role() in ('patron','admin')
  or (expires_at > now() and (site_id is null or site_id = public.my_site())));
create policy news_insert on public.news for insert to authenticated with check (
  public.my_role() in ('patron','admin') and author_id = auth.uid());
create policy news_update on public.news for update to authenticated
  using (public.my_role() in ('patron','admin')) with check (public.my_role() in ('patron','admin'));
create policy news_remove on public.news for delete to authenticated using (public.my_role() in ('patron','admin'));
grant select, insert, update, delete on public.news to authenticated;

-- L'auteur est toujours la personne connectée (nom repris de son profil).
create or replace function public.news_author() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.author_nom := coalesce((select prenom from profiles where id = auth.uid()), '');
    new.created_at := now();
  else
    new.author_id := old.author_id; new.author_nom := old.author_nom; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.news_author() from public, anon, authenticated;
create trigger news_author before insert or update on public.news for each row execute function public.news_author();

-- Notification « Nouvelle actualité » aux employés et responsables concernés (pas aux patrons ni à l'admin).
create or replace function public.push_on_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare u jsonb;
begin
  select jsonb_agg(p.id) into u from profiles p
  where p.actif and p.role in ('employe','responsable') and p.id <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and (new.site_id is null or p.site_id = new.site_id);
  if u is not null then
    perform push_hook(jsonb_build_object('type', 'notes', 'items', jsonb_build_array(jsonb_build_object(
      'users', u, 'title', 'Nouvelle actualité',
      'body', 'Nouvelle actualité envoyée par ' || coalesce(nullif(new.author_nom, ''), 'un patron') || ' sur votre page d''accueil',
      'url', '#accueil', 'tag', 'news-' || new.id))));
  end if;
  return null;
end $$;
revoke execute on function public.push_on_news() from public, anon, authenticated;
create trigger push_news_ins after insert on public.news for each row execute function public.push_on_news();
alter publication supabase_realtime add table public.news;

-- Remplacement sur un horaire précis (v2026-12-08.5, demande Rahim) : sont prévenus les employés
-- dont le planning ne chevauche pas l'horaire demandé (ex. 13:30–20:00 : quelqu'un en 20:00–00:00 est libre).
-- Bords qui se touchent = pas de chevauchement. Sans horaire : ceux qui ne travaillent pas du tout ce jour-là.
create or replace function public.busy_on(p_user uuid, p_date date, p_debut time, p_fin time) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from shifts s
    where s.user_id = p_user and s.work_date = p_date
      and (p_debut is null or p_fin is null or (
        extract(epoch from s.debut) / 60 < (extract(epoch from p_fin) / 60 + case when p_fin <= p_debut then 1440 else 0 end)
        and extract(epoch from p_debut) / 60 < (extract(epoch from s.fin) / 60 + case when s.fin <= s.debut then 1440 else 0 end))))
  or (p_debut is not null and p_fin is not null and exists (    -- service de la veille qui finit après minuit
    select 1 from shifts s
    where s.user_id = p_user and s.work_date = p_date - 1 and s.fin < s.debut and p_debut < s.fin))
  or exists (select 1 from absences a where a.user_id = p_user and a.statut in ('acceptee','signalee')
             and p_date between a.date_debut and a.date_fin)
$$;
revoke execute on function public.busy_on(uuid, date, time, time) from public, anon, authenticated;

create or replace function public.send_replacement(titre text, corps text, p_site text, p_date date, p_debut time, p_fin time)
returns integer language plpgsql security definer set search_path = public as $$
declare
  me profiles;
  msg_id uuid;
  n int;
begin
  select * into me from profiles where id = auth.uid() and actif;
  if me is null or me.role not in ('patron','responsable') then raise exception 'Accès refusé'; end if;
  if p_date is null then raise exception 'Date manquante'; end if;
  if me.role <> 'patron' then p_site := me.site_id; end if;
  insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id)
  values (me.id, me.prenom, 'dispo', titre, corps, p_date, coalesce(p_site, me.site_id)) returning id into msg_id;
  insert into message_recipients (message_id, user_id)
  select msg_id, p.id from profiles p
  where p.actif and p.id <> me.id and p.role = 'employe' and public.manages_site(p.site_id)
    and (p_site is null or p.site_id = p_site)
    and not public.busy_on(p.id, p_date, p_debut, p_fin);
  select count(*) into n from message_recipients where message_id = msg_id;
  if n = 0 then raise exception 'Aucun destinataire'; end if;
  return n;
end $$;
revoke execute on function public.send_replacement(text, text, text, date, time, time) from public, anon;
grant execute on function public.send_replacement(text, text, text, date, time, time) to authenticated;
-- v2026-12-08.6 (demande Rahim) : remplaçant libre au moins 2 h d'affilée sur le créneau + renfort Lille ⇄ Roubaix.
alter table public.messages add column if not exists slot_debut time;
alter table public.messages add column if not exists slot_fin time;
alter table public.messages add column if not exists dispo_site text;      -- boutique visée par la recherche (null = toutes)
alter table public.messages add column if not exists parent_id uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists extended boolean not null default false;

-- Plus longue plage libre (en minutes) d'une personne dans le créneau demandé, en tenant compte de ses services
-- du jour, du service de la veille qui finit après minuit et de celui du lendemain si le créneau passe minuit.
create or replace function public.free_span(p_user uuid, p_date date, p_debut time, p_fin time) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  x int := extract(epoch from p_debut)::int / 60;
  y int := extract(epoch from p_fin)::int / 60;
  cur int; best int := 0; r record;
begin
  if y <= x then y := y + 1440; end if;
  cur := x;
  for r in
    select a, b from (
      select extract(epoch from s.debut)::int / 60 + off as a,
             extract(epoch from s.fin)::int / 60 + off + case when s.fin <= s.debut then 1440 else 0 end as b
      from shifts s cross join lateral (select (s.work_date - p_date) * 1440 as off) o
      where s.user_id = p_user and s.work_date between p_date - 1 and p_date + 1
    ) t where b > x and a < y order by a
  loop
    if r.a > cur then best := greatest(best, r.a - cur); end if;
    cur := greatest(cur, r.b);
  end loop;
  if y > cur then best := greatest(best, y - cur); end if;
  return best;
end $$;
revoke execute on function public.free_span(uuid, date, time, time) from public, anon, authenticated;

-- Peut-on proposer le remplacement à cette personne ? Pas d'absence, et : sans horaire, aucun service ce jour-là ;
-- avec horaire, au moins 2 h libres d'affilée sur le créneau (ou tout le créneau s'il dure moins de 2 h).
create or replace function public.can_replace(p_user uuid, p_date date, p_debut time, p_fin time) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from absences a where a.user_id = p_user and a.statut in ('acceptee','signalee')
                     and p_date between a.date_debut and a.date_fin)
    and case when p_debut is null or p_fin is null
      then not exists (select 1 from shifts s where s.user_id = p_user and s.work_date = p_date)
      else public.free_span(p_user, p_date, p_debut, p_fin) >= least(120,
             case when p_fin > p_debut then extract(epoch from p_fin - p_debut)::int / 60
                  else 1440 - extract(epoch from p_debut - p_fin)::int / 60 end)
    end
$$;
revoke execute on function public.can_replace(uuid, date, time, time) from public, anon, authenticated;

create or replace function public.send_replacement(titre text, corps text, p_site text, p_date date, p_debut time, p_fin time)
returns integer language plpgsql security definer set search_path = public as $$
declare
  me profiles;
  msg_id uuid;
  n int;
begin
  select * into me from profiles where id = auth.uid() and actif;
  if me is null or me.role not in ('patron','responsable') then raise exception 'Accès refusé'; end if;
  if p_date is null then raise exception 'Date manquante'; end if;
  if me.role <> 'patron' then p_site := me.site_id; end if;
  insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id, slot_debut, slot_fin, dispo_site)
  values (me.id, me.prenom, 'dispo', titre, corps, p_date, coalesce(p_site, me.site_id), p_debut, p_fin, p_site) returning id into msg_id;
  insert into message_recipients (message_id, user_id)
  select msg_id, p.id from profiles p
  where p.actif and p.id <> me.id and p.role = 'employe' and public.manages_site(p.site_id)
    and (p_site is null or p.site_id = p_site)
    and public.can_replace(p.id, p_date, p_debut, p_fin);
  select count(*) into n from message_recipients where message_id = msg_id;
  if n = 0 then raise exception 'Aucun destinataire'; end if;
  return n;
end $$;

-- Renfort automatique : quand tous les employés de Lille sollicités ont répondu Non, la demande part
-- aux employés libres de Roubaix (et inversement). Une seule fois par demande ; Lens n'est pas concerné.
create or replace function public.dispo_extend() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m messages; other text; new_id uuid; n int;
begin
  if new.reponse is distinct from 'non' or old.reponse is not distinct from new.reponse then return null; end if;
  select * into m from messages where id = new.message_id for update;
  if m.kind <> 'dispo' or m.extended or m.parent_id is not null or m.dispo_site not in ('lille','roubaix') then return null; end if;
  if exists (select 1 from message_recipients r where r.message_id = m.id and r.reponse is distinct from 'non') then return null; end if;
  update messages set extended = true where id = m.id;
  other := case m.dispo_site when 'lille' then 'roubaix' else 'lille' end;
  select count(*) into n from profiles p
  where p.actif and p.role = 'employe' and p.site_id = other and p.id <> coalesce(m.sender_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and public.can_replace(p.id, m.ref_date, m.slot_debut, m.slot_fin);
  if n > 0 then
    insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id, slot_debut, slot_fin, dispo_site, parent_id, extended)
    values (m.sender_id, m.sender_nom, 'dispo', m.titre || ' (renfort ' || initcap(m.dispo_site) || ')', m.corps, m.ref_date, other,
            m.slot_debut, m.slot_fin, other, m.id, true)
    returning id into new_id;
    insert into message_recipients (message_id, user_id)
    select new_id, p.id from profiles p
    where p.actif and p.role = 'employe' and p.site_id = other and p.id <> coalesce(m.sender_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and public.can_replace(p.id, m.ref_date, m.slot_debut, m.slot_fin);
  end if;
  if m.sender_id is not null then
    perform push_hook(jsonb_build_object('type', 'notes', 'items', jsonb_build_array(jsonb_build_object(
      'users', jsonb_build_array(m.sender_id),
      'title', 'Personne de ' || initcap(m.dispo_site) || ' n''est dispo',
      'body', case when n > 0 then 'La demande du ' || to_char(m.ref_date, 'DD/MM') || ' est partie à ' || n || ' employé(s) de ' || initcap(other) || '.'
                   else 'Aucun employé de ' || initcap(other) || ' n''est libre non plus le ' || to_char(m.ref_date, 'DD/MM') || '.' end,
      'url', '#messages/envoyes', 'tag', 'ext-' || m.id))));
  end if;
  return null;
end $$;
revoke execute on function public.dispo_extend() from public, anon, authenticated;
create trigger dispo_extend after update of reponse on public.message_recipients for each row execute function public.dispo_extend();
-- v2026-12-08.7 (demande Rahim) : confirmer un volontaire de remplacement + alerte la veille si rien n'est pourvu.
alter table public.messages add column if not exists pourvu_par uuid references public.profiles(id) on delete set null;
alter table public.messages add column if not exists pourvu_at timestamptz;
alter table public.messages add column if not exists alerte_veille boolean not null default false;

-- Confirmer : crée le créneau au planning, marque la demande (et son renfort) comme pourvue,
-- prévient la personne choisie (message « Info ») et les autres sollicités (notification).
create or replace function public.dispo_confirm(p_msg uuid, p_user uuid, p_site text, p_debut time, p_fin time)
returns void language plpgsql security definer set search_path = public as $$
declare
  me profiles; m messages; root uuid; u profiles; others jsonb;
begin
  select * into me from profiles where id = auth.uid() and actif;
  if me is null or me.role not in ('patron','responsable','admin') then raise exception 'Accès refusé'; end if;
  select * into m from messages where id = p_msg and kind = 'dispo';
  if m is null then raise exception 'Demande introuvable'; end if;
  root := coalesce(m.parent_id, m.id);
  if p_site is null or not public.manages_site(p_site) then raise exception 'Accès refusé'; end if;
  perform 1 from messages where id = root for update;
  if exists (select 1 from messages where id = root and pourvu_par is not null) then raise exception 'Ce remplacement est déjà pourvu'; end if;
  if not exists (select 1 from message_recipients r join messages x on x.id = r.message_id
                 where (x.id = root or x.parent_id = root) and r.user_id = p_user and r.reponse = 'oui') then
    raise exception 'Cette personne n''a pas répondu Oui'; end if;
  if p_debut is null or p_fin is null then raise exception 'Horaire manquant'; end if;
  select * into u from profiles where id = p_user;

  insert into shifts (user_id, site_id, work_date, debut, fin, poste) values (p_user, p_site, m.ref_date, p_debut, p_fin, 'Remplacement');
  update messages set pourvu_par = p_user, pourvu_at = now() where id = root or parent_id = root;

  with nm as (insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id)
    values (me.id, me.prenom, 'systeme', 'Remplacement confirmé',
            'C''est confirmé : tu remplaces le ' || to_char(m.ref_date, 'DD/MM') || ' de ' || to_char(p_debut, 'HH24:MI') || ' à ' || to_char(p_fin, 'HH24:MI')
            || ' à ' || initcap(p_site) || '. Le créneau est ajouté à ton planning. Merci !', m.ref_date, p_site) returning id)
  insert into message_recipients (message_id, user_id) select nm.id, p_user from nm;

  select jsonb_agg(distinct r.user_id) into others from message_recipients r join messages x on x.id = r.message_id
  where (x.id = root or x.parent_id = root) and r.user_id <> p_user and r.reponse is distinct from 'non';
  if others is not null then
    perform push_notes(jsonb_build_array(jsonb_build_object('users', others, 'title', 'Remplacement pourvu',
      'body', 'Le remplacement du ' || to_char(m.ref_date, 'DD/MM') || ' est pourvu. Merci pour ta réponse !', 'url', '#messages/recus', 'tag', 'pourvu-' || root)));
  end if;
end $$;
revoke execute on function public.dispo_confirm(uuid, uuid, text, time, time) from public, anon;
grant execute on function public.dispo_confirm(uuid, uuid, text, time, time) to authenticated;

-- Pas de renfort automatique pour une demande déjà pourvue.
create or replace function public.dispo_extend() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m messages; other text; new_id uuid; n int;
begin
  if new.reponse is distinct from 'non' or old.reponse is not distinct from new.reponse then return null; end if;
  select * into m from messages where id = new.message_id for update;
  if m.kind <> 'dispo' or m.extended or m.parent_id is not null or m.pourvu_par is not null or m.dispo_site not in ('lille','roubaix') then return null; end if;
  if exists (select 1 from message_recipients r where r.message_id = m.id and r.reponse is distinct from 'non') then return null; end if;
  update messages set extended = true where id = m.id;
  other := case m.dispo_site when 'lille' then 'roubaix' else 'lille' end;
  select count(*) into n from profiles p
  where p.actif and p.role = 'employe' and p.site_id = other and p.id <> coalesce(m.sender_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and public.can_replace(p.id, m.ref_date, m.slot_debut, m.slot_fin);
  if n > 0 then
    insert into messages (sender_id, sender_nom, kind, titre, corps, ref_date, site_id, slot_debut, slot_fin, dispo_site, parent_id, extended)
    values (m.sender_id, m.sender_nom, 'dispo', m.titre || ' (renfort ' || initcap(m.dispo_site) || ')', m.corps, m.ref_date, other,
            m.slot_debut, m.slot_fin, other, m.id, true)
    returning id into new_id;
    insert into message_recipients (message_id, user_id)
    select new_id, p.id from profiles p
    where p.actif and p.role = 'employe' and p.site_id = other and p.id <> coalesce(m.sender_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and public.can_replace(p.id, m.ref_date, m.slot_debut, m.slot_fin);
  end if;
  if m.sender_id is not null then
    perform push_hook(jsonb_build_object('type', 'notes', 'items', jsonb_build_array(jsonb_build_object(
      'users', jsonb_build_array(m.sender_id),
      'title', 'Personne de ' || initcap(m.dispo_site) || ' n''est dispo',
      'body', case when n > 0 then 'La demande du ' || to_char(m.ref_date, 'DD/MM') || ' est partie à ' || n || ' employé(s) de ' || initcap(other) || '.'
                   else 'Aucun employé de ' || initcap(other) || ' n''est libre non plus le ' || to_char(m.ref_date, 'DD/MM') || '.' end,
      'url', '#messages/envoyes', 'tag', 'ext-' || m.id))));
  end if;
  return null;
end $$;

-- Alerte la veille à midi (heure de Paris) : à tous les patrons, pour chaque demande de remplacement
-- du lendemain toujours pas pourvue (en précisant s'il y a des volontaires à confirmer). Une seule fois par demande.
create or replace function public.alerte_remplacements() returns void
language plpgsql security definer set search_path = public as $$
declare
  t timestamp := now() at time zone 'Europe/Paris';
  bosses jsonb; items jsonb;
begin
  if extract(hour from t) <> 12 then return; end if;
  select jsonb_agg(id) into bosses from profiles where actif and role = 'patron';
  if bosses is null then return; end if;
  with d as (
    select m.id, m.titre, m.ref_date, m.slot_debut, m.slot_fin, coalesce(m.dispo_site, m.site_id) site,
      (select count(*) from message_recipients r join messages x on x.id = r.message_id
        where (x.id = m.id or x.parent_id = m.id) and r.reponse = 'oui') oui
    from messages m
    where m.kind = 'dispo' and m.parent_id is null and m.pourvu_par is null and not m.alerte_veille
      and m.ref_date = (t::date + 1)),
  up as (update messages set alerte_veille = true where id in (select id from d))
  select jsonb_agg(jsonb_build_object('users', bosses,
    'title', 'Remplacement non pourvu demain · ' || coalesce(initcap(site), ''),
    'body', to_char(ref_date, 'DD/MM') || coalesce(' de ' || to_char(slot_debut, 'HH24:MI') || ' à ' || to_char(slot_fin, 'HH24:MI'), '')
            || case when oui > 0 then ' : ' || oui || ' volontaire(s) à confirmer dans Messages > Envoyés.' else ' : personne n''a accepté pour l''instant.' end,
    'url', '#messages/envoyes', 'tag', 'veille-' || id)) into items from d;
  if items is not null then perform push_notes(items); end if;
end $$;
revoke execute on function public.alerte_remplacements() from public, anon, authenticated;
select cron.schedule('alerte-remplacements', '0 * * * *', 'select public.alerte_remplacements()');
-- ============ COPILOTE AUTONOME (demande Rahim, 2026-12-08) ============
-- Demandes d'amélioration envoyées depuis l'appli, traitées par Claude.
-- Phase de test : seulement le compte administrateur (copilote_config.roles).
create table if not exists public.copilote_config (
  id      int primary key default 1 check (id = 1),
  roles   text[] not null default '{admin}',
  secret  text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
insert into public.copilote_config (id) values (1) on conflict do nothing;
alter table public.copilote_config enable row level security;
revoke all on public.copilote_config from anon, authenticated;

create table if not exists public.copilote (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id),
  nature      text not null check (nature in ('modification','fonctionnalite','erreur','aide')),
  titre       text not null check (length(titre) between 3 and 120),
  corps       text not null check (length(corps) between 10 and 4000),
  nb_captures int not null default 0 check (nb_captures between 0 and 3),
  statut      text not null default 'en_attente' check (statut in ('en_attente','en_cours','traitee','envoyee_rahim')),
  reponse     text,
  notifie_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.copilote enable row level security;

create table if not exists public.copilote_captures (
  demande_id bigint not null references public.copilote(id) on update cascade,
  n          int not null check (n between 1 and 3),
  data       text not null check (length(data) < 1500000 and data like 'data:image/%'),
  primary key (demande_id, n)
);
alter table public.copilote_captures enable row level security;

-- Le compte a-t-il accès au Copilote ?
create or replace function public.copilote_on() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p, copilote_config c
    where p.id = auth.uid() and p.actif and p.role = any(c.roles));
$$;
revoke execute on function public.copilote_on() from public, anon;
grant execute on function public.copilote_on() to authenticated;

create policy copi_read on public.copilote for select to authenticated using (user_id = auth.uid());
create policy copi_ins on public.copilote for insert to authenticated
  with check (user_id = auth.uid() and statut = 'en_attente' and reponse is null and notifie_at is null and public.copilote_on());
revoke update, truncate, references, trigger on public.copilote from anon, authenticated;
revoke delete on public.copilote from anon, authenticated;

create policy copi_cap_read on public.copilote_captures for select to authenticated
  using (exists (select 1 from copilote d where d.id = demande_id and d.user_id = auth.uid()));
create policy copi_cap_ins on public.copilote_captures for insert to authenticated
  with check (exists (select 1 from copilote d where d.id = demande_id and d.user_id = auth.uid()
    and d.statut = 'en_attente' and d.created_at > now() - interval '30 minutes'));
revoke update, truncate, references, trigger on public.copilote_captures from anon, authenticated;
revoke delete on public.copilote_captures from anon, authenticated;

-- Tutoriel du Copilote : « ne me le montre plus »
alter table public.profiles add column if not exists copilote_tuto boolean not null default false;
create or replace function public.copilote_tuto_vu() returns void
language sql security definer set search_path = public as $$
  update profiles set copilote_tuto = true where id = auth.uid();
$$;
revoke execute on function public.copilote_tuto_vu() from public, anon;
grant execute on function public.copilote_tuto_vu() to authenticated;

-- Compteur pour la surveillance automatique (clé secrète, ne renvoie que des nombres).
-- Les nouvelles demandes ne sont comptées « nouvelles » qu'une fois (notifie_at).
create or replace function public.copilote_ping(p_secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nb int; nv int;
begin
  if p_secret is null or p_secret <> (select secret from copilote_config where id = 1) then
    raise exception 'refusé';
  end if;
  select count(*) into nb from copilote where statut = 'en_attente';
  with x as (update copilote set notifie_at = now() where statut = 'en_attente' and notifie_at is null returning 1)
  select count(*) into nv from x;
  return jsonb_build_object('attente', nb, 'nouvelles', nv);
end $$;
revoke execute on function public.copilote_ping(text) from public;
grant execute on function public.copilote_ping(text) to anon, authenticated;

-- Captures d'une demande (pour le traitement, même clé secrète).
create or replace function public.copilote_captures_dump(p_secret text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or p_secret <> (select secret from copilote_config where id = 1) then
    raise exception 'refusé';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('n', n, 'data', data) order by n) from copilote_captures where demande_id = p_id), '[]'::jsonb);
end $$;
revoke execute on function public.copilote_captures_dump(text, bigint) from public;
grant execute on function public.copilote_captures_dump(text, bigint) to anon, authenticated;

-- Notification à l'auteur quand le statut change.
create or replace function public.copilote_on_statut() returns trigger
language plpgsql security definer set search_path = public as $$
declare b text;
begin
  new.updated_at := now();
  if new.statut is distinct from old.statut then
    b := case new.statut when 'en_cours' then 'Modification en cours.'
                         when 'traitee' then 'Traitée'
                         when 'envoyee_rahim' then 'Demande envoyée à Rahim.' end;
    if b is not null then
      perform push_notes(jsonb_build_array(jsonb_build_object('users', jsonb_build_array(new.user_id),
        'title', 'Copilote : ' || left(new.titre, 60), 'body', b, 'url', '#copilote', 'tag', 'copilote-' || new.id)));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.copilote_on_statut() from public, anon, authenticated;
create trigger copilote_statut before update on public.copilote for each row execute function public.copilote_on_statut();
-- Copilote : compteur public en lecture seule (pas de secret côté GitHub) + jeton court pour les captures.
alter table public.copilote_config add column if not exists jeton text, add column if not exists jeton_exp timestamptz;
revoke execute on function public.copilote_ping(text) from anon, authenticated;
create or replace function public.copilote_etat() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('attente', count(*), 'dernier', coalesce(max(id), 0)) from copilote where statut = 'en_attente';
$$;
revoke execute on function public.copilote_etat() from public;
grant execute on function public.copilote_etat() to anon, authenticated;
create or replace function public.copilote_captures_dump(p_secret text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or not exists (select 1 from copilote_config where id = 1 and jeton = p_secret and jeton_exp > now()) then
    raise exception 'refusé';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('n', n, 'data', data) order by n) from copilote_captures where demande_id = p_id), '[]'::jsonb);
end $$;
-- Copie immédiate de chaque demande Copilote dans la boîte de l'administrateur (Rahim).
create or replace function public.copilote_copie() returns trigger
language plpgsql security definer set search_path = public as $$
declare mid uuid; auteur text;
begin
  select prenom || coalesce(' ' || nullif(nom, ''), '') into auteur from profiles where id = new.user_id;
  insert into messages (sender_id, sender_nom, kind, titre, corps)
  values (null, 'Copilote autonome', 'systeme', 'Copilote #' || new.id || ' : ' || new.titre,
    'De : ' || coalesce(auteur, '?') || E'\n' ||
    'Nature : ' || case new.nature when 'modification' then 'Demander une modification'
      when 'fonctionnalite' then 'Demander une nouvelle fonctionnalité' when 'erreur' then 'Signaler une erreur à corriger'
      else 'Demander de l''aide à propos de l''appli' end || E'\n' ||
    case when new.nb_captures > 0 then 'Captures : ' || new.nb_captures || E'\n' else '' end || E'\n' || new.corps)
  returning id into mid;
  insert into message_recipients (message_id, user_id)
  select mid, id from profiles where role = 'admin' and actif;
  return null;
exception when others then return null;
end $$;
revoke execute on function public.copilote_copie() from public, anon, authenticated;
create trigger copilote_copie after insert on public.copilote for each row execute function public.copilote_copie();
-- Réveil immédiat de Claude : commentaire sur la PR « boîte aux lettres » dès qu'une demande arrive.
-- Actif seulement quand Rahim a collé un jeton GitHub (fine-grained, dépôt bubble-ice-equipe, Pull requests: write).
alter table public.copilote_config add column if not exists gh_token text;
create or replace function public.copilote_reveil() returns trigger
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select gh_token into t from copilote_config where id = 1;
  if t is null or t = '' then return null; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/Omegarahim/bubble-ice-equipe/issues/1/comments',
    body := jsonb_build_object('body', 'Copilote : nouvelle demande #' || new.id || ' (réveil immédiat).'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || t, 'User-Agent', 'bubble-ice-copilote', 'X-GitHub-Api-Version', '2022-11-28'));
  update copilote set notifie_at = now() where id = new.id;
  return null;
exception when others then return null;
end $$;
revoke execute on function public.copilote_reveil() from public, anon, authenticated;
create trigger copilote_reveil after insert on public.copilote for each row execute function public.copilote_reveil();

-- v2026-12-08.16 (demande Rahim) : actualités « patrons seulement » (compte Admin), réponse possible des patrons.
-- news.cible 'equipe' | 'patrons' ; policies news_read/insert/update/remove modifiées ; push_on_news envoie aux patrons si cible = 'patrons'.

-- Alerte « notifications pas activées » (demande Rahim, 2026-12-12) : l'écran s'affiche à chaque ouverture
-- tant que le téléphone n'est pas abonné ; alerte_notif_apercu = le montrer une fois quand même (aperçu).
alter table public.profiles add column if not exists alerte_notif_apercu boolean not null default false;
create or replace function public.alerte_notif_vue() returns void
language sql security definer set search_path = public as $$
  update profiles set alerte_notif_apercu = false where id = auth.uid();
$$;
revoke execute on function public.alerte_notif_vue() from public, anon;
grant execute on function public.alerte_notif_vue() to authenticated;

-- Chiffre d'affaires du jour par boutique (demande Rahim 2026-12-19, v2026-12-19.1) : patrons + admin UNIQUEMENT.
-- Employés/responsables : aucune ligne visible (RLS) ; anon : aucun droit. Auteur forcé par trigger ca_auteur.
create table if not exists public.chiffre_affaires (
  site_id text not null references public.sites(id), jour date not null,
  especes numeric(10,2) not null default 0 check (especes >= 0 and especes < 1000000),
  cb numeric(10,2) not null default 0 check (cb >= 0 and cb < 1000000),
  note text check (char_length(note) <= 300), saisi_par uuid references public.profiles(id), saisi_nom text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key (site_id, jour));
alter table public.chiffre_affaires enable row level security;
revoke all on public.chiffre_affaires from public, anon;
create policy ca_read on public.chiffre_affaires for select to authenticated using (public.my_role() in ('patron','admin'));
create policy ca_insert on public.chiffre_affaires for insert to authenticated with check (public.my_role() in ('patron','admin'));
create policy ca_update on public.chiffre_affaires for update to authenticated using (public.my_role() in ('patron','admin')) with check (public.my_role() in ('patron','admin'));
create policy ca_remove on public.chiffre_affaires for delete to authenticated using (public.my_role() in ('patron','admin'));
grant select, insert, update, delete on public.chiffre_affaires to authenticated;
-- ca_auteur() : saisi_par = auth.uid(), saisi_nom = prénom, horodatage (voir migration chiffre_affaires).
alter publication supabase_realtime add table public.chiffre_affaires;

-- v2026-12-20.1 (demande Rahim) : CA ouvert aux responsables pour LEUR boutique seulement.
-- ca_access(site) = patron/admin, ou responsable dont profiles.site_id = site. Policies ca_* modifiées (alter policy) pour l'utiliser.
-- push_on_ca() (trigger push_ca, insert/update si le total change) : push aux patrons actifs (sauf l'auteur)
-- « Lens : Ryad a enregistré 1 234,50 € de CA total ce jour. Cliquer pour voir le détail » → #ca/<site>.
