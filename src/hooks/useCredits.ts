import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CreditsState {
  credits: number;
  plan: "free" | "premium";
  isPremium: boolean;
  loading: boolean;
}

/**
 * useCredits — fetches and manages the current user's credit balance.
 *
 * Self-healing: if the profile doesn't exist yet (trigger race) or the
 * credits column is null (migration not applied), it upserts 20 credits.
 */
export function useCredits() {
  const [state, setState] = useState<CreditsState>({
    credits: 0,
    plan: "free",
    isPremium: false,
    loading: true,
  });

  const refreshCredits = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setState((prev) => ({ ...prev, loading: false }));
        return;
      }

      const userId = session.user.id;

      // ── Fetch profile ──────────────────────────────────────────────
      let { data, error } = await supabase
        .from("profiles")
        .select("credits, plan")
        .eq("user_id", userId)
        .maybeSingle(); // maybeSingle won't throw on 0 rows

      // ── Case 1: profile doesn't exist yet (trigger race on fresh signup) ──
      if (!data && !error) {
        // Small wait then upsert a fresh profile with 20 credits
        await new Promise((r) => setTimeout(r, 500));

        await supabase.from("profiles").upsert(
          {
            user_id: userId,
            email: session.user.email,
            full_name: session.user.user_metadata?.full_name ?? "",
            credits: 20,
            plan: "free",
          },
          { onConflict: "user_id", ignoreDuplicates: false }
        );

        // Re-fetch after upsert
        const retry = await supabase
          .from("profiles")
          .select("credits, plan")
          .eq("user_id", userId)
          .maybeSingle();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;

      // ── Case 2: profile exists but credits column is null ──────────
      // This happens when the migration hasn't been applied yet to Supabase
      // OR when an old profile row existed before the column was added.
      const rawCredits = data?.credits;
      if (rawCredits === null || rawCredits === undefined) {
        // Heal it: set 20 credits
        await supabase
          .from("profiles")
          .update({ credits: 20, plan: data?.plan ?? "free" })
          .eq("user_id", userId);

        setState({
          credits: 20,
          plan: (data?.plan ?? "free") as "free" | "premium",
          isPremium: data?.plan === "premium",
          loading: false,
        });
        return;
      }

      // ── Normal case ────────────────────────────────────────────────
      const plan = (data?.plan ?? "free") as "free" | "premium";
      setState({
        credits: rawCredits,
        plan,
        isPremium: plan === "premium",
        loading: false,
      });
    } catch (err) {
      console.error("useCredits: failed to fetch credits", err);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  useEffect(() => {
    refreshCredits();

    // Re-fetch whenever the user's auth state changes
    const { data: listener } = supabase.auth.onAuthStateChange((_event) => {
      // Slight delay so Supabase trigger has time to create the profile
      setTimeout(() => refreshCredits(), 800);
    });

    return () => listener.subscription.unsubscribe();
  }, [refreshCredits]);

  /**
   * Atomically deducts 1 credit via the DB function.
   * - Premium users: always returns true (0 credits deducted)
   * - Free users with credits: deducts 1, returns true
   * - Free users with 0 credits: returns false → show upgrade modal
   */
  const deductCredit = useCallback(
    async (feature: string): Promise<boolean> => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) return false;

        // Premium: skip deduction
        if (state.isPremium) return true;

        // Check locally first — avoid DB round-trip if already 0
        if (state.credits <= 0) return false;

        const { data, error } = await supabase.rpc("deduct_credit", {
          p_user_id: session.user.id,
          p_feature: feature,
        });

        if (error) {
          // If the RPC fails (e.g. function doesn't exist yet — migration not applied),
          // fail open so the user isn't blocked
          console.warn("deductCredit RPC error (fail-open):", error.message);
          return true;
        }

        const success = data as boolean;

        // Optimistically update local state
        if (success) {
          setState((prev) => ({
            ...prev,
            credits: Math.max(0, prev.credits - 1),
          }));
        }

        return success;
      } catch (err) {
        console.error("deductCredit error:", err);
        return true; // fail open
      }
    },
    [state.isPremium, state.credits]
  );

  return { ...state, refreshCredits, deductCredit };
}
