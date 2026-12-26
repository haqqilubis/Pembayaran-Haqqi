-- =========================================================
-- Jalankan SQL ini SATU KALI di Supabase -> SQL Editor -> Run
-- =========================================================

-- 1. Tabel penyimpan konfigurasi pembayaran (1 baris: id = 'main')
create table if not exists public.payment_settings (
  id text primary key,
  config jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. Aktifkan Row Level Security (RLS)
alter table public.payment_settings enable row level security;

-- 3. Semua pengunjung (anon) boleh MEMBACA konfigurasi pembayaran
drop policy if exists "Public can read payment settings" on public.payment_settings;
create policy "Public can read payment settings"
  on public.payment_settings
  for select
  to anon, authenticated
  using (true);

-- 4. Hanya ADMIN yang sudah login (authenticated) yang boleh MENAMBAH / MENGUBAH
--    PENTING: Matikan "Allow new users to sign up" di Supabase Auth -> Providers -> Email
--    lalu buat 1 akun admin Anda secara manual di Authentication -> Users -> Add User.
drop policy if exists "Authenticated admin can insert payment settings" on public.payment_settings;
create policy "Authenticated admin can insert payment settings"
  on public.payment_settings
  for insert
  to authenticated
  with check (true);

drop policy if exists "Authenticated admin can update payment settings" on public.payment_settings;
create policy "Authenticated admin can update payment settings"
  on public.payment_settings
  for update
  to authenticated
  using (true)
  with check (true);

