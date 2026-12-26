/* =========================================================
   KONFIGURASI SUPABASE (untuk update LIVE & otomatis dari HP)
   Isi 2 nilai ini dari Supabase -> Project Settings -> API
   (Kosongkan jika masih ingin memakai js/config.js saja)
   ========================================================= */
const SUPABASE_CONFIG = {
  url: "https://avahtaepsdryvhszxhlb.supabase.co/rest/v1/",      // contoh: "https://abcdefghijklmno.supabase.co"
  anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF2YWh0YWVwc2RyeXZoc3p4aGxiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyNDk4NTksImV4cCI6MjExMzgyNTg1OX0.iEFMIb68j7XDRZMLs5xjUzlldVoNrM8SSroWE9W2pa0"   // contoh: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." (publishable / anon key)
};
