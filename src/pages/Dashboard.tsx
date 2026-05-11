import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Brain, BookOpen, Zap, FileText, BarChart3, Target, LogOut, Shield, CreditCard, CalendarDays, MessageCircle, Crown, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useCredits } from "@/hooks/useCredits";
import UpgradeModal from "@/components/UpgradeModal";
import DashboardHome from "@/components/dashboard/DashboardHome";
import Summarizer from "@/components/dashboard/Summarizer";
import QuizGenerator from "@/components/dashboard/QuizGenerator";
import Flashcards from "@/components/dashboard/Flashcards";
import FocusTracker from "@/components/dashboard/FocusTracker";
import StudyAnalytics from "@/components/dashboard/StudyAnalytics";
import Billing from "@/components/dashboard/Billing";
import StudyPlanner from "@/components/dashboard/StudyPlanner";
import DoubtSolver from "@/components/dashboard/DoubtSolver";

export interface FocusTrackerState {
  isTracking: boolean;
  totalTime: number;
  focusedTime: number;
  tabSwitches: number;
  distractions: { time: string; type: string }[];
  isVisible: boolean;
  history: SessionRecord[];
  showHistory: boolean;
  startTime: string | null;
}

export interface SessionRecord {
  id: string;
  duration_seconds: number;
  focus_score: number;
  tab_switches: number;
  created_at: string;
}

const DEFAULT_FOCUS_STATE: FocusTrackerState = {
  isTracking: false,
  totalTime: 0,
  focusedTime: 0,
  tabSwitches: 0,
  distractions: [],
  isVisible: true,
  history: [],
  showHistory: false,
  startTime: null,
};

const navItems = [
  { id: "home", label: "Dashboard", icon: BarChart3 },
  { id: "summarizer", label: "Summarizer", icon: FileText },
  { id: "quiz", label: "Quiz Generator", icon: Zap },
  { id: "flashcards", label: "Flashcards", icon: BookOpen },
  { id: "focus", label: "Focus Tracker", icon: Target },
  { id: "planner", label: "Study Planner", icon: CalendarDays },
  { id: "doubt", label: "Doubt Solver", icon: MessageCircle },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "billing", label: "Billing", icon: CreditCard },
];

