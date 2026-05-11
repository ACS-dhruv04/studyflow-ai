/**
 * create-order — Creates a Razorpay order for Premium subscription or credit top-up.
 *
 * Body: { planType: "premium" | "topup", userId: string }
 * Returns: { orderId, amount, currency, planType }
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Prices in paise (₹799 = 79900 paise, ₹399 = 39900 paise)
const PLANS: Record<string, { amount: number; description: string }> = {
  premium: { amount: 79900, description: "StudyFlow Premium — ₹799/month" },
  topup: { amount: 39900, description: "StudyFlow — 50 Credit Top-up" },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const RAZORPAY_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID");
    const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET");

    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      throw new Error("Razorpay API keys not configured");
    }

    const { planType, userId } = await req.json();

    if (!planType || !userId) {
      throw new Error("Missing required fields: planType, userId");
    }

    const plan = PLANS[planType];
    if (!plan) {
      throw new Error(`Invalid planType: ${planType}. Must be "premium" or "topup"`);
    }

    // ── Create Razorpay Order via REST API ─────────────────────────────
    const authHeader = btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`);

    const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify({
        amount: plan.amount,
        currency: "INR",
        receipt: `sf_${planType.slice(0, 3)}_${Date.now()}`,
        notes: {
          user_id: userId,
          plan_type: planType,
        },
      }),
    });

    if (!orderResponse.ok) {
      const errText = await orderResponse.text();
      throw new Error(`Razorpay API error: ${errText}`);
    }

    const order = await orderResponse.json();

    return new Response(
      JSON.stringify({
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        planType,
        description: plan.description,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("create-order error:", err.message);
    return new Response(
      JSON.stringify({ error: err.message }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
