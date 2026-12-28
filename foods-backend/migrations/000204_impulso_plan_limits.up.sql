-- Ajuste comercial del plan Impulso: 1 día de prueba gratuita, 2 locales y 12 usuarios.
CREATE TABLE migration_204_impulso_plan_backup (
  plan_id uuid PRIMARY KEY,
  previous_trial_days integer NOT NULL,
  previous_max_locations integer,
  previous_max_users integer,
  previous_updated_at timestamptz NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO migration_204_impulso_plan_backup(
  plan_id,previous_trial_days,previous_max_locations,previous_max_users,previous_updated_at
)
SELECT id,trial_days,max_locations,max_users,updated_at
FROM subscription_plans
WHERE code='impulso'
  AND (trial_days IS DISTINCT FROM 1 OR max_locations IS DISTINCT FROM 2 OR max_users IS DISTINCT FROM 12)
ON CONFLICT(plan_id) DO NOTHING;

UPDATE subscription_plans p
SET trial_days=1,
    max_locations=2,
    max_users=12,
    updated_at=b.migrated_at
FROM migration_204_impulso_plan_backup b
WHERE p.id=b.plan_id;
