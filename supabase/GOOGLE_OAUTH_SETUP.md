# Configuration Manuelle Requise — Google OAuth & Supabase (`ocasrgnvtimqytiqegkc`)

Projet Supabase lié : `https://ocasrgnvtimqytiqegkc.supabase.co`

## 1. Exécution de la migration SQL (après validation)
Dans le tableau de bord Supabase (**SQL Editor**) ou via Supabase CLI (`supabase link --project-ref ocasrgnvtimqytiqegkc && supabase db push`), exécutez le fichier :
- `supabase/migrations/202612170001_google_auth_and_members.sql`

## 2. Configuration Google Cloud Console (intervention manuelle)
1. Ouvrez **Google Cloud Console → APIs & Services → OAuth consent screen**.
   - Configurez le nom de l'application (`MUNE NDAHU MAHANG — C.I.T.R.A.G.`), les domaines autorisés (`supabase.co`, votre domaine Netlify et domaine officiel).
2. Allez dans **Credentials → Create Credentials → OAuth client ID (Web application)**.
3. Ajoutez l'**Authorized redirect URI** officielle de votre projet Supabase :
   - `https://ocasrgnvtimqytiqegkc.supabase.co/auth/v1/callback`
4. Récupérez votre **Client ID** et votre **Client Secret** (ne jamais les placer dans le frontend ni dans une variable `VITE_*`).

## 3. Activation dans Supabase Auth Dashboard
1. Allez dans **Authentication → Sign In / Providers → Google**.
2. Activez **Enable Sign in with Google**.
3. Collez le **Client ID** et le **Client Secret** issus de Google Cloud Console.
4. Dans **Authentication → URL Configuration** :
   - **Site URL** : URL de production (ou prévisualisation pendant les tests).
   - **Redirect URLs** à autoriser :
     - `http://localhost:3000/**` (Développement local)
     - `https://*.netlify.app/**` (Préproduction Netlify Deploy Preview)
     - `https://votre-domaine-officiel.ga/**` (Production)

## 4. Variables d'environnement Netlify
Dans **Netlify → Site configuration → Environment variables**, définissez selon l'environnement (`development`, `branch-deploy`, `production`) :
- `VITE_SUPABASE_URL` = `https://ocasrgnvtimqytiqegkc.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = `sb_publishable_of292ktG3odTY8huBanGsQ_pqfQEmgg` (clé publique uniquement)
- `VITE_APP_ENV` = `staging` ou `production`

**Interdiction absolue :** ne jamais placer `SUPABASE_SERVICE_ROLE_KEY` ou le Google Client Secret dans Netlify frontend ou dans une variable `VITE_*`.
