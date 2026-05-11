import { useState, useEffect } from "react";
import { BookOpen, Loader2, ChevronLeft, ChevronRight, RotateCcw, Clock, Trash2, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";

type Difficulty = "easy" | "medium" | "hard" | "advanced";

interface Flashcard { front: string; back: string; }
interface FlashcardSet { id: string; topic: string; cards: Flashcard[]; card_count: number; created_at: string; }

const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; color: string; bg: string; border: string; description: string }> = {
  easy:     { label: "Easy",     color: "text-green-400",  bg: "bg-green-400/10",  border: "border-green-400/40",  description: "Key terms & basic facts" },
  medium:   { label: "Medium",   color: "text-yellow-400", bg: "bg-yellow-400/10", border: "border-yellow-400/40", description: "Concepts & relationships" },
  hard:     { label: "Hard",     color: "text-orange-400", bg: "bg-orange-400/10", border: "border-orange-400/40", description: "Complex reasoning" },
  advanced: { label: "Advanced", color: "text-red-400",    bg: "bg-red-400/10",    border: "border-red-400/40",    description: "Deep mastery & edge cases" },
};

interface FlashcardsProps {
  deductCredit: (feature: string) => Promise<boolean>;
  onOutOfCredits: () => void;
}

const Flashcards = ({ deductCredit, onOutOfCredits }: FlashcardsProps) => {
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [history, setHistory] = useState<FlashcardSet[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [known, setKnown] = useState<Set<number>>(new Set());
  const { toast } = useToast();

  useEffect(() => { fetchHistory(); }, []);

  const fetchHistory = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase
      .from("flashcard_sets")
      .select("*")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (data) setHistory(data.map((d: any) => ({ ...d, cards: d.cards as Flashcard[] })));
  };

  const generateCards = async () => {
    if (!topic.trim()) { toast({ title: "Enter a topic", variant: "destructive" }); return; }

    // Deduct credit before calling AI
    const ok = await deductCredit("flashcards");
    if (!ok) { onOutOfCredits(); return; }

    setLoading(true); setCards([]); setCurrentIndex(0); setFlipped(false); setKnown(new Set());
    try {
      const { data, error } = await supabase.functions.invoke("ai-study-tool", {
        body: { type: "flashcards", content: topic, difficulty },
      });
      if (error) throw error;
      const result = data.result || [];
      setCards(result);
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        await supabase.from("flashcard_sets").insert({
          user_id: session.user.id, topic, cards: result as any, card_count: result.length,
        });
        fetchHistory();
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setLoading(false); }
  };

  const loadFromHistory = (set: FlashcardSet) => {
    setCards(set.cards); setTopic(set.topic); setCurrentIndex(0); setFlipped(false);
    setKnown(new Set()); setShowHistory(false);
  };

  const deleteRecord = async (id: string) => {
    await supabase.from("flashcard_sets").delete().eq("id", id);
    setHistory((prev) => prev.filter((r) => r.id !== id));
  };

  const shuffle = () => {
    const shuffled = [...cards].sort(() => Math.random() - 0.5);
    setCards(shuffled); setCurrentIndex(0); setFlipped(false); setKnown(new Set());
    toast({ title: "Cards shuffled!" });
  };

  const next = () => { setFlipped(false); setCurrentIndex((i) => Math.min(i + 1, cards.length - 1)); };
  const prev = () => { setFlipped(false); setCurrentIndex((i) => Math.max(i - 1, 0)); };

  const markKnown = () => {
    setKnown((prev) => { const n = new Set(prev); n.add(currentIndex); return n; });
    if (currentIndex < cards.length - 1) next();
  };

  const cfg = DIFFICULTY_CONFIG[difficulty];

  return (
    <div>
      <div className="mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
            <BookOpen className="h-8 w-8 text-chart-2" /> AI Flashcards
          </h1>
          <p className="text-muted-foreground">Generate levelled flashcards for effective revision</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setShowHistory(!showHistory)}>
          <Clock className="h-4 w-4 mr-1" /> History ({history.length})
        </Button>
      </div>

      {/* Difficulty Selector */}
      <div className="glass-card p-4 mb-6">
        <p className="text-sm font-medium text-muted-foreground mb-3">Select Difficulty</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => {
            const c = DIFFICULTY_CONFIG[d];
            const isActive = difficulty === d;
            return (
              <button key={d} onClick={() => setDifficulty(d)}
                className={`p-3 rounded-lg border text-left transition-all ${isActive ? `${c.bg} ${c.border} ${c.color}` : "border-border hover:border-muted-foreground/30 hover:bg-secondary"}`}>
                <p className={`text-sm font-semibold ${isActive ? c.color : ""}`}>{c.label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{c.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {showHistory && history.length > 0 && (
        <div className="glass-card p-4 mb-6 max-h-[300px] overflow-y-auto space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Previous Flashcard Sets</h3>
          {history.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 hover:bg-secondary cursor-pointer group"
              onClick={() => loadFromHistory(r)}>
              <div>
                <p className="text-sm font-medium">{r.topic}</p>
                <p className="text-xs text-muted-foreground">{r.card_count} cards · {new Date(r.created_at).toLocaleDateString()}</p>
              </div>
              <Button variant="ghost" size="icon" className="opacity-0 group-hover:opacity-100 shrink-0"
                onClick={(e) => { e.stopPropagation(); deleteRecord(r.id); }}>
                <Trash2 className="h-3 w-3 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-3 mb-8">
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g., Cell Biology, Calculus, JavaScript..."
          className="bg-secondary border-border" onKeyDown={(e) => e.key === "Enter" && generateCards()} />
        <Button onClick={generateCards} disabled={loading}
          className={`shrink-0 border ${cfg.bg} ${cfg.color} ${cfg.border} hover:opacity-90`}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : `Generate ${cfg.label} Cards`}
        </Button>
      </div>

      {cards.length > 0 && (
        <div className="max-w-xl mx-auto">
          {/* Progress bar */}
          <div className="flex items-center justify-between text-sm text-muted-foreground mb-3">
            <span>Card {currentIndex + 1} of {cards.length}</span>
            <span className="text-green-400">{known.size} known · {cards.length - known.size} remaining</span>
          </div>
          <div className="w-full bg-secondary rounded-full h-1.5 mb-4">
            <div className="bg-primary h-1.5 rounded-full transition-all" style={{ width: `${((currentIndex + 1) / cards.length) * 100}%` }} />
          </div>

          <div className={`glass-card min-h-[260px] flex items-center justify-center p-8 cursor-pointer transition-all ${known.has(currentIndex) ? "border-green-400/40 bg-green-400/5" : "hover:border-primary/30"}`}
            onClick={() => setFlipped(!flipped)}>
            <AnimatePresence mode="wait">
              <motion.div key={`${currentIndex}-${flipped}`}
                initial={{ opacity: 0, rotateY: 90 }} animate={{ opacity: 1, rotateY: 0 }}
                exit={{ opacity: 0, rotateY: -90 }} transition={{ duration: 0.25 }} className="text-center">
                <span className={`text-xs uppercase tracking-wider mb-3 block ${flipped ? cfg.color : "text-muted-foreground"}`}>
                  {flipped ? "Answer" : "Question"}
                </span>
                <p className={`text-xl font-medium ${flipped ? cfg.color : ""}`}>
                  {flipped ? cards[currentIndex].back : cards[currentIndex].front}
                </p>
                {known.has(currentIndex) && <span className="text-xs text-green-400 mt-3 block">✓ Marked as known</span>}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="flex items-center justify-center gap-3 mt-6 flex-wrap">
            <Button variant="outline" size="sm" onClick={prev} disabled={currentIndex === 0}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="ghost" size="sm" onClick={() => { setCurrentIndex(0); setFlipped(false); }}><RotateCcw className="h-4 w-4 mr-1" /> Reset</Button>
            <Button variant="ghost" size="sm" onClick={shuffle}><Shuffle className="h-4 w-4 mr-1" /> Shuffle</Button>
            <Button variant="ghost" size="sm" onClick={markKnown} className="text-green-400 hover:text-green-300">✓ Got it</Button>
            <Button variant="outline" size="sm" onClick={next} disabled={currentIndex === cards.length - 1}><ChevronRight className="h-4 w-4" /></Button>
          </div>

          {known.size === cards.length && (
            <div className="glass-card p-4 text-center mt-6 border-green-400/30 bg-green-400/5">
              <p className="text-green-400 font-semibold">🎉 You've reviewed all cards!</p>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setCurrentIndex(0); setKnown(new Set()); setFlipped(false); }}>
                <RotateCcw className="h-4 w-4 mr-1" /> Start Over
              </Button>
            </div>
          )}
        </div>
      )}

      {!loading && cards.length === 0 && (
        <div className="glass-card p-12 text-center text-muted-foreground">Select a difficulty and enter a topic to generate flashcards</div>
      )}
    </div>
  );
};

export default Flashcards;
