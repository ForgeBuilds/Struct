alter table public.thread_messages
  add column if not exists reply_kind text,
  add column if not exists reply_to_id uuid references public.thread_messages (id) on delete set null;

alter table public.thread_messages
  drop constraint if exists thread_messages_reply_kind_check;

alter table public.thread_messages
  add constraint thread_messages_reply_kind_check
  check (reply_kind in ('normal', 'thread'));

create index if not exists thread_messages_reply_to_idx
  on public.thread_messages (reply_to_id);
