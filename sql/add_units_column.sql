-- SQL to add support for unit management in the houses table
-- Execute this in your Supabase SQL Editor. It is safe and does not delete existing data.

ALTER TABLE public.houses
ADD COLUMN IF NOT EXISTS units JSONB DEFAULT '[]'::jsonb;

-- Note: 'houses' is the assumed table name. If your table name is different (e.g. 'properties'),
-- replace 'houses' with your actual table name in the command above.
