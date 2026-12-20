# Configuration des notifications de connexion par e-mail

Ce guide explique comment activer l’envoi réel d’e-mails d’alerte à l’administrateur via **Supabase Edge Functions** et **Resend**.

## 1. Exécuter la migration SQL

Dans **Supabase Dashboard → SQL Editor**, exécutez le fichier :

```text
supabase/migrations/202612210001_login_notifications_and_i18n.sql
```

Cette migration est additive et non destructive. Elle :
- étend `user_preferences.language` aux 5 langues (`fr`, `en`, `ja`, `zh`, `es`) ;
- crée la table `public.login_notification_events` (RLS lecture `administrator` uniquement) ;
- ajoute les paramètres `login_alerts_*` dans `public.site_settings` ;
- crée la table `public.content_translations` (validation humaine obligatoire pour les contenus spirituels sensibles).

## 2. Créer un compte Resend et vérifier votre domaine

1. Créez un compte sur [https://resend.com](https://resend.com).
2. Ajoutez et vérifiez votre domaine expéditeur (DNS `DKIM` / `SPF`) ou utilisez temporairement l’adresse de test fournie par Resend (`onboarding@resend.dev`, qui envoie uniquement vers l’e-mail du propriétaire du compte Resend).
3. Générez une clé API (`RESEND_API_KEY`). **Ne la placez jamais dans `.env` frontend ni dans une variable `VITE_*`.**

## 3. Configurer les secrets Supabase

Via la CLI Supabase ou **Supabase Dashboard → Project Settings → Edge Functions → Secrets** :

```bash
supabase secrets set RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx"
supabase secrets set RESEND_FROM_EMAIL="MUNE NDAHU MAHANG <notifications@votre-domaine.org>"
supabase secrets set ADMIN_DASHBOARD_URL="https://votre-domaine.netlify.app/administration"
supabase secrets set ALLOWED_ORIGINS="https://votre-domaine.netlify.app"
```

## 4. Déployer la fonction Edge

```bash
supabase functions deploy notify-admin-login
```

## 5. Configurer l’adresse destinataire dans le tableau de bord

Connectez-vous en tant qu’**administrateur**, ouvrez **Administration → Paramètres → Notifications** :
1. Activez les alertes de connexion par e-mail.
2. Renseignez votre **adresse e-mail personnelle administrateur** (`login_alerts_recipient_email`).
3. Choisissez si vous souhaitez recevoir les alertes pour les nouvelles connexions et/ou les connexions des administrateurs.
4. Cliquez sur **Envoyer un e-mail de test** et vérifiez l’historique et le statut (`Envoyé`, `En attente`, `Ignoré`, `Échec`).
