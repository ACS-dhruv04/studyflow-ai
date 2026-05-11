import { useState, useEffect } from "react";
import { CreditCard, Check, Crown, Zap, Star, Loader2, Sparkles, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID || "";

const plans = [
  {
    id: "free",
    name: "Free",
    price: "₹0",
    period: "forever",
    icon: Zap,
    features: ["20 AI credits to start", "1 credit per AI feature use", "All features accessible", "Focus tracker", "7-day analytics"],
    color: "border-border",
    buttonVariant: "outline" as const,
  },
  {
    id: "premium",
    name: "Premium",
    price: "₹799",
    period: "/month",
    icon: Crown,
    popular: true,
    features: ["Unlimited AI credits", "Unlimited summaries & quizzes", "Unlimited flashcards", "Advanced analytics", "Priority AI responses", "Study planner & doubt solver"],
    color: "border-primary",
    buttonVariant: "default" as const,
  },
  {
    id: "topup",
    name: "Credit Top-up",
    price: "₹399",
    period: "one-time",
    icon: Star,
    features: ["50 credits added instantly", "Never expires", "Stackable with existing credits", "Great for occasional use"],
    color: "border-chart-3",
    buttonVariant: "outline" as const,
  },
];

interface BillingProps {
  isPremium?: boolean;
  credits?: number;
  onCreditsChanged?: () => void;
}

/** Dynamically load the Razorpay checkout script */
function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const Billing = ({ isPremium = false, credits = 0, onCreditsChanged }: BillingProps) => {
  const [currentPlan, setCurrentPlan] = useState("free");
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchSubscription();
    // Pre-load Razorpay script
    loadRazorpayScript();
  }, []);

  const fetchSubscription = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data } = await supabase
        .from("subscriptions")
        .select("*")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (data) setCurrentPlan(data.plan);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Opens Razorpay Checkout popup for the selected plan.
   * Flow: create-order → Razorpay popup → verify-payment → refresh credits
   */
  const handleSubscribe = async (planId: string) => {
    if (planId === "free") return;
    if (planId === "premium" && isPremium) return;

    setUpgrading(planId);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Not logged in", description: "Please log in first.", variant: "destructive" });
        return;
      }

      if (!RAZORPAY_KEY_ID) {
        toast({
          title: "Razorpay Not Configured",
          description: "Missing VITE_RAZORPAY_KEY_ID in .env file. Add your Razorpay Key ID and restart the dev server.",
          variant: "destructive",
        });
        return;
      }

      // Load Razorpay script if not already loaded
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        toast({ title: "Error", description: "Failed to load Razorpay. Check your internet connection.", variant: "destructive" });
        return;
      }

      // ── Step 1: Create order via edge function ────────────────────────
      const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
      const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

      const orderResponse = await fetch(`${SUPABASE_URL}/functions/v1/create-order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session.access_token}`,
          "apikey": SUPABASE_KEY,
        },
        body: JSON.stringify({
          planType: planId === "premium" ? "premium" : "topup",
          userId: session.user.id,
        }),
      });

      const rawText = await orderResponse.text();
      console.log("create-order raw:", orderResponse.status, rawText);

      let orderData: any;
      try {
        orderData = JSON.parse(rawText);
      } catch {
        throw new Error(`Edge function returned non-JSON: ${rawText.slice(0, 200)}`);
      }

      if (!orderResponse.ok) {
        throw new Error(orderData?.error || `Edge function error (${orderResponse.status}): ${rawText.slice(0, 200)}`);
      }
      if (!orderData?.orderId) throw new Error(`Unexpected response: ${rawText.slice(0, 200)}`);

      // ── Step 2: Open Razorpay Checkout popup ──────────────────────────
      const options = {
        key: RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "StudyFlow AI",
        description: orderData.description,
        order_id: orderData.orderId,
        prefill: {
          email: session.user.email,
          name: session.user.user_metadata?.full_name || "",
        },
        theme: {
          color: "#7c3aed", // Purple to match app theme
        },
        handler: async (response: any) => {
          // ── Step 3: Verify payment via edge function ───────────────────
          try {
            const { data: verifyData, error: verifyError } = await supabase.functions.invoke("verify-payment", {
              body: {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planType: planId === "premium" ? "premium" : "topup",
                userId: session.user.id,
              },
            });

            if (verifyError || !verifyData?.success) {
              throw new Error(verifyError?.message || verifyData?.error || "Verification failed");
            }

            // ✅ Payment successful!
            toast({
              title: "🎉 Payment Successful!",
              description: verifyData.message,
            });

            // Refresh credits & subscription
            setTimeout(() => {
              onCreditsChanged?.();
              fetchSubscription();
            }, 1000);
          } catch (verifyErr: any) {
            console.error("Payment verification error:", verifyErr);
            toast({
              title: "Verification Error",
              description: "Payment was received but verification failed. Your credits will be updated shortly. Contact support if the issue persists.",
              variant: "destructive",
            });
            // Still refresh after a delay — webhook may handle it
            setTimeout(() => onCreditsChanged?.(), 5000);
          }
        },
        modal: {
          ondismiss: () => {
            setUpgrading(null);
            toast({
              title: "Payment Cancelled",
              description: "No charges were made. You can try again anytime.",
            });
          },
        },
      };

      const razorpay = new (window as any).Razorpay(options);
      razorpay.on("payment.failed", (response: any) => {
        console.error("Razorpay payment failed:", response.error);
        toast({
          title: "Payment Failed",
          description: response.error?.description || "Something went wrong. Please try again.",
          variant: "destructive",
        });
        setUpgrading(null);
      });
      razorpay.open();
    } catch (err: any) {
      console.error("Razorpay checkout error:", err);
      toast({
        title: "Checkout Error",
        description: err.message || "Something went wrong. Please try again.",
        variant: "destructive",
      });
    } finally {
      // Don't clear upgrading here — Razorpay popup is async
      // It's cleared in handler/ondismiss/payment.failed
      if (upgrading === planId) {
        // Small fallback timeout in case none of the callbacks fire
        setTimeout(() => setUpgrading(null), 30000);
      }
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
          <CreditCard className="h-8 w-8 text-chart-4" /> Billing & Plans
        </h1>
        <p className="text-muted-foreground">Choose the plan that fits your study needs</p>
      </div>

      {/* Credit & Plan status banner */}
      <div className="glass-card p-5 mb-8 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <div className={`h-12 w-12 rounded-xl flex items-center justify-center ${
            isPremium ? "bg-amber-400/10" : "bg-primary/10"
          }`}>
            {isPremium
              ? <Crown className="h-6 w-6 text-amber-400" />
              : <Zap className="h-6 w-6 text-primary" />}
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Current Plan</p>
            <p className="text-lg font-bold gradient-text capitalize">{isPremium ? "Premium" : currentPlan}</p>
          </div>
          {!isPremium && (
            <div className="border-l border-border/50 pl-4 ml-2">
              <p className="text-sm text-muted-foreground">Credits Remaining</p>
              <p className={`text-lg font-bold ${credits <= 5 ? "text-destructive" : "text-primary"}`}>
                {credits}
                <span className="text-sm font-normal text-muted-foreground ml-1">/ 20</span>
              </p>
            </div>
          )}
        </div>
        {isPremium
          ? <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-amber-400/10 text-amber-400 border border-amber-400/20"><Crown className="h-3 w-3" /> Premium Active</span>
          : <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary">Active</span>
        }
      </div>

      {/* Plans grid */}
      <div className="grid md:grid-cols-3 gap-6">
        {plans.map((plan) => (
          <div key={plan.id} className={`glass-card p-6 relative ${plan.color} ${plan.popular ? "ring-2 ring-primary" : ""}`}>
            {plan.popular && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-primary text-primary-foreground text-xs font-medium">
                Most Popular
              </div>
            )}
            <div className="flex items-center gap-2 mb-4">
              <plan.icon className={`h-5 w-5 ${plan.popular ? "text-primary" : "text-muted-foreground"}`} />
              <h3 className="text-lg font-bold">{plan.name}</h3>
            </div>
            <div className="mb-6">
              <span className="text-4xl font-bold">{plan.price}</span>
              <span className="text-muted-foreground text-sm">{plan.period}</span>
            </div>
            <ul className="space-y-3 mb-8">
              {plan.features.map((f) => (
                <li key={f} className="flex items-center gap-2 text-sm">
                  <Check className="h-4 w-4 text-primary shrink-0" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Button
              variant={plan.buttonVariant}
              className={`w-full ${
                plan.popular ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""
              }`}
              disabled={(
                (plan.id === "free" && !isPremium) ||
                (plan.id === "premium" && isPremium)
              ) || !!upgrading}
              onClick={() => handleSubscribe(plan.id)}
            >
              {upgrading === plan.id ? (
                <><Loader2 className="h-4 w-4 animate-spin mr-1" /> Processing…</>
              ) : plan.id === "topup" ? (
                <><Sparkles className="h-4 w-4 mr-1" /> Buy 50 Credits</>
              ) : isPremium && plan.id === "premium" ? (
                "Current Plan"
              ) : !isPremium && plan.id === "free" ? (
                "Current Plan"
              ) : (
                plan.id === "premium" ? <><Crown className="h-4 w-4 mr-1" /> Upgrade Now</> : "Select Plan"
              )}
            </Button>
          </div>
        ))}
      </div>

      {/* Razorpay info footer */}
      <div className="mt-8 glass-card p-4 flex items-start gap-3">
        <div className="h-8 w-8 rounded-lg bg-[#072654]/10 flex items-center justify-center shrink-0 mt-0.5">
          <ShieldCheck className="h-4 w-4 text-[#072654] dark:text-blue-400" />
        </div>
        <div>
          <p className="text-sm font-medium">Secure payments powered by Razorpay</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Your payment information is securely processed by Razorpay. We support UPI, cards, wallets, and net banking.
            {!RAZORPAY_KEY_ID && (
              <span className="block mt-1 text-amber-500">
                ⚠ Razorpay not configured. Add <code className="bg-secondary px-1 rounded text-[10px]">VITE_RAZORPAY_KEY_ID</code> to your <code className="bg-secondary px-1 rounded text-[10px]">.env</code> file.
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
};

export default Billing;
