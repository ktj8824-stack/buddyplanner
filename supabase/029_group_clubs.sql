-- =====================================================================
-- 029 내 모임 · 연단체 관리 (2026-12-26)
--  · group_clubs / group_club_members : 모임과 회원 명단 (만든 사람만 봄, 전화번호·연회비 포함)
--  · group_club_series                : 연단체 (매달 n째 주 요일 · 골프장 · 팀 수)
--  · group_events 에 모임 칸 추가     : 매달 라운딩은 지금의 단체 일정 그대로 씀
--  · 자리가 다 차면 '대기', 빈자리가 나면 대기 1번이 자동으로 들어감
--  모두 더하기만 함 (있던 단체 일정은 cap 이 비어 있어 예전과 똑같이 동작)
-- =====================================================================

create table if not exists public.group_clubs (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  owner_name text not null check (char_length(owner_name) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists group_clubs_owner_idx on public.group_clubs (owner_id);

create table if not exists public.group_club_members (
  id bigint generated always as identity primary key,
  club_id bigint not null references public.group_clubs(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  phone text,
  is_owner boolean not null default false,
  fee_year smallint,
  sort integer not null default 0,
  unique (club_id, name)
);

create table if not exists public.group_club_series (
  id bigint generated always as identity primary key,
  club_id bigint not null references public.group_clubs(id) on delete cascade,
  course jsonb not null,
  nth smallint, wd smallint, tee text not null, teams smallint not null,
  call_days smallint not null default 5,
  created_at timestamptz not null default now()
);
create index if not exists group_club_series_club_idx on public.group_club_series (club_id);

alter table public.group_clubs enable row level security;
alter table public.group_club_members enable row level security;
alter table public.group_club_series enable row level security;
revoke all on public.group_clubs, public.group_club_members, public.group_club_series from anon, authenticated;

alter table public.group_events
  add column if not exists club_id bigint references public.group_clubs(id) on delete set null,
  add column if not exists series_id bigint references public.group_club_series(id) on delete set null,
  add column if not exists cap smallint,
  add column if not exists call_days smallint,
  add column if not exists sent_at timestamptz,
  add column if not exists asked_at timestamptz,
  add column if not exists teams_sent_at timestamptz,
  add column if not exists listed_at timestamptz,
  add column if not exists roster_at timestamptz,
  add column if not exists swaps jsonb not null default '[]'::jsonb;
create index if not exists group_events_club_idx on public.group_events (club_id, round_date) where club_id is not null;

alter table public.group_members
  add column if not exists club_member_id bigint references public.group_club_members(id) on delete set null,
  add column if not exists is_guest boolean not null default false,
  add column if not exists wait_at timestamptz;
alter table public.group_members drop constraint if exists group_members_status_check;
alter table public.group_members add constraint group_members_status_check check (status in ('pending', 'yes', 'no', 'wait'));

-- ── 안쪽에서만 쓰는 함수 ──
create or replace function public._gc_owner(p_id bigint) returns public.group_clubs
language plpgsql stable security definer set search_path to '' as $$
declare c public.group_clubs; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'login_required'; end if;
  select * into c from public.group_clubs where id = p_id;
  if not found or c.owner_id <> uid then raise exception 'owner_only'; end if;
  return c;
end $$;

/* 한 사람의 답 바꾸기: 자리 수 지키기 · 대기 · 빈자리에 대기 1번 넣기 (행 잠금으로 동시에 눌러도 자리를 넘지 않음) */
create or replace function public._gc_answer(p_event bigint, p_member bigint, p_status text) returns text
language plpgsql security definer set search_path to '' as $$
declare e public.group_events; m public.group_members; w public.group_members; st text := p_status; n int;
begin
  select * into e from public.group_events where id = p_event for update;
  select * into m from public.group_members where id = p_member and event_id = p_event for update;
  if m.id is null then return null; end if;
  if p_status = 'yes' and m.status <> 'yes' and e.cap is not null then
    select count(*) into n from public.group_members where event_id = e.id and status = 'yes';
    if n >= e.cap then st := 'wait'; end if;
  end if;
  update public.group_members set status = st, responded_at = now(),
      wait_at = case when st = 'wait' then coalesce(wait_at, now()) else null end,
      team_no = case when e.club_id is not null and st <> 'yes' then null else team_no end
    where id = m.id;
  if e.club_id is not null and (m.status = 'yes') <> (st = 'yes') then
    update public.group_events set roster_at = now(), updated_at = now() where id = e.id;
  end if;
  if m.status = 'yes' and st <> 'yes' and e.cap is not null then
    select * into w from public.group_members where event_id = e.id and status = 'wait' and id <> m.id order by wait_at, id limit 1 for update;
    if w.id is not null then
      update public.group_members set status = 'yes', wait_at = null, team_no = m.team_no, transport = coalesce(transport, 'self') where id = w.id;
    end if;
    -- 만든 사람이 직접 바꾼 것이 아니면 만든 사람 화면에 알림으로 남김
    if auth.uid() is distinct from e.owner_id or w.id is not null then
      update public.group_events set swaps = (swaps || jsonb_build_array(jsonb_build_object('out', m.name, 'in', w.name, 'at', now()))) where id = e.id and jsonb_array_length(swaps) < 20;
    end if;
  end if;
  return st;
end $$;

-- ── 모임 ──
create or replace function public.gc_create(p_name text, p_owner_name text, p_members jsonb default '[]'::jsonb) returns json
language plpgsql security definer set search_path to '' as $$
declare uid uuid := auth.uid(); c public.group_clubs; own text := public._ge_clean_name(p_owner_name); nm text;
begin
  if uid is null then return json_build_object('ok', false, 'error', 'login_required'); end if;
  nm := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 20);
  if char_length(nm) < 1 then return json_build_object('ok', false, 'error', 'invalid_name'); end if;
  if own is null then return json_build_object('ok', false, 'error', 'invalid_owner_name'); end if;
  if (select count(*) from public.group_clubs where owner_id = uid) >= 20 then return json_build_object('ok', false, 'error', 'too_many'); end if;
  insert into public.group_clubs (owner_id, name, owner_name) values (uid, nm, own) returning * into c;
  insert into public.group_club_members (club_id, name, is_owner, sort) values (c.id, own, true, 0);
  perform public.gc_add_members(c.id, p_members);
  return json_build_object('ok', true, 'id', c.id);
end $$;

create or replace function public.gc_add_members(p_club bigint, p_members jsonb) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); x jsonb; nm text; ph text; n int; mx int; added int := 0; nid bigint;
begin
  if p_members is null or jsonb_typeof(p_members) <> 'array' or length(p_members::text) > 20000 then return json_build_object('ok', false, 'error', 'invalid_members'); end if;
  select count(*), coalesce(max(sort), 0) into n, mx from public.group_club_members where club_id = c.id;
  for x in select * from jsonb_array_elements(p_members) loop
    nm := public._ge_clean_name(x->>'name'); if nm is null then continue; end if;
    ph := public._ge_clean_phone(x->>'phone'); nid := null;
    if exists (select 1 from public.group_club_members where club_id = c.id and name = nm) then
      if ph is not null then update public.group_club_members set phone = ph where club_id = c.id and name = nm and phone is null; end if;
      continue;
    end if;
    exit when n + added >= 100;
    insert into public.group_club_members (club_id, name, phone, sort) values (c.id, nm, ph, mx + added + 1) returning id into nid;
    added := added + 1;
    -- 이미 참석 확인을 보낸 앞으로의 라운딩에도 이름을 넣음
    insert into public.group_members (event_id, name, phone, sort, club_member_id)
      select e.id, nm, ph, 500 + added, nid from public.group_events e
       where e.club_id = c.id and e.sent_at is not null and e.cancelled_at is null and e.round_date >= (now() at time zone 'Asia/Seoul')::date
      on conflict (event_id, name) do nothing;
  end loop;
  update public.group_clubs set updated_at = now() where id = c.id;
  return json_build_object('ok', true, 'added', added);
end $$;

create or replace function public.gc_set_member(p_club bigint, p_member bigint, p_name text, p_phone text) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); nm text := public._ge_clean_name(p_name); ph text := public._ge_clean_phone(p_phone);
begin
  if nm is null then return json_build_object('ok', false, 'error', 'invalid_name'); end if;
  if exists (select 1 from public.group_club_members where club_id = c.id and name = nm and id <> p_member) then return json_build_object('ok', false, 'error', 'name_exists'); end if;
  update public.group_club_members set name = nm, phone = ph where id = p_member and club_id = c.id;
  if not found then return json_build_object('ok', false, 'error', 'not_found'); end if;
  update public.group_clubs set owner_name = nm where id = c.id and exists (select 1 from public.group_club_members where id = p_member and is_owner);
  update public.group_members g set name = nm, phone = ph from public.group_events e
    where g.club_member_id = p_member and e.id = g.event_id and e.club_id = c.id and e.round_date >= (now() at time zone 'Asia/Seoul')::date
      and not exists (select 1 from public.group_members o where o.event_id = g.event_id and o.name = nm and o.id <> g.id);
  return json_build_object('ok', true);
