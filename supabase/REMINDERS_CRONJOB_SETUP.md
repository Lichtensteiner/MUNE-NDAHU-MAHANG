# Guide de configuration — Rappels automatiques avec `cron-job.org`

Ce guide configure le déclenchement automatique toutes les minutes de la fonction Supabase Edge Function **`send-appointment-reminders`** **sans `pg_cron`**, **sans extension supplémentaire** et **sans nouvelle migration SQL**.

---

## Étape 1 — Vérifier que la migration existante est bien installée dans Supabase *(action manuelle)*

Exécutez cette requête **en lecture seule** dans **Supabase → SQL Editor** :

```sql
SELECT
  to_regclass('public.appointment_reminders') AS table_rappels,
  to_regprocedure('public.dispatch_due_appointment_reminders(integer)') AS rpc_envoi,
  to_regprocedure('public.sync_reminders_for_appointment(uuid)') AS rpc_sync,
  to_regprocedure('public.list_my_appointment_reminders()') AS rpc_mes_rappels,
  to_regprocedure('public.get_spiritual_agenda(timestamptz,timestamptz)') AS rpc_agenda,
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_appointments_sync_reminders'
      AND NOT tgisinternal
  ) AS trigger_actif;
```

- Si toutes les colonnes retournent une valeur non nulle et `trigger_actif = true` : la migration **`202612300001_appointment_reminders_and_cron.sql`** est bien installée.
- Sinon : exécutez manuellement dans l’ordre (après sauvegarde) les migrations manquantes (`202612280001` → `202612290001` → `202612300001`). **N’activez pas `pg_cron`** : le bloc de fin de `202612300001` est ignoré automatiquement si l’extension n’est pas activée.

---

## Étape 2 — Générer le secret partagé et configurer les Secrets Supabase *(action manuelle)*

Générez un secret aléatoire d’au moins **32 caractères** (ne le placez **jamais** dans le code source ni dans `.env` frontend) :

```bash
openssl rand -hex 32
```

Enregistrez les secrets dans **Supabase Dashboard → Project Settings → Edge Functions → Secrets** (ou via CLI) :

```bash
# Obligatoire (authentification cron-job.org, >= 24 caractères requis par le code)
supabase secrets set REMINDER_WEBHOOK_SECRET="VOTRE_SECRET_ALEATOIRE_LONG"

# Optionnels (uniquement si vous activez aussi les rappels par e-mail via Resend)
supabase secrets set RESEND_API_KEY="re_VOTRE_CLE"
supabase secrets set RESEND_FROM_EMAIL="MUNE NDAHU MAHANG <notifications@votre-domaine.org>"
supabase secrets set PUBLIC_APP_URL="https://votre-domaine.vercel.app"
supabase secrets set ALLOWED_ORIGINS="https://votre-domaine.vercel.app,http://localhost:3000"
```

> Si `RESEND_API_KEY` et `RESEND_FROM_EMAIL` ne sont pas définis, les **notifications internes** dans l’application fonctionnent normalement et les e-mails sont simplement marqués `skipped`.

---

## Étape 3 — Déployer l’Edge Function avec `verify_jwt = false` *(action manuelle)*

Le fichier `supabase/config.toml` désactive `verify_jwt` **uniquement** pour `send-appointment-reminders` (les autres Edge Functions conservent leurs réglages). La sécurité reste assurée par la comparaison à temps constant de `x-webhook-secret`.

```bash
supabase functions deploy send-appointment-reminders --no-verify-jwt
```

---

## Étape 4 — Tester la fonction avant d’activer `cron-job.org` *(action manuelle)*

1. **Test refusé (doit retourner `401 Non autorisé`)** :
   ```bash
   curl -i -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/send-appointment-reminders" \
     -H "Content-Type: application/json" \
     -d '{}'
   ```
2. **Test autorisé (doit retourner `200 OK` avec `"ok": true`)** :
   ```bash
   curl -i -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/send-appointment-reminders" \
     -H "Content-Type: application/json" \
     -H "x-webhook-secret: VOTRE_SECRET_ALEATOIRE_LONG" \
     -d '{}'
   ```

Réponse JSON attendue :

```json
{
  "ok": true,
  "timezone": "Africa/Libreville",
  "inAppDispatched": 0,
  "emailConfigured": true,
  "emailsSent": 0,
  "emailsSkipped": 0,
  "emailsFailed": 0,
  "emailsLocked": 0,
  "stoppedForBudget": false
}
```

---

## Étape 5 — Configurer la tâche sur [cron-job.org](https://cron-job.org) *(action manuelle)*

1. Connectez-vous à **cron-job.org → Cronjobs → Create cronjob**.
2. Renseignez exactement les paramètres suivants :
   - **Title** : `MUNE NDAHU MAHANG - Rappels consultations`
   - **URL** : `https://<PROJECT_REF>.supabase.co/functions/v1/send-appointment-reminders`
   - **Execution schedule** : *Every **1** minute* (`* * * * *`)
   - **Timezone** : `Africa/Libreville`
   - **Request method** : `POST`
   - **Headers** :
     - `x-webhook-secret` : `<valeur exacte de REMINDER_WEBHOOK_SECRET>`
     - `Content-Type` : `application/json`
   - **Request body** : `{}`
   - **Timeout** : `25` secondes (la fonction s’arrête proprement dès 20 s pour éviter tout timeout)
3. Activez l’alerte d’échec dans *Notifications* (être averti si la tâche échoue plusieurs fois).
4. Cliquez sur **Save**, puis sur **Test run / Run now** et vérifiez le statut **`200 OK`**.

---

## Étape 6 — Validation bout-en-bout (rappels réels) *(action manuelle)*

1. Créez un rendez-vous de test **à distance**, confirmez-le (`status = 'confirmed'`) à **+17 minutes** (pour déclencher le rappel de 15 min rapidement) ou vérifiez les 3 lignes créées dans `public.appointment_reminders` (`1440`, `60`, `15`).
2. Attendez 1 à 2 minutes après l’échéance :
   - Vérifiez que **1 seule** notification interne apparaît dans **Espace Patient → Mes rappels** et **Direction → Agenda et rappels**, en heure **`Africa/Libreville`**.
   - Si Resend est configuré, vérifiez la réception d’**1 seul** e-mail avec le bouton **Accéder à la consultation en ligne**.
3. Lancez un second appel `Run now` : **aucun doublon** ne doit être créé ni envoyé (`inAppDispatched: 0`, `emailsSent: 0`).
4. Testez ensuite **le report** (la date change → anciens rappels `cancelled` avec `cancel_reason = 'rescheduled'`, nouveaux rappels créés) et **l’annulation** (tous les rappels `pending` passent à `cancelled`).

---

## Garanties anti-doublon & confidentialité

- **Notifications internes** : clé unique `dedup_key` + verrou SQL `FOR UPDATE SKIP LOCKED`.
- **E-mails Resend** : verrou atomique optimiste *claim-before-send* (`last_error = sending:<timestamp>:<runId>` avec récupération après 2 minutes) **+** en-tête natif Resend `Idempotency-Key: reminder-email-<reminder_id>`.
- **Confidentialité** : aucun `motif_summary`, dossier patient ni message privé n’est inclus dans les notifications ou e-mails.
- **Rotation du secret** : en cas de fuite suspectée, remplacez immédiatement `REMINDER_WEBHOOK_SECRET` dans Supabase puis dans `cron-job.org`.
