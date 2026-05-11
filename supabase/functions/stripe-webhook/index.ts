import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, stripe-signature",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY");
  const STRIPE_WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("Missing required environment variables");
    return new Response("Missing env vars", { status: 500 });
  }

  const stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2024-06-20" });

  // Use service role to bypass RLS for server-side updates
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // Verify Stripe webhook signature
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature!, STRIPE_WEBHOOK_SECRET);
  } catch (err: any) {
    console.error("Webhook signature verification failed:", err.message);
    return new Response(`Webhook Error: ${err.message}`, { status: 400 });
  }

  console.log("Stripe event received:", event.type);

  // ── Handle checkout.session.completed ──────────────────────────────
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.user_id;
    const mode = session.metadata?.mode || session.mode;
    const priceId = session.metadata?.price_id;

    if (!userId) {
      console.error("No user_id in session metadata");
      return new Response("No user_id", { status: 400 });
    }

    console.log(`Payment completed for user ${userId}, mode: ${mode}, price: ${priceId}`);

    if (mode === "subscription") {
      // ── Premium subscription: unlimited credits ────────────────────
      const { error } = await supabase.rpc("set_premium", { p_user_id: userId });
      if (error) {
        console.error("set_premium RPC error:", error);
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

    } else if (mode === "payment") {
      // ── One-time credit top-up: +50 credits ───────────────────────
      const { error } = await supabase.rpc("add_credits", {
        p_user_id: userId,
        p_amount: 50,
      });
      if (error) {
        console.error("add_credits RPC error:", error);
        // Fallback: direct update
        await supabase.rpc("add_credits", { p_user_id: userId, p_amount: 50 });
      }

      console.log(`✅ Added 50 credits to user ${userId}`);
    }
  }

  // ── Handle subscription cancelled / expired ────────────────────────
  if (
    event.type === "customer.subscription.deleted" ||
    event.type === "customer.subscription.updated"
  ) {
    const subscription = event.data.object as Stripe.Subscription;
    const status = subscription.status;

    // Find user by Stripe customer ID
    const customerId = subscription.customer as string;
    const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
    const userEmail = customer.email;

    if (userEmail) {
      // Downgrade to free if subscription cancelled
      if (status === "canceled" || status === "unpaid") {
        const { data: profile } = await supabase
          .from("profiles")
          .select("user_id")
          .eq("email", userEmail)
          .single();

        if (profile) {
          await supabase
            .from("profiles")
            .update({ plan: "free", credits: 5 }) // Give 5 leftover credits
            .eq("user_id", profile.user_id);

          await supabase
            .from("subscriptions")
            .update({ plan: "free", status: "cancelled" })
            .eq("user_id", profile.user_id);

          console.log(`✅ Downgraded user ${userEmail} to free plan`);
        }
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
