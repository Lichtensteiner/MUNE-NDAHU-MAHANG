-- ==============================================================================
-- SCRIPT OPTIONNEL DE HARMONISATION EN BASE DE DONNÉES : C.I.T.R.A.G -> C.I.T.R.A.B
-- À exécuter MANUELLEMENT dans Supabase SQL Editor APRÈS vérification visuelle.
--
-- Précautions :
-- - Ne modifie AUCUN identifiant technique, clé étrangère, compte utilisateur,
--   nom de table, nom de bucket ni adresse e-mail technique.
-- - Préserve intégralement « MUNE NDAHU MAHANG ».
-- ==============================================================================

-- 1. PRÉVISUALISATION (aucune modification)
SELECT 'site_settings' AS table_name, count(*) AS matching_rows
FROM public.site_settings
WHERE value ~* 'C\.I\.T\.R\.A\.G|CITRAG'
UNION ALL
SELECT 'site_contents', count(*)
FROM public.site_contents
WHERE title ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR COALESCE(subtitle, '') ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR body ~* 'C\.I\.T\.R\.A\.G|CITRAG'
UNION ALL
SELECT 'media_items', count(*)
FROM public.media_items
WHERE title ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR COALESCE(subtitle, '') ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR COALESCE(description, '') ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR COALESCE(description_html, '') ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR COALESCE(alt_text, '') ~* 'C\.I\.T\.R\.A\.G|CITRAG'
UNION ALL
SELECT 'temple_events', count(*)
FROM public.temple_events
WHERE title ~* 'C\.I\.T\.R\.A\.G|CITRAG'
   OR description ~* 'C\.I\.T\.R\.A\.G|CITRAG';

-- 2. MISE À JOUR TRANSACTIONNELLE (décommenter pour appliquer après prévisualisation)
/*
BEGIN;

UPDATE public.site_settings
SET value = replace(replace(replace(value, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    updated_at = now()
WHERE value LIKE '%C.I.T.R.A.G%' OR value LIKE '%CITRAG%';

UPDATE public.site_contents
SET title = replace(replace(replace(title, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    subtitle = replace(replace(replace(subtitle, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    body = replace(replace(replace(body, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    updated_at = now()
WHERE title LIKE '%C.I.T.R.A.G%' OR COALESCE(subtitle, '') LIKE '%C.I.T.R.A.G%' OR body LIKE '%C.I.T.R.A.G%'
   OR title LIKE '%CITRAG%' OR COALESCE(subtitle, '') LIKE '%CITRAG%' OR body LIKE '%CITRAG%';

UPDATE public.media_items
SET title = replace(replace(replace(title, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    subtitle = replace(replace(replace(subtitle, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    description = replace(replace(replace(description, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    description_html = replace(replace(replace(description_html, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    alt_text = replace(replace(replace(alt_text, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    updated_at = now()
WHERE title LIKE '%C.I.T.R.A.G%' OR COALESCE(subtitle, '') LIKE '%C.I.T.R.A.G%' OR COALESCE(description, '') LIKE '%C.I.T.R.A.G%'
   OR COALESCE(description_html, '') LIKE '%C.I.T.R.A.G%' OR COALESCE(alt_text, '') LIKE '%C.I.T.R.A.G%'
   OR title LIKE '%CITRAG%' OR COALESCE(subtitle, '') LIKE '%CITRAG%' OR COALESCE(description, '') LIKE '%CITRAG%'
   OR COALESCE(description_html, '') LIKE '%CITRAG%' OR COALESCE(alt_text, '') LIKE '%CITRAG%';

UPDATE public.temple_events
SET title = replace(replace(replace(title, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    description = replace(replace(replace(description, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    updated_at = now()
WHERE title LIKE '%C.I.T.R.A.G%' OR description LIKE '%C.I.T.R.A.G%'
   OR title LIKE '%CITRAG%' OR description LIKE '%CITRAG%';

UPDATE public.content_translations
SET title = replace(replace(replace(title, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    subtitle = replace(replace(replace(subtitle, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    body = replace(replace(replace(body, 'C.I.T.R.A.G.', 'C.I.T.R.A.B.'), 'C.I.T.R.A.G', 'C.I.T.R.A.B'), 'CITRAG', 'CITRAB'),
    updated_at = now()
WHERE COALESCE(title, '') LIKE '%C.I.T.R.A.G%' OR COALESCE(subtitle, '') LIKE '%C.I.T.R.A.G%' OR COALESCE(body, '') LIKE '%C.I.T.R.A.G%';

COMMIT;
*/
