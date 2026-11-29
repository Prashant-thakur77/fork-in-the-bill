-- Site experiment 1 (prereg/experiment-site-1.md): one row per browser that took part. vid is the
-- random id in the visitor's first-party cookie. No IP address, user agent or anything else
-- about a person is stored.
CREATE TABLE IF NOT EXISTS site_ab (
  vid        TEXT    PRIMARY KEY,        -- 32 hex characters, random
  arm        TEXT    NOT NULL,           -- control | use_it, as Flagsmith assigned and the page showed
  exposed_at INTEGER,                    -- server unix seconds of the exposure sent to Flagsmith
  clicked_at INTEGER                     -- server unix seconds of the first click on the hero's main button
);
CREATE INDEX IF NOT EXISTS site_ab_arm ON site_ab (arm);
