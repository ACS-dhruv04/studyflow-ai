import { useState } from "react";
import { CalendarDays, Loader2, Plus, Trash2, BookOpen, Clock, Target, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface Subject { name: string; priority: "high" | "medium" | "low"; hoursPerDay: number; }
interface DayPlan { day: string; date: string; tasks: { subject: string; topic: string; duration: string; type: string }[]; }

const PRIORITY_COLORS = {
  high: "text-red-400 bg-red-400/10 border-red-400/30",
  medium: "text-yellow-400 bg-yellow-400/10 border-yellow-400/30",
  low: "text-green-400 bg-green-400/10 border-green-400/30",
};

interface StudyPlannerProps {
  deductCredit: (feature: string) => Promise<boolean>;
  onOutOfCredits: () => void;
}

const StudyPlanner = ({ deductCredit, onOutOfCredits }: StudyPlannerProps) => {
  const [examDate, setExamDate] = useState("");
  const [syllabus, setSyllabus] = useState("");
  const [dailyHours, setDailyHours] = useState(3);
  const [subjects, setSubjects] = useState<Subject[]>([{ name: "", priority: "medium", hoursPerDay: 1 }]);
  const [plan, setPlan] = useState<DayPlan[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedDay, setExpandedDay] = useState<number | null>(0);
  const { toast } = useToast();

  const addSubject = () => setSubjects((prev) => [...prev, { name: "", priority: "medium", hoursPerDay: 1 }]);
  const removeSubject = (i: number) => setSubjects((prev) => prev.filter((_, idx) => idx !== i));
  const updateSubject = (i: number, field: keyof Subject, value: any) =>
    setSubjects((prev) => prev.map((s, idx) => idx === i ? { ...s, [field]: value } : s));

  const daysUntilExam = examDate ? Math.max(0, Math.ceil((new Date(examDate).getTime() - Date.now()) / 86400000)) : 0;

  const generatePlan = async () => {
    const validSubjects = subjects.filter((s) => s.name.trim());
    if (!examDate) { toast({ title: "Set your exam date", variant: "destructive" }); return; }
    if (validSubjects.length === 0) { toast({ title: "Add at least one subject", variant: "destructive" }); return; }
    if (daysUntilExam === 0) { toast({ title: "Exam date must be in the future", variant: "destructive" }); return; }

    // Deduct credit before calling AI
    const ok = await deductCredit("study_plan");
    if (!ok) { onOutOfCredits(); return; }

    setLoading(true); setPlan([]);
    try {
      const prompt = `Create a detailed ${daysUntilExam}-day study plan for a student with:
Exam Date: ${examDate}
Daily study hours available: ${dailyHours} hours
Subjects: ${validSubjects.map((s) => `${s.name} (priority: ${s.priority})`).join(", ")}
Syllabus/Topics: ${syllabus || "General study topics"}

Generate a day-by-day plan starting from today. For each day provide 2-4 specific study tasks.`;

      const { data, error } = await supabase.functions.invoke("ai-study-tool", {
        body: { type: "study_plan", content: prompt, examDate, dailyHours, subjects: validSubjects, daysUntilExam },
      });
      if (error) throw error;
      setPlan(data.result || []);
      setExpandedDay(0);
    } catch (err: any) {
      toast({ title: "Error generating plan", description: err.message, variant: "destructive" });
    } finally { setLoading(false); }
  };

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
          <CalendarDays className="h-8 w-8 text-purple-400" /> Smart Study Planner
        </h1>
        <p className="text-muted-foreground">Enter your exam details and get a personalized AI study schedule</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        {/* Left: Inputs */}
        <div className="space-y-4">
          <div className="glass-card p-5 space-y-4">
            <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">Exam Details</h3>
            <div>
              <label className="text-sm font-medium mb-1.5 block">Exam Date</label>
              <Input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)}
                min={new Date().toISOString().split("T")[0]} className="bg-secondary border-border" />
              {daysUntilExam > 0 && <p className="text-xs text-purple-400 mt-1">{daysUntilExam} days until exam</p>}
            </div>
            <div>
              <label className="text-sm font-medium mb-1.5 block">Daily Study Hours: {dailyHours}h</label>
              <input type="range" min={1} max={12} value={dailyHours} onChange={(e) => setDailyHours(Number(e.target.value))}
                className="w-full accent-purple-400" />
              <div className="flex justify-between text-xs text-muted-foreground mt-1"><span>1h</span><span>12h</span></div>
            </div>
            <div>
              <label className="text-sm font-medium mb-1.5 block">Syllabus / Key Topics</label>
              <textarea value={syllabus} onChange={(e) => setSyllabus(e.target.value)}
                placeholder="e.g., Chapters 1-5, Thermodynamics, Organic Chemistry reactions..."
                className="w-full min-h-[80px] px-3 py-2 rounded-lg bg-secondary border border-border text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>

          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">Subjects</h3>
              <Button variant="ghost" size="sm" onClick={addSubject}><Plus className="h-4 w-4 mr-1" /> Add</Button>
            </div>
            {subjects.map((s, i) => (
              <div key={i} className="flex gap-2 items-center">
                <Input value={s.name} onChange={(e) => updateSubject(i, "name", e.target.value)}
                  placeholder="Subject name" className="bg-secondary border-border flex-1" />
                <select value={s.priority} onChange={(e) => updateSubject(i, "priority", e.target.value)}
                  className="px-2 py-2 rounded-lg bg-secondary border border-border text-sm focus:outline-none">
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                {subjects.length > 1 && (
                  <Button variant="ghost" size="icon" onClick={() => removeSubject(i)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <Button onClick={generatePlan} disabled={loading} className="w-full bg-purple-500 hover:bg-purple-600 text-white">
            {loading ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Generating Plan...</> : "Generate My Study Plan"}
          </Button>
        </div>

        {/* Right: Plan */}
        <div>
          {plan.length > 0 ? (
            <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
              <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider mb-3">
                Your {plan.length}-Day Plan
              </h3>
              {plan.map((day, i) => (
                <div key={i} className="glass-card overflow-hidden">
                  <button className="w-full flex items-center justify-between p-4 hover:bg-secondary/50 transition-colors"
                    onClick={() => setExpandedDay(expandedDay === i ? null : i)}>
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-purple-400/20 flex items-center justify-center text-purple-400 text-sm font-bold">
                        {i + 1}
                      </div>
                      <div className="text-left">
                        <p className="font-medium text-sm">{day.day}</p>
                        <p className="text-xs text-muted-foreground">{day.date} · {day.tasks?.length || 0} tasks</p>
                      </div>
                    </div>
                    {expandedDay === i ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                  </button>
                  {expandedDay === i && day.tasks && (
                    <div className="px-4 pb-4 space-y-2">
                      {day.tasks.map((task, j) => (
                        <div key={j} className="flex items-start gap-3 p-3 rounded-lg bg-secondary/50">
                          <BookOpen className="h-4 w-4 text-purple-400 mt-0.5 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium">{task.subject}</p>
                            <p className="text-xs text-muted-foreground">{task.topic}</p>
                          </div>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                            <Clock className="h-3 w-3" />{task.duration}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="glass-card p-12 text-center text-muted-foreground h-full flex flex-col items-center justify-center gap-3">
              <Target className="h-10 w-10 opacity-30" />
              <p>Fill in your exam details and generate your personalized study plan</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudyPlanner;
