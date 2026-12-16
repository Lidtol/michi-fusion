-- Michi Fusión: base de datos en Supabase.
-- Se ejecuta una vez en el SQL Editor del proyecto (Run). Se puede repetir:
-- borra y vuelve a crear todo, así que también borra los datos.

drop view if exists public.ranking;
drop table if exists public.game_moves;
drop table if exists public.games;
drop table if exists public.profiles;
drop type if exists public.game_status;
drop function if exists public.handle_new_user() cascade;
drop function if exists public.handle_game_finished() cascade;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------

create type public.game_status as enum ('waiting', 'playing', 'finished', 'abandoned');

create table public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  username     text unique not null check (char_length(username) between 3 and 20),
  games_played int not null default 0,
  wins         int not null default 0,
  best_score   int not null default 0,
  created_at   timestamptz not null default now()
);

create table public.games (
  id            uuid primary key default gen_random_uuid(),
  status        public.game_status not null default 'waiting',
  host_id       uuid not null references public.profiles(id) on delete cascade,
  guest_id      uuid references public.profiles(id) on delete cascade,
  seed          bigint not null,                 -- semilla del azar
  board_size    smallint not null default 8,
  duration_ms   int not null default 180000,
  board         text,                            -- foto del tablero en base64
  board_version int not null default 0,
  score_host    int not null default 0,
  score_guest   int not null default 0,
  winner_id     uuid references public.profiles(id), -- null = empate o sin acabar
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ended_at      timestamptz,
  check (guest_id is null or guest_id <> host_id)  -- nadie juega contra sí mismo
);
create index games_waiting_idx on public.games (created_at desc) where status = 'waiting';

create table public.game_moves (
  game_id    uuid references public.games(id) on delete cascade,
  version    int not null,                       -- versión del tablero tras la jugada
  player     smallint not null,                  -- 0 sistema, 1 anfitrión, 2 invitado
  kind       text not null check (kind in ('move', 'spawn', 'end')),
  delta      jsonb not null,                     -- el mismo delta que viaja por el websocket
  created_at timestamptz not null default now(),
  primary key (game_id, version)
);

-- La vista usa los permisos de quien consulta (security_invoker), así respeta RLS.
create view public.ranking with (security_invoker = true) as
  select username, wins, games_played, best_score,
         rank() over (order by wins desc, best_score desc) as position
  from public.profiles
  where games_played > 0;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Al registrarse, crea el perfil con el nombre que llega en los metadatos
-- (data: { username } en /auth/v1/signup).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, new.raw_user_meta_data ->> 'username');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Al terminar una partida que se llegó a jugar, suma las estadísticas de los
-- dos jugadores. Así el ranking no depende de que el cliente escriba las suyas.
create function public.handle_game_finished()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if old.status = 'playing'
     and new.status in ('finished', 'abandoned')
     and new.board_version > 0
     and new.guest_id is not null then
    update public.profiles
       set games_played = games_played + 1,
           wins = wins + (case when id = new.winner_id then 1 else 0 end),
           best_score = greatest(best_score,
                                 case when id = new.host_id then new.score_host else new.score_guest end)
     where id in (new.host_id, new.guest_id);
  end if;
  return new;
end;
$$;

create trigger on_game_finished
  after update of status on public.games
  for each row execute function public.handle_game_finished();

-- ---------------------------------------------------------------------------
-- Permisos y seguridad (RLS)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.game_moves enable row level security;

-- Solo los usuarios con sesión usan la API. Las estadísticas de profiles no se
-- pueden tocar desde el cliente: solo el nombre de usuario.
revoke all on public.profiles, public.games, public.game_moves, public.ranking from anon, authenticated;
grant select on public.profiles, public.ranking to authenticated;
grant update (username) on public.profiles to authenticated;
grant select, insert, update on public.games to authenticated;
grant select, insert on public.game_moves to authenticated;

create policy "perfiles visibles con sesión" on public.profiles
  for select to authenticated using (true);

create policy "cada uno edita su perfil" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "partidas visibles con sesión" on public.games
  for select to authenticated using (true);

create policy "crear partidas propias" on public.games
  for insert to authenticated
  with check ((select auth.uid()) = host_id and guest_id is null and status = 'waiting');

-- Puede actualizar quien juega la partida, o quien se une a una en espera sin
-- invitado poniéndose a sí mismo como guest_id.
create policy "actualizar partidas propias o unirse" on public.games
  for update to authenticated
  using (
    (select auth.uid()) in (host_id, guest_id)
    or (status = 'waiting' and guest_id is null)
  )
  with check ((select auth.uid()) in (host_id, guest_id));

create policy "jugadas visibles para los participantes" on public.game_moves
  for select to authenticated
  using (exists (
    select 1 from public.games g
    where g.id = game_id and (select auth.uid()) in (g.host_id, g.guest_id)
  ));

create policy "jugadas insertadas por los participantes" on public.game_moves
  for insert to authenticated
  with check (exists (
    select 1 from public.games g
    where g.id = game_id and (select auth.uid()) in (g.host_id, g.guest_id)
  ));
