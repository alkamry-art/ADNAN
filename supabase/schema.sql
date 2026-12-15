-- ============================================================================
-- قاعدة بيانات لوحة قيادة أبو أحمد (Supabase PostgreSQL Schema)
-- اختيارية: تُستخدم لمزامنة المهام وخزنة النصوص تلقائياً بين الآيباد والآيماك
-- ============================================================================

-- 1. جدول المهام والملاحظات اليومية
create table if not exists public.command_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default 'abu_ahmad_main',
  text text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2. جدول خزنة النصوص والوسوم السريعة
create table if not exists public.command_snippets (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null default 'abu_ahmad_main',
  label text not null,
  content text not null,
  created_at timestamptz not null default now()
);

-- 3. تفعيل الحماية على مستوى الصفوف (Row Level Security)
alter table public.command_tasks enable row level security;
alter table public.command_snippets enable row level security;

-- 4. سياسات الوصول لمساحة عمل أبو أحمد
drop policy if exists "Allow workspace tasks access" on public.command_tasks;
create policy "Allow workspace tasks access"
  on public.command_tasks
  for all
  using (workspace_id = 'abu_ahmad_main')
  with check (workspace_id = 'abu_ahmad_main');

drop policy if exists "Allow workspace snippets access" on public.command_snippets;
create policy "Allow workspace snippets access"
  on public.command_snippets
  for all
  using (workspace_id = 'abu_ahmad_main')
  with check (workspace_id = 'abu_ahmad_main');

-- 5. بيانات أولية اختيارية
insert into public.command_snippets (workspace_id, label, content)
values
  ('abu_ahmad_main', 'توقيع الخمري كام', '#الخمري_كام #الطائف #تصوير_سينمائي'),
  ('abu_ahmad_main', 'برومبت تلخيص سريع', 'لخص لي هذا النص في 3 نقاط واضحة ومباشرة باللغة العربية:')
on conflict do nothing;
