# Configuration des notifications par e-mail (version simplifiée)

Ce guide regroupe uniquement les **6 étapes indispensables** pour recevoir un e-mail à **`ludo.consulting3@gmail.com`** lors de chaque nouvelle inscription et de chaque connexion (**Google** ou **e-mail/mot de passe**).

> Les étapes **1 à 6** marquées **(action manuelle)** doivent être effectuées dans vos comptes **Resend** et **Supabase**.

---

## 1. Vérifier l’adresse expéditrice chez Resend *(action manuelle)*

1. Connectez-vous à [Resend](https://resend.com) et ouvrez **Domains**.
2. Ajoutez votre domaine d’envoi et renseignez les enregistrements DNS demandés (SPF, DKIM).
3. Attendez le statut **Verified**.
4. Utilisez une adresse expéditrice appartenant à ce domaine vérifié (ex. `MUNE NDAHU MAHANG <notifications@votre-domaine.org>`).

> Ne contournez jamais la vérification de domaine Resend.

---

## 2. Créer la clé API Resend *(action manuelle)*

1. Dans Resend, ouvrez **API Keys → Create API Key**.
2. Donnez un nom clair (ex. `citrag-auth-notifications`) avec la permission **Sending access**.
3. Copiez la clé (`re_...`) sans jamais la placer dans le code frontend ni dans `.env`.

---

## 3. Configurer les secrets indispensables dans Supabase *(action manuelle)*

Dans **Supabase Dashboard → Project Settings → Edge Functions → Secrets** (ou via CLI) :

```bash
supabase secrets set RESEND_API_KEY="re_VOTRE_CLE"
supabase secrets set RESEND_FROM_EMAIL="MUNE NDAHU MAHANG <notifications@votre-domaine.org>"
supabase secrets set AUTH_NOTIFY_WEBHOOK_SECRET="UNE_CHAINE_ALEATOIRE_LONGUE"
supabase secrets set ADMIN_DASHBOARD_URL="https://votre-domaine.vercel.app/administration?section=notifications_security"
supabase secrets set ALLOWED_ORIGINS="https://votre-domaine.vercel.app,http://localhost:3000"
```

---

## 4. Déployer l’Edge Function *(action manuelle)*

```bash
supabase functions deploy notify-admin-login
```

Cette unique fonction gère l’envoi des e-mails via Resend, le bouton **Envoyer un test** et le bouton **Réessayer**.

---

## 5. Exécuter les migrations SQL nécessaires *(action manuelle)*

Dans **Supabase Dashboard → SQL Editor**, exécutez dans l’ordre :

1. `supabase/migrations/202612210001_login_notifications_and_i18n.sql`
2. `supabase/migrations/202612250001_auth_security_notifications.sql`

Ces migrations créent :
- la table sécurisée `public.login_notification_events` (lecture seule pour l’administrateur),
- les deux paramètres `login_alerts_enabled` et `login_alerts_recipient_email` (par défaut `ludo.consulting3@gmail.com`),
- les triggers PostgreSQL sur `auth.users` avec distinction inscription/connexion (fenêtre de 90 s) et déduplication (120 s).

**Optionnel (déclenchement direct par trigger via `pg_net`)** :
Activez l’extension `pg_net` dans **Database → Extensions**, puis enregistrez dans **Project Settings → Vault** :
- `auth_notify_function_url` : `https://<PROJECT_REF>.supabase.co/functions/v1/notify-admin-login`
- `auth_notify_webhook_secret` : la même valeur que `AUTH_NOTIFY_WEBHOOK_SECRET`

---

## 6. Effectuer un test réel d’inscription et de connexion *(action manuelle)*

1. Ouvrez **Administration → Notifications et sécurité** et vérifiez que le statut indique **Service Resend prêt**.
2. Cliquez sur **Envoyer un test** et confirmez la réception dans **`ludo.consulting3@gmail.com`**.
3. Créez un compte de test (e-mail ou Google) et vérifiez la réception de l’e-mail :
   - Objet : `Nouvelle inscription – MUNE NDAHU MAHANG`
4. Déconnectez-vous puis reconnectez-vous et vérifiez la réception de l’e-mail :
   - Objet : `Nouvelle connexion – MUNE NDAHU MAHANG`
5. Actualisez la page (F5) : **aucun nouvel e-mail** ne doit être envoyé.
