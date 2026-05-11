import { Crown, Zap, X, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  onGoToBilling: () => void;
}

/**
 * UpgradeModal — shown when a free user runs out of credits.
 * Offers two paths: upgrade to Premium or close.
 */
const UpgradeModal = ({ open, onClose, onGoToBilling }: UpgradeModalProps) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal card */}
      <div className="relative z-10 w-full max-w-md animate-in fade-in zoom-in-95 duration-200">
        <div className="glass-card border border-border/60 p-8 rounded-2xl shadow-2xl">
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Icon */}
          <div className="flex justify-center mb-5">
            <div className="relative">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-amber-500/20 to-primary/20 flex items-center justify-center border border-amber-500/20">
                <Zap className="h-8 w-8 text-amber-400" />
              </div>
              <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-destructive flex items-center justify-center text-[10px] font-bold text-white">
                0
              </span>
            </div>
          </div>

          {/* Heading */}
          <h2 className="text-2xl font-bold text-center mb-2">
            Out of Credits!
          </h2>
          <p className="text-muted-foreground text-center text-sm mb-6 leading-relaxed">
            You've used all your free credits. Upgrade to{" "}
            <span className="text-primary font-semibold">Premium</span> for
            unlimited AI-powered studying, or grab a credit top-up to keep
            going.
          </p>

          {/* Feature highlights */}
          <div className="bg-primary/5 border border-primary/10 rounded-xl p-4 mb-6 space-y-2">
            {[
              "Unlimited AI summaries, quizzes & flashcards",
              "Unlimited doubt solving & study plans",
              "Priority AI responses",
              "Full analytics history",
            ].map((feat) => (
              <div key={feat} className="flex items-center gap-2 text-sm">
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{feat}</span>
              </div>
            ))}
          </div>

          {/* CTAs */}
          <div className="space-y-3">
            <Button
              className="w-full bg-gradient-to-r from-primary to-primary/80 text-primary-foreground hover:opacity-90 h-11 text-base font-semibold"
              onClick={onGoToBilling}
            >
              <Crown className="h-4 w-4 mr-2" />
              Upgrade to Premium — ₹799/mo
            </Button>
            <Button
              variant="outline"
              className="w-full h-10"
              onClick={onGoToBilling}
            >
              <Zap className="h-4 w-4 mr-2" />
              Buy 50 Credits — ₹399
            </Button>
            <button
              onClick={onClose}
              className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors py-1"
            >
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UpgradeModal;