const Dashboard = () => {
  // Restore last active tab from sessionStorage so refresh keeps you on same tab
  const [activeTab, setActiveTab] = useState<string>(() => {
    return sessionStorage.getItem("activeTab") || "home";
  });
  const [user, setUser] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [focusState, setFocusState] = useState<FocusTrackerState>(DEFAULT_FOCUS_STATE);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const { credits, isPremium, deductCredit, refreshCredits } = useCredits();

  // isPageVisible tracks REAL browser tab switches only (not internal navigation)
  const isPageVisibleRef = useRef<boolean>(!document.hidden);

  // intervalRef lives in Dashboard so timer NEVER stops on internal tab switch
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const isTrackingRef = useRef<boolean>(false);
  isTrackingRef.current = focusState.isTracking;

  const navigate = useNavigate();
  const { toast } = useToast();

  // Persist active tab to sessionStorage whenever it changes
  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    sessionStorage.setItem("activeTab", tabId);
    setIsSidebarOpen(false); // Close sidebar on mobile after clicking
  };

  // Auth check

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login"); return; }
      setUser(session.user);
      await supabase.from("profiles").update({ last_active: new Date().toISOString() }).eq("user_id", session.user.id);
      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", session.user.id);
      if (roles?.some((r: any) => r.role === "admin")) setIsAdmin(true);
    };
    checkAuth();
  }, [navigate]);

  // Visibility listener - fires ONLY on real browser tab/window switch, never on internal nav
  const handleVisibilityChange = useCallback(() => {
    if (!isTrackingRef.current) return;
    const visible = !document.hidden;
    isPageVisibleRef.current = visible;
    setFocusState((p) => ({ ...p, isVisible: visible }));
    if (!visible) {
      setFocusState((p) => ({
        ...p,
        tabSwitches: p.tabSwitches + 1,
        distractions: [
          { time: new Date().toLocaleTimeString(), type: "Tab switched" },
          ...p.distractions,
        ],
      }));
    }
  }, []);

  useEffect(() => {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [handleVisibilityChange]);

  // Timer lives in Dashboard — survives all internal tab switches
  // Uses isPageVisibleRef (not document.hidden) to correctly count focused time
  useEffect(() => {
    if (focusState.isTracking) {
      // Clear any existing interval first to avoid doubles
      if (intervalRef.current) clearInterval(intervalRef.current);

      intervalRef.current = setInterval(() => {
        setFocusState((p) => ({
          ...p,
          totalTime: p.totalTime + 1,
          // Only count as focused if browser tab is actually visible
          focusedTime: isPageVisibleRef.current ? p.focusedTime + 1 : p.focusedTime,
        }));
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [focusState.isTracking]);

  const handleLogout = async () => {
    sessionStorage.removeItem("activeTab");
    await supabase.auth.signOut();
    navigate("/");
  };

  /** Called by AI components when credits are exhausted */
  const handleOutOfCredits = useCallback(() => {
    setShowUpgradeModal(true);
  }, []);

  /** Navigate to billing tab and close modal */
  const goToBilling = useCallback(() => {
    setShowUpgradeModal(false);
    handleTabChange("billing");
  }, []);

  const renderContent = () => {
    const creditProps = { deductCredit, onOutOfCredits: handleOutOfCredits };
    switch (activeTab) {
      case "summarizer": return <Summarizer {...creditProps} />;
      case "quiz": return <QuizGenerator {...creditProps} />;
      case "flashcards": return <Flashcards {...creditProps} />;
      case "focus": return (
        <FocusTracker
          state={focusState}
          onStateChange={setFocusState}
          toast={toast}
        />
      );
      case "planner": return <StudyPlanner {...creditProps} />;
      case "doubt": return <DoubtSolver {...creditProps} />;
      case "analytics": return <StudyAnalytics />;
      case "billing": return <Billing isPremium={isPremium} credits={credits} onCreditsChanged={refreshCredits} />;
      default: return <DashboardHome credits={credits} isPremium={isPremium} />;
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col md:flex-row">
      {/* Upgrade Modal */}
      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        onGoToBilling={goToBilling}
      />

      {/* Mobile Header */}
      <header className="md:hidden flex items-center justify-between p-4 border-b border-border/50 bg-card/30 backdrop-blur-md sticky top-0 z-40">
        <Link to="/" className="flex items-center gap-2">
          <Brain className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold gradient-text">StudyFlow</span>
        </Link>
        <Button variant="ghost" size="icon" onClick={() => setIsSidebarOpen(true)}>
          <Menu className="h-6 w-6" />
        </Button>
      </header>

      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 md:hidden" 
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 z-50 w-64 border-r border-border/50 bg-card/80 backdrop-blur-xl flex flex-col transition-transform duration-300 ease-in-out
        ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"}
        md:translate-x-0 md:static md:h-screen
      `}>
        <div className="p-4 border-b border-border/50 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" onClick={() => setIsSidebarOpen(false)}>
            <Brain className="h-6 w-6 text-primary" />
            <span className="text-lg font-bold gradient-text">StudyFlow AI</span>
          </Link>
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setIsSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </Button>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => handleTabChange(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === item.id
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
              {item.id === "focus" && focusState.isTracking && (
                <span className="ml-auto h-2 w-2 rounded-full bg-primary animate-pulse" />
              )}
            </button>
          ))}
          {isAdmin && (
            <button
              onClick={() => navigate("/admin")}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-accent hover:bg-accent/10 transition-colors"
            >
              <Shield className="h-4 w-4" /> Admin Panel
            </button>
          )}
        </nav>
        <div className="p-3 border-t border-border/50 space-y-2">
          {/* ── Credit Badge ── */}
          <div
            className="mx-1 rounded-xl border border-border/40 bg-secondary/50 p-3 cursor-pointer hover:border-primary/30 transition-colors"
            onClick={() => handleTabChange("billing")}
            title="Click to manage billing"
          >
            {isPremium ? (
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4 text-amber-400 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-amber-400">Premium</p>
                  <p className="text-[10px] text-muted-foreground">Unlimited credits</p>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-primary" />
                    <span className="text-xs font-medium">{credits} credits left</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground">Free</span>
                </div>
                {/* Progress bar */}
                <div className="h-1.5 rounded-full bg-border overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      credits <= 5 ? "bg-destructive" : credits <= 10 ? "bg-amber-400" : "bg-primary"
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, (credits / 20) * 100))}%` }}
                  />
                </div>
                {credits <= 5 && (
                  <p className="text-[10px] text-destructive mt-1">⚠ Almost out! Upgrade for more.</p>
                )}
              </div>
            )}
          </div>

          {/* ── User info ── */}
          <div className="flex items-center gap-3 px-3 py-2">
            <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center text-primary text-sm font-bold">
              {user?.user_metadata?.full_name?.[0] || user?.email?.[0]?.toUpperCase() || "U"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user?.user_metadata?.full_name || "Student"}</p>
              <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={handleLogout}>
            <LogOut className="h-4 w-4 mr-2" /> Sign Out
          </Button>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto p-4 md:p-8">{renderContent()}</main>
    </div>
  );
};

export default Dashboard;
