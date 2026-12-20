-- ==============================================================================
-- SCRIPT DE RÉGULARISATION : ANCIENS COMPTES CRÉÉS AVANT LA DÉSACTIVATION
-- DE "Confirm email" DANS SUPABASE AUTH
-- ==============================================================================
-- CONTEXTE :
-- Dans Supabase Auth (GoTrue), désactiver "Confirm email"
-- (mailer_autoconfirm = true) s'applique UNIQUEMENT aux nouvelles inscriptions.
-- Les comptes créés avant ce changement conservent email_confirmed_at = NULL
-- dans auth.users et déclenchent l'erreur "email_not_confirmed" à la connexion.
--
-- GARANTIES DE SÉCURITÉ :
-- - Ne supprime aucun compte, profil ou donnée.
-- - Ne modifie aucun mot de passe (encrypted_password intact).
-- - Ne modifie aucun rôle (public.user_roles intact).
-- - Ne modifie aucune politique RLS.
-- - Ne touche pas à la colonne générée confirmed_at (met à jour uniquement
--   email_confirmed_at).
--
-- MODE D'EMPLOI :
-- Exécutez d'abord l'étape 1 dans Supabase SQL Editor pour inspecter la liste.
-- Puis décommentez UNIQUEMENT l'étape 2 (un compte) OU l'étape 3 (tous).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- ÉTAPE 1 : DIAGNOSTIC (lecture seule — aucun mot de passe affiché)
-- ------------------------------------------------------------------------------
SELECT
  u.id,
  u.email,
  u.created_at,
  u.last_sign_in_at,
  u.email_confirmed_at,
  (p.id IS NOT NULL) AS has_profile,
  p.auth_provider,
  p.account_status
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE u.email_confirmed_at IS NULL
  AND u.deleted_at IS NULL
ORDER BY u.created_at ASC;

-- ------------------------------------------------------------------------------
-- ÉTAPE 2 : RÉGULARISATION CIBLÉE D'UN SEUL COMPTE (recommandé pour tester)
-- Décommentez les lignes ci-dessous et remplacez l'adresse e-mail.
-- ------------------------------------------------------------------------------
-- UPDATE auth.users
-- SET email_confirmed_at = COALESCE(email_confirmed_at, now())
-- WHERE lower(email) = lower('ancien-membre@exemple.ga')
--   AND email_confirmed_at IS NULL
--   AND deleted_at IS NULL;

-- ------------------------------------------------------------------------------
-- ÉTAPE 3 : RÉGULARISATION GROUPÉE DES ANCIENS COMPTES NON CONFIRMÉS
-- Décommentez les lignes ci-dessous après vérification de l'étape 1.
-- ------------------------------------------------------------------------------
-- UPDATE auth.users
-- SET email_confirmed_at = COALESCE(email_confirmed_at, now())
-- WHERE email_confirmed_at IS NULL
--   AND deleted_at IS NULL;

-- ------------------------------------------------------------------------------
-- ÉTAPE 4 : VÉRIFICATION FINALE (doit retourner 0 ligne après régularisation)
-- ------------------------------------------------------------------------------
-- SELECT count(*) AS remaining_unconfirmed_accounts
-- FROM auth.users
-- WHERE email_confirmed_at IS NULL
--   AND deleted_at IS NULL;
