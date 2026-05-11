import { useState, useEffect } from "react";
import { Zap, Loader2, CheckCircle2, XCircle, RotateCcw, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

type Difficulty = "easy" | "medium" | "hard" | "advanced";

interface Question { question: string; options: string[]; correct: number; }
interface QuizRecord { id: string; topic: string; score: number; total_questions: number; created_at: string; difficulty?: Difficulty; }

const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; color: string; bg: string; border: string; description: string }> = {
  easy:     { label: "Easy",     color: "text-green-400",  bg: "bg-green-400/10",  border: "border-green-400/40",  description: "Basic recall & definitions" },
  medium:   { label: "Medium",   color: "text-yellow-400", bg: "bg-yellow-400/10", border: "border-yellow-400/40", description: "Understanding & application" },
  hard:     { label: "Hard",     color: "text-orange-400", bg: "bg-orange-400/10", border: "border-orange-400/40", description: "Analysis & problem-solving" },
  advanced: { label: "Advanced", color: "text-red-400",    bg: "bg-red-400/10",    border: "border-red-400/40",    description: "Expert-level synthesis" },
};

interface QuizGeneratorProps {
  deductCredit: (feature: string) => Promise<boolean>;
  onOutOfCredits: () => void;
}

const QuizGenerator = ({ deductCredit, onOutOfCredits }: QuizGeneratorProps) => {
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [history, setHistory] = useState<QuizRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const { toast } = useToast();

  useEffect(() => { fetchHistory(); }, []);

  const fetchHistory = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase
      .from("quiz_results")
      .select("*")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (data) setHistory(data);
  };

  const generateQuiz = async () => {
    if (!topic.trim()) { toast({ title: "Enter a topic", variant: "destructive" }); return; }

    // Deduct credit before calling AI
    const ok = await deductCredit("quiz");
    if (!ok) { onOutOfCredits(); return; }

    setLoading(true); setQuestions([]); setAnswers({}); setSubmitted(false);
    try {
      const { data, error } = await supabase.functions.invoke("ai-study-tool", {
        body: { type: "quiz", content: topic, difficulty },
      });
      if (error) throw error;
      setQuestions(data.result || []);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setLoading(false); }
  };

  const selectAnswer = (qIndex: number, optIndex: number) => {
    if (submitted) return;
    setAnswers((prev) => ({ ...prev, [qIndex]: optIndex }));
  };

  const submitQuiz = async () => {
    if (Object.keys(answers).length < questions.length) {
      toast({ title: "Answer all questions first", variant: "destructive" }); return;
    }
    setSubmitted(true);
    const score = questions.reduce((acc, q, i) => acc + (answers[i] === q.correct ? 1 : 0), 0);
    toast({ title: `Score: ${score}/${questions.length}`, description: score === questions.length ? "Perfect! 🎉" : "Keep studying!" });
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        await supabase.from("quiz_results").insert({ user_id: session.user.id, topic, score, total_questions: questions.length });
        fetchHistory();
      }
    } catch (err) { console.error("Failed to save quiz result:", err); }
  };

  const score = submitted ? questions.reduce((acc, q, i) => acc + (answers[i] === q.correct ? 1 : 0), 0) : 0;
  const cfg = DIFFICULTY_CONFIG[difficulty];

  return (
    <div>
      <div className="mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
            <Zap className="h-8 w-8 text-chart-3" /> Smart Quiz Generator
          </h1>
          <p className="text-muted-foreground">Choose your difficulty level and generate an AI-powered quiz</p>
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
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Quiz History</h3>
          {history.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-3 rounded-lg bg-secondary/50">
              <div>
                <p className="text-sm font-medium">{r.topic}</p>
                <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</p>
              </div>
              <span className={`text-sm font-bold ${(r.score / r.total_questions) >= 0.7 ? "text-primary" : "text-destructive"}`}>
                {r.score}/{r.total_questions}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-3 mb-8">
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g., Photosynthesis, World War II, React Hooks..."
          className="bg-secondary border-border" onKeyDown={(e) => e.key === "Enter" && generateQuiz()} />
        <Button onClick={generateQuiz} disabled={loading}
          className={`shrink-0 border ${cfg.bg} ${cfg.color} ${cfg.border} hover:opacity-90`}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : `Generate ${cfg.label} Quiz`}
        </Button>
      </div>

      {questions.length > 0 && (
        <div className="space-y-6">
          {submitted && (
            <div className="glass-card p-4 text-center">
              <p className="text-2xl font-bold">Score: <span className="gradient-text">{score}/{questions.length}</span></p>
              <p className={`text-sm mt-1 capitalize ${cfg.color}`}>{cfg.label} difficulty</p>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setSubmitted(false); setAnswers({}); }}>
                <RotateCcw className="h-4 w-4 mr-1" /> Retry
              </Button>
            </div>
          )}
          {questions.map((q, qi) => (
            <div key={qi} className="glass-card p-6">
              <p className="font-medium mb-4"><span className="text-primary mr-2">Q{qi + 1}.</span>{q.question}</p>
              <div className="grid gap-2">
                {q.options.map((opt, oi) => {
                  const isSelected = answers[qi] === oi;
                  const isCorrect = submitted && oi === q.correct;
                  const isWrong = submitted && isSelected && oi !== q.correct;
                  return (
                    <button key={oi} onClick={() => selectAnswer(qi, oi)}
                      className={`text-left px-4 py-3 rounded-lg border transition-all text-sm ${
                        isCorrect ? "border-primary bg-primary/10 text-primary" :
                        isWrong ? "border-destructive bg-destructive/10 text-destructive" :
                        isSelected ? "border-primary/50 bg-primary/5" :
                        "border-border hover:border-muted-foreground/30 hover:bg-secondary"
                      }`}>
                      <span className="flex items-center gap-2">
                        {isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                        {isWrong && <XCircle className="h-4 w-4 shrink-0" />}
                        {opt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {!submitted && (
            <Button onClick={submitQuiz} className="w-full bg-primary text-primary-foreground hover:bg-primary/90">Submit Answers</Button>
          )}
        </div>
      )}

      {!loading && questions.length === 0 && (
        <div className="glass-card p-12 text-center text-muted-foreground">
          Select a difficulty level and enter a topic to generate your quiz
        </div>
      )}
    </div>
  );
};

export default QuizGenerator;
