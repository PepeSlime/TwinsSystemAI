ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS evo_image_url text,
  ADD COLUMN IF NOT EXISTS evo_model_sheet_url text,
  ADD COLUMN IF NOT EXISTS evo_model_sheet_name text,
  ADD COLUMN IF NOT EXISTS evo_model_sheet_type text,
  ADD COLUMN IF NOT EXISTS evo_reference_images jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS evo_input_materials text,
  ADD COLUMN IF NOT EXISTS evo_part_hints text;

ALTER TABLE public.overrides_runs
  ADD COLUMN IF NOT EXISTS form text NOT NULL DEFAULT 'unevo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'overrides_runs_form_check'
      AND conrelid = 'public.overrides_runs'::regclass
  ) THEN
    ALTER TABLE public.overrides_runs
      ADD CONSTRAINT overrides_runs_form_check
      CHECK (form IN ('unevo', 'evo'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';