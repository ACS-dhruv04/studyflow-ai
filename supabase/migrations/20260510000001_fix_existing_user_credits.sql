-- ─────────────────────────────────────────────────────────────
-- FIX: Give 20 credits to all existing users who have 0 or null credits
-- Run this in Supabase SQL Editor ONCE
-- ─────────────────────────────────────────────────────────────

-- 1. Add columns if not already done by the previous migration
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS credits INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';

-- 2. Fix existing users with 0 or NULL credits (free plan only)
UPDATE public.profiles
SET credits = 20
WHERE (credits IS NULL OR credits = 0)
  AND (plan IS NULL OR plan = 'free');

-- 3. Fix any profiles where plan column is null
UPDATE public.profiles
SET plan = 'free'
WHERE plan IS NULL;

-- 4. Confirm results
SELECT
  COUNT(*) as total_profiles,
  COUNT(*) FILTER (WHERE credits > 0) as profiles_with_credits,
  COUNT(*) FILTER (WHERE credits = 0) as profiles_with_zero,
  AVG(credits)::INT as avg_credits
FROM public.profiles;
