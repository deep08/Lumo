-- Run this file once in the Supabase SQL editor before the testing build
-- sends events. Flask writes with the service role. The anon and
-- authenticated roles have no access. Safe to run again.

CREATE TABLE IF NOT EXISTS public.product_events (
    event_id uuid PRIMARY KEY,
    received_at timestamp with time zone NOT NULL DEFAULT now(),
    occurred_at timestamp with time zone NOT NULL,
    token_hash text NOT NULL,
    session_id uuid NOT NULL,
    event_name text NOT NULL,
    platform text NOT NULL,
    properties jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT product_events_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT product_events_name_chk CHECK (
        event_name IN (
            'session_started',
            'shortcut_selected',
            'message_sent',
            'photo_attached',
            'meal_recommendation_displayed',
            'change_meal_clicked',
            'recipe_opened',
            'share_clicked',
            'new_chat_started',
            'ai_response_received',
            'ai_response_failed'
        )
    ),
    CONSTRAINT product_events_platform_chk CHECK (platform IN ('ios', 'android', 'web')),
    CONSTRAINT product_events_properties_object_chk CHECK (jsonb_typeof(properties) = 'object'),
    CONSTRAINT product_events_properties_size_chk CHECK (octet_length(properties::text) <= 500)
);

COMMENT ON TABLE public.product_events IS
    'Anonymous product events for the testing cohort. token_hash is SHA-256 hex of the device token. Do not store messages, photos, meal titles, preferences, or the raw token.';

COMMENT ON COLUMN public.product_events.token_hash IS
    'SHA-256 hex of the 256-bit device token. The same identifier as user_memory. Never store the raw token.';

COMMENT ON COLUMN public.product_events.properties IS
    'Allowlisted counts, enums, and booleans for one event. No message or response content.';

CREATE INDEX IF NOT EXISTS product_events_received_at_idx
    ON public.product_events (received_at);

CREATE INDEX IF NOT EXISTS product_events_device_event_idx
    ON public.product_events (token_hash, event_name, received_at);

CREATE TABLE IF NOT EXISTS public.analytics_exclusions (
    token_hash text PRIMARY KEY,
    note text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT analytics_exclusions_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT analytics_exclusions_note_len_chk CHECK (note IS NULL OR char_length(note) <= 80)
);

COMMENT ON TABLE public.analytics_exclusions IS
    'Device hashes left out of product_events_report. Copy token_hash from product_events. Never store the raw device token.';

CREATE OR REPLACE VIEW public.product_events_report
WITH (security_invoker = true) AS
SELECT
    event_id,
    received_at,
    occurred_at,
    token_hash,
    session_id,
    event_name,
    platform,
    properties
FROM public.product_events
WHERE NOT EXISTS (
    SELECT 1
    FROM public.analytics_exclusions excluded
    WHERE excluded.token_hash = product_events.token_hash
);

COMMENT ON VIEW public.product_events_report IS
    'Product events for reporting. Devices listed in analytics_exclusions are omitted.';

ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_exclusions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_events FROM PUBLIC;
REVOKE ALL ON TABLE public.product_events FROM anon;
REVOKE ALL ON TABLE public.product_events FROM authenticated;

REVOKE ALL ON TABLE public.analytics_exclusions FROM PUBLIC;
REVOKE ALL ON TABLE public.analytics_exclusions FROM anon;
REVOKE ALL ON TABLE public.analytics_exclusions FROM authenticated;

REVOKE ALL ON TABLE public.product_events_report FROM PUBLIC;
REVOKE ALL ON TABLE public.product_events_report FROM anon;
REVOKE ALL ON TABLE public.product_events_report FROM authenticated;

GRANT ALL ON TABLE public.product_events TO postgres;
GRANT ALL ON TABLE public.product_events TO service_role;

GRANT ALL ON TABLE public.analytics_exclusions TO postgres;
GRANT ALL ON TABLE public.analytics_exclusions TO service_role;

GRANT SELECT ON TABLE public.product_events_report TO postgres;
GRANT SELECT ON TABLE public.product_events_report TO service_role;
