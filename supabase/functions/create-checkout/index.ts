import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY");
    if (!STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY not configured");

    const stripe = new Stripe(STRIPE_SECRET_KEY, {
      apiVersion: "2024-06-20",
    });

    const { priceId, mode, userId, userEmail, successUrl, cancelUrl } =
      await req.json();

    if (!priceId || !mode || !userId || !userEmail) {
      throw new Error("Missing required fields: priceId, mode, userId, userEmail");
    }

    // Build Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode, // "subscription" | "payment"
      customer_email: userEmail,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url:
        successUrl ||
        `${req.headers.get("origin") || "http://localhost:8080"}/dashboard?payment=success`,
      cancel_url:
        cancelUrl ||
        `${req.headers.get("origin") || "http://localhost:8080"}/dashboard?payment=cancelled`,
      metadata: {
        user_id: userId,
        price_id: priceId,
        mode,
      },
      // For subscriptions: allow promo codes
      allow_promotion_codes: mode === "subscription",
    });

    return new Response(JSON.stringify({ url: session.url, sessionId: session.id }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("create-checkout error:", err.message);
    return new Response(
      JSON.stringify({ error: err.message }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
