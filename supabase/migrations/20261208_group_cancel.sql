-- 12/08 점검: 총무가 단체 모임을 '취소'하면 지우지 않고 취소됨으로 남김 → 참석자 앱이 보고 새벽 알람을 끔
-- 기존 함수(_ge_json · ge_view · ge_my_list)는 그대로 두고, 새 칸 2개 + 새 함수 2개만 더함 (되돌릴 때는 아래 둘을 drop)
alter table public.group_events add column if not exists cancelled_at timestamptz;
alter table public.group_events add column if not exists cancel_note text check (cancel_note is null or char_length(cancel_note) <= 300);

-- 총무: 모임 취소 (참석 응답·톡방은 그대로 남음, 완전히 지우기는 ge_delete)
create or replace function public.ge_cancel(p_id bigint, p_note text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare e public.group_events := public._ge_owner(p_id);
begin
  update public.group_events
     set cancelled_at = coalesce(cancelled_at, now()),
         cancel_note = left(nullif(btrim(coalesce(p_note, '')), ''), 300),
         updated_at = now()
   where id = e.id;
  return json_build_object('ok', true);
end;
$$;
revoke all on function public.ge_cancel(bigint, text) from public, anon;
grant execute on function public.ge_cancel(bigint, text) to authenticated;

-- 누구나(링크 코드를 가진 사람): 이 코드들 중 취소된 모임 (참석자 앱이 열릴 때 확인)
create or replace function public.ge_cancelled(p_codes text[])
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('code', e.code, 'cancelled_at', e.cancelled_at, 'note', e.cancel_note)), '[]'::json)
    from public.group_events e
   where e.cancelled_at is not null
     and e.code = any (coalesce(p_codes[1:50], '{}'::text[]));
$$;
revoke all on function public.ge_cancelled(text[]) from public;
grant execute on function public.ge_cancelled(text[]) to anon, authenticated;
