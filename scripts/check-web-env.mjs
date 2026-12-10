// Stops a hosted web build (Vercel) at once, with a clear message, when the public Supabase settings are missing.
// Without them every signed-in page fails later with a long prerender stack trace. Local builds are not checked:
// they read apps/web/.env.local. Only public values are named here; never put a secret key in these variables.
const REQUIRED = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'];

if (process.env.VERCEL === '1') {
  const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    console.error(
      `Missing environment variables: ${missing.join(', ')}.\n` +
        'Add them in Vercel → Settings → Environment Variables for this environment (Production and Preview), ' +
        'then redeploy. Use the publishable key, never the secret / service_role key. See apps/web/.env.example.',
    );
    process.exit(1);
  }
  if (!/^https:\/\//.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')) {
    console.error('NEXT_PUBLIC_SUPABASE_URL must start with https:// on a hosted build.');
    process.exit(1);
  }
}
