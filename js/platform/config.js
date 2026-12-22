/* E+E Members Club · runtime config
   DATA_MODE
     'supabase'    Real accounts and shared data in Supabase (members, points, stamp card, orders, staff dashboard).
                   Fill in SUPABASE_URL and SUPABASE_KEY below. See docs/SUPABASE.md.
     'local-demo'  Stamp card + staff tools run on a localStorage stand-in. Single browser, no real accounts. Previews only.
     'none'        No database. The card page shows its "not available here" state.
   SUPABASE_KEY is the PUBLISHABLE key (starts with sb_publishable_). It is safe in the browser.
   Never put the secret or service_role key here: this file is served to every visitor. */
window.EE_CONFIG = {
  DATA_MODE: 'supabase',
  SUPABASE_URL: 'https://ztujhrbngxfvhbxqovlc.supabase.co',        // e.g. https://abcdefghijklmnop.supabase.co
  SUPABASE_KEY: 'sb_publishable_CGlRWw6SPojUuGYq-QT5kg_QYbiFdr5',    // e.g. sb_publishable_xxxxxxxx
  DEMO_STAFF: false,
  CONTACT_EMAIL: '',                                  // public contact email for the Contact / legal pages. Empty = not shown.
  RESERVE_PHONE: '+62 813-2488-3536'                  // reservation number shown on the homepage, e.g. '0812 3456 7890'. Empty = no phone line.
};
/* Until the two values above are filled in, the site runs in local-demo mode so it still works. */
if (!/^https:\/\/.+\.supabase\.co$/.test(window.EE_CONFIG.SUPABASE_URL) || !/^sb_publishable_|^eyJ/.test(window.EE_CONFIG.SUPABASE_KEY)) window.EE_CONFIG.DATA_MODE = 'local-demo';