end $$;

create or replace function public.gc_remove_member(p_club bigint, p_member bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); r record;
begin
  if not exists (select 1 from public.group_club_members where id = p_member and club_id = c.id and not is_owner) then return json_build_object('ok', false, 'error', 'not_found'); end if;
  -- 앞으로의 라운딩에서도 뺌 (참석이었으면 대기 1번이 들어감). 지난 기록은 그대로
  for r in select g.id, g.event_id from public.group_members g join public.group_events e on e.id = g.event_id
            where g.club_member_id = p_member and e.club_id = c.id and e.round_date >= (now() at time zone 'Asia/Seoul')::date order by g.event_id loop
    perform public._gc_answer(r.event_id, r.id, 'no');
    delete from public.group_members where id = r.id;
  end loop;
  delete from public.group_club_members where id = p_member;
  return json_build_object('ok', true);
end $$;

create or replace function public.gc_set_fee(p_club bigint, p_member bigint, p_paid boolean) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club);
begin
  update public.group_club_members set fee_year = case when p_paid then extract(year from now() at time zone 'Asia/Seoul')::int else null end where id = p_member and club_id = c.id;
  return json_build_object('ok', found);
end $$;

create or replace function public.gc_rename(p_club bigint, p_name text) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 20);
begin
  if char_length(nm) < 1 then return json_build_object('ok', false, 'error', 'invalid_name'); end if;
  update public.group_clubs set name = nm, updated_at = now() where id = c.id;
  update public.group_events set title = nm, updated_at = now() where club_id = c.id and round_date >= (now() at time zone 'Asia/Seoul')::date;
  return json_build_object('ok', true);
