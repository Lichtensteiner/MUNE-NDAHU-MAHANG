# Dossier Backend Supabase — C.I.T.R.A.B. (Ntoum, Gabon)

Ce répertoire est initialisé en **Phase 3** pour accueillir les artefacts **Phase 4** :

- `migrations/` : migrations SQL PostgreSQL versionnées (22 tables, index, contraintes, politiques RLS).
- `functions/` : Supabase Edge Functions Deno (paiements Mobile Money/CB, espèces Ntoum, jetons Daily, URLs signées Storage, rôles, notifications).
- `seed/` : données de test fictives réservées exclusivement à l'environnement de développement.

## Environnements prévus
1. **Développement (`dev`)** : travail local, projet Supabase de développement, données fictives.
2. **Préproduction (`staging`)** : Netlify Deploy Preview, projet Supabase staging, tests RLS, sandbox paiement & visio.
3. **Production (`main`)** : domaine officiel HTTPS, projet Supabase production, sauvegardes automatiques.
