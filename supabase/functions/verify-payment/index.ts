/**
 * verify-payment — Verifies Razorpay payment signature and updates the database.
 *
 * Body: {
 *   razorpay_order_id: string,
 *   razorpay_payment_id: string,
 *   razorpay_signature: string,
 *   planType: "premium" | "topup",
 *   userId: string
 * }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

async function verifySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = encoder.encode(`${orderId}|${paymentId}`);
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, data);
  const expectedSignature = Array.from(new Uint8Array(signatureBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return expectedSignature === signature;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!RAZORPAY_KEY_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Missing required environment variables");
    }

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      planType,
      userId,
    } = await req.json();

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !planType ||
      !userId
    ) {
      throw new Error("Missing required fields");
    }

    // ── Verify signature ────────────────────────────────────────────────
    const isValid = await verifySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      RAZORPAY_KEY_SECRET
    );

    if (!isValid) {
      console.error("Payment signature verification FAILED");
      return new Response(
        JSON.stringify({ success: false, error: "Invalid payment signature" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`✅ Payment verified: ${razorpay_payment_id} for user ${userId}`);

    // ── Update database ─────────────────────────────────────────────────
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    if (planType === "premium") {
      // Upgrade to premium — unlimited credits
      const { error: rpcError } = await supabase.rpc("set_premium", {
        p_user_id: userId,
      });

      if (rpcError) {
        console.error("set_premium RPC error:", rpcError);
        // Fallback: direct update
        await supabase
          .from("profiles")
          .update({ plan: "premium", credits: 999999 })
          .eq("user_id", userId);
      }

      // Record in subscriptions table
      await supabase.from("subscriptions").upsert(
        {
          user_id: userId,
          plan: "premium",
          status: "active",
          started_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
        },
        { onConflict: "user_id" }
      );

      console.log(`✅ User ${userId} upgraded to Premium`);
    } else if (planType === "topup") {
      // Add 50 credits
      const { error: rpcError } = await supabase.rpc("add_credits", {
        p_user_id: userId,
        p_amount: 50,
      });

      if (rpcError) {
        console.error("add_credits RPC error:", rpcError);
        // Fallback: direct update
        const { data: profile } = await supabase
          .from("profiles")
          .select("credits")
          .eq("user_id", userId)
          .single();
        if (profile) {
          await supabase
            .from("profiles")
            .update({ credits: (profile.credits || 0) + 50 })
            .eq("user_id", userId);
        }
      }

      console.log(`✅ Added 50 credits to user ${userId}`);
    }

    // ── Log the payment ──────────────────────────────────────────────────
    // Store payment record for admin visibility (optional — uses feature_usage table)
    await supabase.from("feature_usage").insert({
      user_id: userId,
      feature: `payment_${planType}`,
      credits_used: planType === "premium" ? 0 : -50, // negative = credits added
    });

    return new Response(
      JSON.stringify({
        success: true,
        planType,
        message:
          planType === "premium"
            ? "Upgraded to Premium! Enjoy unlimited credits."
            : "50 credits added to your account!",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("verify-payment error:", err.message);
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