end $$;

/* 모임 지우기: 앞으로의 라운딩이 남아 있으면 먼저 취소 표시 (받은 회원 앱의 알람이 꺼지게) */
create or replace function public.gc_delete(p_club bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club);
begin
  delete from public.group_events where club_id = c.id and sent_at is null;
  update public.group_events set cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
    where club_id = c.id and round_date >= (now() at time zone 'Asia/Seoul')::date;
  delete from public.group_clubs where id = c.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.gc_my() returns json
language sql stable security definer set search_path to '' as $$
  select coalesce(json_agg(json_build_object('id', c.id, 'name', c.name, 'owner_name', c.owner_name,
      'members', (select count(*) from public.group_club_members m where m.club_id = c.id)::int,
      'series', (select count(*) from public.group_club_series s where s.club_id = c.id)::int) order by c.id), '[]'::json)
    from public.group_clubs c where auth.uid() is not null and c.owner_id = auth.uid();
$$;

create or replace function public.gc_view(p_club bigint) returns json
language plpgsql stable security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); y int := extract(year from now() at time zone 'Asia/Seoul')::int;
begin
  return json_build_object('ok', true, 'club', json_build_object('id', c.id, 'name', c.name, 'owner_name', c.owner_name, 'year', y,
    'members', coalesce((select json_agg(json_build_object('id', m.id, 'name', m.name, 'phone', m.phone, 'is_owner', m.is_owner, 'paid', coalesce(m.fee_year = y, false)) order by m.is_owner desc, m.sort, m.id)
                 from public.group_club_members m where m.club_id = c.id), '[]'::json),
    'series', coalesce((select json_agg(json_build_object('id', s.id, 'course', s.course, 'nth', s.nth, 'wd', s.wd, 'tee', s.tee, 'teams', s.teams, 'call_days', s.call_days,
                 'rounds', (select count(*) from public.group_events e where e.series_id = s.id and e.cancelled_at is null)::int) order by s.id)
                 from public.group_club_series s where s.club_id = c.id), '[]'::json),
    'rounds', coalesce((select json_agg(json_build_object('id', e.id, 'code', e.code, 'round_date', e.round_date, 'tee_off', e.tee_off, 'course_name', e.course->>'name',
                 'series_id', e.series_id, 'sent', e.sent_at is not null, 'cancelled', e.cancelled_at is not null,
                 'st', (select json_object_agg(g.club_member_id, g.status) from public.group_members g where g.event_id = e.id and g.club_member_id is not null)) order by e.round_date, e.tee_off)
                 from public.group_events e where e.club_id = c.id and e.round_date >= make_date(y, 1, 1)), '[]'::json)));
