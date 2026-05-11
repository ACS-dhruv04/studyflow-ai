import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Brain, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const Signup = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { supabase } = await import("@/integrations/supabase/client");

      // Sign up WITHOUT emailRedirectTo → no email confirmation needed
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: name } },
      });
      if (error) throw error;

      const user = data.user;
      if (user) {
        // Immediately upsert the profile with 20 credits.
        // This is the single source of truth — works whether the DB trigger
        // has already fired or not (ON CONFLICT does nothing if trigger was faster).
        const { error: profileError } = await supabase.from("profiles").upsert(
          {
            user_id: user.id,
            full_name: name,
            email: email,
            credits: 20,
            plan: "free",
          },
          { onConflict: "user_id", ignoreDuplicates: false }
        );

        if (profileError) {
          // Profile may already exist (trigger was faster) — try UPDATE instead
          await supabase
            .from("profiles")
            .update({ credits: 20, plan: "free", full_name: name })
            .eq("user_id", user.id)
            .is("credits", null); // only update if credits not already set
        }

        // Assign 'user' role if not already set
        await supabase
          .from("user_roles")
          .upsert({ user_id: user.id, role: "user" }, { onConflict: "user_id,role", ignoreDuplicates: true });
      }

      toast({ title: "Welcome to StudyFlow AI! 🎉", description: "You have 20 free credits to get started." });
      navigate("/dashboard");
    } catch (err: any) {
      toast({ title: "Signup failed", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <Link to="/" className="flex items-center gap-2 justify-center mb-8">
          <Brain className="h-8 w-8 text-primary" />
          <span className="text-2xl font-bold gradient-text">StudyFlow AI</span>
        </Link>
        <div className="glass-card p-8">
          <h1 className="text-2xl font-bold mb-2">Create Account</h1>
          <p className="text-muted-foreground mb-6">Start your smarter study journey — get 20 free credits</p>
          <form onSubmit={handleSignup} className="space-y-4">
            <div>
              <Label htmlFor="name">Full Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="John Doe" required className="mt-1 bg-secondary border-border" />
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com" required className="mt-1 bg-secondary border-border" />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <div className="relative mt-1">
                <Input id="password" type={showPassword ? "text" : "password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder="Min 6 characters" required minLength={6}
                  className="bg-secondary border-border pr-10" />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {/* Free credits badge */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/5 border border-primary/10">
              <span className="text-lg">⚡</span>
              <p className="text-xs text-muted-foreground">You'll receive <span className="text-primary font-semibold">20 free credits</span> instantly — no card required</p>
            </div>
            <Button type="submit" className="w-full bg-primary text-primary-foreground hover:bg-primary/90" disabled={loading}>
              {loading ? "Creating account..." : "Create Account & Get 20 Credits"}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground mt-6">
            Already have an account? <Link to="/login" className="text-primary hover:underline">Sign in</Link>
          </p>
        </div>
        <p className="text-center text-xs text-muted-foreground/50 mt-6">
          © 2026 StudyFlow AI. All rights reserved.
        </p>
      </div>
    </div>
  );
};

export default Signup;