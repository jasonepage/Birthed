-- Finding a day for somebody's birthday, from a group chat, with no account.
--
-- One browser makes a plan around a date. Everybody with the link marks the
-- days they are free, and the days shade in. What a day shows is how many
-- people are free on it and never which people.
--
-- The rules, enforced here because the publishable key is public and anybody
-- can call these functions without going through the website:
--
--   1. No answer says whose days are whose. The maker sees who has answered,
--      everybody else sees how many, and nobody is handed a name beside a day.
--   2. The tables have no policies at all. The functions below are the only way in.
--   3. A plan stops answering 30 days after its date, and the next plan
--      anybody makes deletes it.
--
-- `who` is a hash the web server makes from the reader's cookie and the plan's
-- code, so the same browser on two plans is two unrelated values here.

create table if not exists plans (
  code       text        primary key check (code ~ '^[A-Za-z0-9_-]{12}$'),
  owner      text        not null check (owner ~ '^[0-9a-f]{64}$'),
  title      text        not null check (length(title) between 1 and 60),
  around     date        not null,
  days       date[]      not null,
  expected   smallint    not null check (expected between 2 and 60),
  final_day  date,
  created_at timestamptz not null default now()
);

create table if not exists plan_answers (
  code text   not null references plans (code) on delete cascade,
  who  text   not null check (who ~ '^[0-9a-f]{64}$'),
  name text   not null check (length(name) between 1 and 30),
  days date[] not null,
  answered_at timestamptz not null default now(),
  primary key (code, who)
);

alter table plans        enable row level security;
alter table plan_answers enable row level security;
revoke all on plans, plan_answers from anon, authenticated;

-- The days on offer are the three calendar weeks around the date, Sunday to
-- Saturday, less any already gone by in the last American time zone.
create or replace function plan_make(code_in text, who_in text, title_in text, around_in date, expected_in int)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  today  date := (now() at time zone 'America/Los_Angeles')::date;
  first  date := around_in - extract(dow from around_in)::int - 7;
  titled text := btrim(regexp_replace(coalesce(title_in, ''), '\s+', ' ', 'g'));
begin
  if code_in is null or code_in !~ '^[A-Za-z0-9_-]{12}$'
     or who_in is null or who_in !~ '^[0-9a-f]{64}$'
     or around_in is null or around_in < today or around_in > today + 400
     or expected_in is null or expected_in not between 2 and 60
     or length(titled) not between 1 and 60 then
    return 'bad';
  end if;
  -- The title is drawn in a link preview under this site's name, so it may
  -- not carry an address of its own.
  if titled ~* '://|www\.|[a-z0-9]\.[a-z]{2,}' then
    return 'link';
  end if;
  -- The website calls from one address, so this is a ceiling on the whole
  -- site as well as on somebody calling directly.
  if not rate_limit_ok('plan_make', interval '0 seconds', 300, interval '1 hour') then
    return 'busy';
  end if;

  delete from plans where around < today - 30;

  insert into plans (code, owner, title, around, days, expected)
  values (code_in, who_in, titled, around_in,
          array(select d from (select first + n as d from generate_series(0, 20) n) x where d >= today order by d),
          expected_in)
  on conflict (code) do nothing;
  return case when found then 'made' else 'bad' end;
end;
$$;

-- Null when there is no such plan. The names are here for the maker alone.
create or replace function plan_read(code_in text, who_in text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'title', p.title,
    'around', p.around,
    'days', to_jsonb(p.days),
    'expected', p.expected,
    'final', p.final_day,
    'owner', coalesce(p.owner = who_in, false),
    'answered', (select count(*) from plan_answers a where a.code = p.code),
    'free', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb)
             from (select d, count(*) as n from plan_answers a, unnest(a.days) d where a.code = p.code group by d) f),
    'mine', (select jsonb_build_object('name', a.name, 'days', to_jsonb(a.days))
             from plan_answers a where a.code = p.code and a.who = who_in),
    'names', case when p.owner = who_in
             then (select coalesce(jsonb_agg(a.name order by lower(a.name)), '[]'::jsonb) from plan_answers a where a.code = p.code) end
  )
  from plans p
  where p.code = code_in
    and p.around >= (now() at time zone 'America/Los_Angeles')::date - 30;
$$;

-- No days at all is an answer: it says "none of these", which is not the same
-- as somebody who has not answered.
create or replace function plan_answer(code_in text, who_in text, name_in text, days_in date[])
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  p plans;
  named text := btrim(regexp_replace(coalesce(name_in, ''), '\s+', ' ', 'g'));
begin
  if who_in is null or who_in !~ '^[0-9a-f]{64}$' or length(named) not between 1 and 30 then
    return 'bad';
  end if;
  if not rate_limit_ok('plan_answer', interval '0 seconds', 3000, interval '1 hour') then
    return 'busy';
  end if;
  -- Locked so two answers at once cannot both take the last place.
  select * into p from plans where code = code_in for update;
  if p.code is null then return 'bad'; end if;
  if p.final_day is not null then return 'settled'; end if;
  if not exists (select 1 from plan_answers where code = code_in and who = who_in)
     and (select count(*) from plan_answers where code = code_in) >= 60 then
    return 'full';
  end if;

  insert into plan_answers (code, who, name, days)
  values (code_in, who_in, named,
          array(select distinct d from unnest(coalesce(days_in, '{}')) d where d = any (p.days) order by d))
  on conflict (code, who) do update set name = excluded.name, days = excluded.days, answered_at = now();
  return 'kept';
end;
$$;

-- The maker picks the day, or passes null to open it again.
create or replace function plan_settle(code_in text, who_in text, day_in date)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  update plans set final_day = day_in
   where code = code_in and owner = who_in and (day_in is null or day_in = any (days));
  return case when found then 'kept' else 'bad' end;
end;
$$;

-- The maker's own browser deletes the whole plan. Anybody else's deletes
-- their answer. Nothing is kept to say it was there.
create or replace function plan_remove(code_in text, who_in text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from plans where code = code_in and owner = who_in;
  if found then return 'plan'; end if;
  delete from plan_answers where code = code_in and who = who_in;
  return case when found then 'answer' else 'bad' end;
end;
$$;

revoke all on function plan_make(text, text, text, date, int)   from public;
revoke all on function plan_read(text, text)                    from public;
revoke all on function plan_answer(text, text, text, date[])    from public;
revoke all on function plan_settle(text, text, date)            from public;
revoke all on function plan_remove(text, text)                  from public;
grant execute on function plan_make(text, text, text, date, int)   to anon, authenticated;
grant execute on function plan_read(text, text)                    to anon, authenticated;
grant execute on function plan_answer(text, text, text, date[])    to anon, authenticated;
grant execute on function plan_settle(text, text, date)            to anon, authenticated;
grant execute on function plan_remove(text, text)                  to anon, authenticated;
