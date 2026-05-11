-- ─────────────────────────────────────────────────────────────
-- Credit System Migration
-- ─────────────────────────────────────────────────────────────

-- 1. Add credits + plan columns to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS credits INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS welcome_email_sent BOOLEAN NOT NULL DEFAULT false;

-- Give existing users 20 credits if they don't have any set (null-safe)
UPDATE public.profiles SET credits = 20 WHERE credits IS NULL;

-- 2. Feature usage tracking table
CREATE TABLE IF NOT EXISTS public.feature_usage (
  id          UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  feature     TEXT NOT NULL,          -- 'summarize' | 'quiz' | 'flashcards' | 'study_plan' | 'doubt_solver'
  credits_used INTEGER NOT NULL DEFAULT 1,
  created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.feature_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own usage" ON public.feature_usage
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins view all usage" ON public.feature_usage
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- 3. Atomic credit deduction function
--    Returns TRUE  → credit deducted (or premium user, free pass)
--    Returns FALSE → no credits left (should show upgrade modal)
CREATE OR REPLACE FUNCTION public.deduct_credit(p_user_id UUID, p_feature TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan    TEXT;
  v_credits INT;
BEGIN
  SELECT plan, credits
  INTO   v_plan, v_credits
  FROM   public.profiles
  WHERE  user_id = p_user_id
  FOR UPDATE;           -- row-level lock prevents race conditions

  -- Premium users: never deduct, always succeed
  IF v_plan = 'premium' THEN
    INSERT INTO public.feature_usage (user_id, feature, credits_used)
    VALUES (p_user_id, p_feature, 0);
    RETURN TRUE;
  END IF;

  -- Insufficient credits
  IF v_credits <= 0 THEN
    RETURN FALSE;
  END IF;

  -- Deduct 1 credit and log usage
  UPDATE public.profiles
  SET    credits = credits - 1
  WHERE  user_id = p_user_id;

  INSERT INTO public.feature_usage (user_id, feature, credits_used)
  VALUES (p_user_id, p_feature, 1);

  RETURN TRUE;
END;
$$;

-- 4. Add credits function (used by Stripe webhook and admin panel)
CREATE OR REPLACE FUNCTION public.add_credits(p_user_id UUID, p_amount INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET    credits = credits + p_amount
  WHERE  user_id = p_user_id;
END;
$$;

-- 5. Set plan + unlimited credits function (used by Stripe webhook on premium upgrade)
CREATE OR REPLACE FUNCTION public.set_premium(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET    plan    = 'premium',
         credits = 999999
  WHERE  user_id = p_user_id;

  -- Upsert subscriptions table to keep it in sync
  INSERT INTO public.subscriptions (user_id, plan, status, started_at, expires_at)
  VALUES (
    p_user_id, 'premium', 'active', now(),
    now() + INTERVAL '30 days'
  )
  ON CONFLICT (user_id)
  DO UPDATE SET plan = 'premium', status = 'active',
                started_at = now(), expires_at = now() + INTERVAL '30 days';
END;
$$;

-- 6. Update the signup trigger to grant 20 free credits on new user creation
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, full_name, email, credits, plan)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.email,
    20,
    'free'
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user')
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;