end $$;

-- ── 연단체: 날짜 목록을 받아 라운딩을 한 번에 만듦 ──
create or replace function public.gc_add_series(p_club bigint, p_course jsonb, p_dates date[], p_tee text, p_teams int, p_call_days int, p_nth int default null, p_wd int default null) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); s public.group_club_series; d date; crs jsonb; eid bigint; n int := 0; own public.group_club_members; first_code text; cd text;
        today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if p_course is null or jsonb_typeof(p_course) <> 'object' or coalesce(p_course->>'name', '') = '' or length(p_course::text) > 2000 then return json_build_object('ok', false, 'error', 'invalid_course'); end if;
  if coalesce(p_tee, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return json_build_object('ok', false, 'error', 'invalid_tee'); end if;
  if p_teams is null or p_teams not between 1 and 10 then return json_build_object('ok', false, 'error', 'invalid_teams'); end if;
  if coalesce(array_length(p_dates, 1), 0) not between 1 and 24 then return json_build_object('ok', false, 'error', 'invalid_dates'); end if;
  if exists (select 1 from unnest(p_dates) x where x is null or x < today or x > today + 550) then return json_build_object('ok', false, 'error', 'invalid_dates'); end if;
  if (select count(*) from public.group_club_series where club_id = c.id) >= 10 then return json_build_object('ok', false, 'error', 'too_many'); end if;
  crs := jsonb_build_object('name', left(p_course->>'name', 60), 'addr', left(coalesce(p_course->>'addr', ''), 120),
                            'lat', (p_course->>'lat')::float8, 'lng', (p_course->>'lng')::float8, 'id', left(coalesce(p_course->>'id', ''), 40));
  insert into public.group_club_series (club_id, course, nth, wd, tee, teams, call_days)
    values (c.id, crs, p_nth, p_wd, p_tee, p_teams, greatest(0, least(30, coalesce(p_call_days, 5)))) returning * into s;
  select * into own from public.group_club_members where club_id = c.id and is_owner limit 1;
  for d in select distinct x from unnest(p_dates) x order by x loop
    cd := left(replace(gen_random_uuid()::text, '-', ''), 16);
    insert into public.group_events (code, owner_id, title, course, round_date, tee_off, club_id, series_id, cap, call_days)
      values (cd, c.owner_id, c.name, crs, d, p_tee, c.id, s.id, p_teams * 4, s.call_days) returning id into eid;
    insert into public.group_members (event_id, name, is_owner, user_id, status, responded_at, sort, club_member_id, phone, transport)
      values (eid, own.name, true, c.owner_id, 'yes', now(), 0, own.id, own.phone, 'self');
    n := n + 1; first_code := coalesce(first_code, cd);
  end loop;
  return json_build_object('ok', true, 'id', s.id, 'rounds', n, 'code', first_code);
end $$;

/* 연단체 지우기: 아직 안 보낸 라운딩은 지우고, 보낸 라운딩은 취소로 남김 */
create or replace function public.gc_delete_series(p_club bigint, p_series bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare c public.group_clubs := public._gc_owner(p_club); today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if not exists (select 1 from public.group_club_series where id = p_series and club_id = c.id) then return json_build_object('ok', false, 'error', 'not_found'); end if;
  delete from public.group_events where series_id = p_series and club_id = c.id and sent_at is null;
  update public.group_events set cancelled_at = coalesce(cancelled_at, now()), updated_at = now() where series_id = p_series and club_id = c.id and round_date >= today;
  delete from public.group_club_series where id = p_series;
  return json_build_object('ok', true);
end $$;

-- ── 매달 라운딩 ──
/* 참석 확인 보내기: 그때의 회원 명단을 라운딩에 넣고 링크를 열어 줌 */
create or replace function public.gc_open(p_id bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id);
begin
  if e.club_id is null then return json_build_object('ok', false, 'error', 'not_club'); end if;
  insert into public.group_members (event_id, name, phone, sort, club_member_id)
    select e.id, m.name, m.phone, m.sort, m.id from public.group_club_members m where m.club_id = e.club_id and not m.is_owner
    on conflict (event_id, name) do nothing;
  update public.group_events set sent_at = coalesce(sent_at, now()), updated_at = now() where id = e.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.gc_mark(p_id bigint, p_key text) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id);
begin
  if p_key = 'asked' then update public.group_events set asked_at = now() where id = e.id;
  elsif p_key = 'teams' then update public.group_events set teams_sent_at = now() where id = e.id;
  elsif p_key = 'listed' then update public.group_events set listed_at = now() where id = e.id;
  elsif p_key = 'swap' then update public.group_events set swaps = '[]'::jsonb where id = e.id;
  else return json_build_object('ok', false, 'error', 'invalid_key'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.gc_guest(p_id bigint, p_name text, p_phone text default null) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id); nm text := public._ge_clean_name(p_name); nid bigint; st text;
begin
  if nm is null then return json_build_object('ok', false, 'error', 'invalid_name'); end if;
  if exists (select 1 from public.group_members where event_id = e.id and name = nm) then return json_build_object('ok', false, 'error', 'name_exists'); end if;
  if (select count(*) from public.group_members where event_id = e.id) >= 140 then return json_build_object('ok', false, 'error', 'full'); end if;
  insert into public.group_members (event_id, name, phone, sort, is_guest) values (e.id, nm, public._ge_clean_phone(p_phone), 900, true) returning id into nid;
  st := public._gc_answer(e.id, nid, 'yes');
  return json_build_object('ok', true, 'status', st);
end $$;

/* 만든 사람이 대신 표시 (전화로 답을 받은 회원 등) — 이름을 만든 사람 기기에 묶지 않음 */
create or replace function public.gc_set_status(p_id bigint, p_member bigint, p_status text) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id); st text;
begin
  if p_status not in ('yes', 'no') then return json_build_object('ok', false, 'error', 'invalid_status'); end if;
  st := public._gc_answer(e.id, p_member, p_status);
  if st is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if st = 'no' then
    update public.group_members set transport = null, car_driver_id = null where id = p_member;
    update public.group_members set transport = null, car_driver_id = null where event_id = e.id and car_driver_id = p_member;
  end if;
  return json_build_object('ok', true, 'status', st);
