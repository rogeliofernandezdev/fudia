-- Atajos rápidos de notas para comandas por empresa (ej. «Sin ají», «Sin cebolla», «Sin hielo»).
-- Reutiliza normalize_allergen_name para evitar duplicados ignorando tildes y mayúsculas.
CREATE TABLE IF NOT EXISTS note_shortcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label varchar(40) NOT NULL,
  normalized_label text GENERATED ALWAYS AS (normalize_allergen_name(label)) STORED,
  scope varchar(20) NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'kitchen', 'bar')),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_note_shortcuts_org_label
  ON note_shortcuts(organization_id, normalized_label);

CREATE INDEX IF NOT EXISTS idx_note_shortcuts_org_active_sort
  ON note_shortcuts(organization_id, active, sort_order, normalized_label);
