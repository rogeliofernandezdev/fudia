-- Restaura el plan Impulso solo si no fue editado después de esta migración.
UPDATE subscription_plans p
SET trial_days=b.previous_trial_days,
    max_locations=b.previous_max_locations,
    max_users=b.previous_max_users,
    updated_at=b.previous_updated_at
FROM migration_204_impulso_plan_backup b
WHERE p.id=b.plan_id AND p.updated_at=b.migrated_at;

DROP TABLE migration_204_impulso_plan_backup;
