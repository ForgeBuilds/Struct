-- Author: F-AI
-- Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
-- ═══════════════════════════════════════════════════════════════════════════
-- Struct — Supabase schema 0009_public_chat_activity
-- Lets signed-in users see an account activity heatmap for other accounts.
-- Only chat timestamps are returned; titles, messages, and settings never
-- leave the chats table.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.get_chat_activity(
  p_user_id uuid,
  p_since timestamptz default now() - interval '168 days',
  p_limit int default 5000
)
returns table (created_at timestamptz)
language sql
security definer
set search_path = ''
stable
as $$
  select c.created_at
  from public.chats c
  where c.user_id = p_user_id
    and c.created_at >= p_since
  order by c.created_at desc
  limit least(greatest(coalesce(p_limit, 5000), 0), 5000);
$$;

revoke all on function public.get_chat_activity(uuid, timestamptz, int) from public;
grant execute on function public.get_chat_activity(uuid, timestamptz, int) to authenticated;