end $$;

/* 조편성 한 번에 저장: [{tee, course, members:[회원 번호…]}] · 참석인 사람만, 한 조 4명까지 */
create or replace function public.gc_teams(p_id bigint, p_teams jsonb) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id); meta jsonb := public._ge_clean_teams(p_teams); t jsonb; i int := 0; first_tee text;
begin
  select min(x->>'tee') into first_tee from jsonb_array_elements(meta) x where x->>'tee' is not null;
  if jsonb_array_length(meta) < 1 or first_tee is null then return json_build_object('ok', false, 'error', 'invalid_teams'); end if;
  update public.group_members set team_no = null where event_id = e.id;
  for t in select * from jsonb_array_elements(p_teams) loop
    i := i + 1; exit when i > 10;
    if jsonb_typeof(t->'members') <> 'array' or jsonb_array_length(t->'members') > 4 then raise exception 'invalid_teams'; end if;
    update public.group_members set team_no = i where event_id = e.id and status = 'yes'
      and id in (select v::bigint from jsonb_array_elements_text(t->'members') v);
  end loop;
  update public.group_events set teams = meta, tee_off = first_tee, updated_at = now() where id = e.id;
  return json_build_object('ok', true);
end $$;

/* 이번 달만 바꾸기: 날짜·첫 티업 (조가 있으면 조 티업도 같은 만큼 옮김) */
create or replace function public.gc_move(p_id bigint, p_date date, p_tee text) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id); df int; t jsonb; o jsonb := '[]'::jsonb; mm int;
begin
  if coalesce(p_tee, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return json_build_object('ok', false, 'error', 'invalid_tee'); end if;
  if p_date is null or p_date < (now() at time zone 'Asia/Seoul')::date then return json_build_object('ok', false, 'error', 'invalid_date'); end if;
  df := (split_part(p_tee, ':', 1)::int * 60 + split_part(p_tee, ':', 2)::int) - (split_part(e.tee_off, ':', 1)::int * 60 + split_part(e.tee_off, ':', 2)::int);
  for t in select * from jsonb_array_elements(coalesce(e.teams, '[]'::jsonb)) loop
    if t->>'tee' is not null then
      mm := (split_part(t->>'tee', ':', 1)::int * 60 + split_part(t->>'tee', ':', 2)::int + df + 1440) % 1440;
      t := jsonb_set(t, '{tee}', to_jsonb(lpad((mm / 60)::text, 2, '0') || ':' || lpad((mm % 60)::text, 2, '0')));
    end if;
    o := o || jsonb_build_array(t);
  end loop;
  update public.group_events set round_date = p_date, tee_off = p_tee, meet_time = null, teams = o, roster_at = now(), updated_at = now() where id = e.id;
  return json_build_object('ok', true);
end $$;

/* 회원이 보는 모임: 링크를 받은 사람만 · 날짜와 내 답만 (전화번호·연회비·다른 사람 답은 없음) */
create or replace function public.gc_public(p_code text, p_cm bigint default null) returns json
language plpgsql stable security definer set search_path to '' as $$
declare e public.group_events := public._ge_by_code(p_code); today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if e.id is null or e.club_id is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  return json_build_object('ok', true, 'name', (select c.name from public.group_clubs c where c.id = e.club_id),
    'rounds', coalesce((select json_agg(json_build_object('code', case when x.sent_at is not null then x.code end, 'round_date', x.round_date, 'tee_off', x.tee_off, 'course_name', x.course->>'name',
        'cancelled', x.cancelled_at is not null,
        'my', (select g.status from public.group_members g where g.event_id = x.id and p_cm is not null and g.club_member_id = p_cm limit 1)) order by x.round_date, x.tee_off)
      from public.group_events x where x.club_id = e.club_id and x.round_date >= date_trunc('year', today)::date), '[]'::json));
end $$;

-- ── 있던 함수 고치기 (모임 라운딩일 때만 달라짐) ──
create or replace function public._ge_json(e public.group_events, uid uuid) returns json
language sql stable security definer set search_path to '' as $$
  select json_build_object(
    'id', e.id, 'code', e.code, 'title', e.title, 'course', e.course,
    'round_date', e.round_date, 'tee_off', e.tee_off, 'meet_time', e.meet_time, 'memo', e.memo,
    'meal_before', e.meal_before, 'meal_after', e.meal_after, 'updated_at', e.updated_at,
    'teams', coalesce(e.teams, '[]'::jsonb), 'meal_time', e.meal_time,
    'i_am_owner', uid is not null and uid = e.owner_id,
    'club_id', e.club_id, 'cap', e.cap, 'call_days', e.call_days, 'cancelled', e.cancelled_at is not null,
    'sent_at', e.sent_at, 'teams_sent_at', e.teams_sent_at,
    'asked_at', case when uid = e.owner_id then e.asked_at end, 'listed_at', case when uid = e.owner_id then e.listed_at end,
    'roster_at', case when uid = e.owner_id then e.roster_at end, 'swaps', case when uid = e.owner_id then e.swaps end,
    'my_member_id', (select m.id from public.group_members m where m.event_id = e.id and uid is not null and m.user_id = uid limit 1),
    'members', coalesce((select json_agg(json_build_object(
        'id', m.id, 'name', m.name, 'is_owner', m.is_owner, 'status', m.status,
        'transport', m.transport, 'ride_note', m.ride_note, 'team_no', m.team_no,
        'car_driver_id', m.car_driver_id, 'claimed', (m.token_hash is not null or m.user_id is not null),
        'logged_in', m.user_id is not null, 'responded_at', m.responded_at,
        'cm', m.club_member_id, 'guest', m.is_guest,
        'wait_no', case when m.status = 'wait' then (select count(*) from public.group_members w where w.event_id = e.id and w.status = 'wait' and (w.wait_at, w.id) <= (m.wait_at, m.id)) end,
        'phone', case when uid is not null and uid = e.owner_id then m.phone else null end,
        'has_phone', m.phone is not null)
        order by m.team_no nulls last, m.sort, m.id)
      from public.group_members m where m.event_id = e.id), '[]'::json),
    'chat_count', (select count(*) from public.group_messages g where g.event_id = e.id)::int
  );
$$;

create or replace function public.ge_my_list() returns json
language plpgsql stable security definer set search_path to '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return '[]'::json; end if;
  return coalesce((
    select json_agg(x order by x.round_date, x.tee_off) from (
      select e.code, e.title, e.course->>'name' as course_name, e.round_date, e.tee_off,
             (e.owner_id = uid) as i_am_owner,
             (select m.status from public.group_members m where m.event_id = e.id and m.user_id = uid limit 1) as my_status,
             (select count(*) from public.group_members m where m.event_id = e.id and m.status = 'yes')::int as yes_count,
             (select count(*) from public.group_members m where m.event_id = e.id)::int as total,
             e.club_id, e.cap, e.call_days, (e.cancelled_at is not null) as cancelled,
             (e.sent_at is not null) as sent, (e.teams_sent_at is not null) as teams_sent,
             (e.listed_at is not null and e.listed_at >= coalesce(e.roster_at, e.listed_at)) as listed,
             case when e.owner_id = uid then e.swaps end as swaps
      from public.group_events e
      where (e.owner_id = uid or exists (select 1 from public.group_members m where m.event_id = e.id and m.user_id = uid))
        and e.round_date >= (now() at time zone 'Asia/Seoul')::date - 7
    ) x
  ), '[]'::json);
end $$;

create or replace function public.ge_respond(p_code text, p_member bigint, p_token text, p_status text, p_transport text default null, p_ride_note text default null) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_by_code(p_code); m public.group_members; uid uuid := auth.uid(); th text; st text;
begin
  if e.id is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if p_status not in ('yes', 'no') then return json_build_object('ok', false, 'error', 'invalid_status'); end if;
  if p_transport is not null and p_transport not in ('self', 'ride') then p_transport := null; end if;
  if coalesce(char_length(p_token), 0) < 16 or char_length(p_token) > 100 then return json_build_object('ok', false, 'error', 'invalid_token'); end if;
  th := md5('ge:' || p_token);
  select * into m from public.group_members where id = p_member and event_id = e.id;
  if not found then return json_build_object('ok', false, 'error', 'member_not_found'); end if;
  if not (
       (uid is not null and (m.user_id = uid or e.owner_id = uid))
    or (m.token_hash = th)
    or (m.token_hash is null and m.user_id is null)
  ) then
    return json_build_object('ok', false, 'error', 'taken');   -- 다른 기기에서 이미 고른 이름
  end if;
  st := p_status;
  if e.cap is not null then st := public._gc_answer(e.id, m.id, p_status); end if;   -- 모임 라운딩: 자리 수·대기
  update public.group_members set
      status = st,
      transport = case when p_status = 'no' then null when p_transport is null then transport else p_transport end,
      car_driver_id = case when p_status = 'no' or p_transport = 'self' then null else car_driver_id end,
      ride_note = left(nullif(btrim(coalesce(p_ride_note, '')), ''), 40),
      token_hash = coalesce(token_hash, th),
      user_id = case when user_id is null and uid is not null
                      and not exists (select 1 from public.group_members x where x.event_id = e.id and x.user_id = uid)
                     then uid else user_id end,
      responded_at = now()
    where id = m.id;
  if p_status = 'no' then
    update public.group_members set transport = null, car_driver_id = null where event_id = e.id and car_driver_id = m.id;
  end if;
  return json_build_object('ok', true, 'status', st);
end $$;

/* 이름 풀어주기·명단에서 빼기: 참석이던 자리는 대기 1번에게 */
create or replace function public.ge_reset_claim(p_id bigint, p_member bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id);
begin
  if e.cap is not null and exists (select 1 from public.group_members where id = p_member and event_id = e.id and not is_owner) then perform public._gc_answer(e.id, p_member, 'no'); end if;
  update public.group_members set token_hash = null, user_id = null, status = 'pending', transport = null, car_driver_id = null, ride_note = null, responded_at = null
    where id = p_member and event_id = e.id and not is_owner;
  if not found then return json_build_object('ok', false, 'error', 'not_found'); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.ge_remove_member(p_id bigint, p_member bigint) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_owner(p_id);
begin
  if e.cap is not null and exists (select 1 from public.group_members where id = p_member and event_id = e.id and not is_owner) then perform public._gc_answer(e.id, p_member, 'no'); end if;
  delete from public.group_members where id = p_member and event_id = e.id and not is_owner;
  if not found then return json_build_object('ok', false, 'error', 'not_found'); end if;
  update public.group_events set updated_at = now() where id = e.id;
  return json_build_object('ok', true);
end $$;

/* 링크로 '명단에 없어요': 모임 라운딩은 회원이 많을 수 있어 140명까지 */
create or replace function public.ge_join(p_code text, p_name text) returns json
language plpgsql security definer set search_path to '' as $$
declare e public.group_events := public._ge_by_code(p_code); nm text := public._ge_clean_name(p_name); new_id bigint; mx int;
begin
  if e.id is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if nm is null then return json_build_object('ok', false, 'error', 'invalid_name'); end if;
  if (select count(*) from public.group_members where event_id = e.id) >= (case when e.club_id is null then 40 else 140 end) then return json_build_object('ok', false, 'error', 'full'); end if;
  if exists (select 1 from public.group_members where event_id = e.id and name = nm) then return json_build_object('ok', false, 'error', 'name_exists'); end if;
  select coalesce(max(sort), 0) into mx from public.group_members where event_id = e.id;
  insert into public.group_members (event_id, name, sort, is_guest) values (e.id, nm, mx + 1, e.club_id is not null) returning id into new_id;
  return json_build_object('ok', true, 'member_id', new_id);
end $$;

-- ── 권한: 안쪽 함수는 막고, 회원이 쓰는 것만 로그인 없이 ──
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'gc\_%' or p.proname like '\_gc\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = 'gc_public' then execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname like 'gc\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
