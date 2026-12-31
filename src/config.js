// Both values are public by design: they are in every page the browser downloads.
// What protects the data is row level security in supabase/schema.sql.
// Never put a secret or service_role key here.
export const SUPABASE_URL = 'https://uxzrczowwwzxzoskujxa.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_pOLyodLvWqUpJuODYIRPyA_zx_1I7OQ'; // the "publishable" key

// Demo accounts for visitors. They are public too, so this project must only hold fictional data.
export const DEMO = {
  teacher: { email: 'teacher@ecoalert.test', password: 'ecoalert-demo-2026' },
  parent: { email: 'marie@ecoalert.test', password: 'ecoalert-demo-2026' },
};
