import { useState, useRef, useEffect } from "react";
import { MessageCircle, Loader2, Send, RotateCcw, BookOpen, Lightbulb, User, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface Message { role: "user" | "assistant"; content: string; timestamp: string; }

const SUBJECT_PRESETS = [
  "Explain this concept simply",
  "Give me a step-by-step solution",
  "What are real-world examples?",
  "Create a summary of this topic",
  "What are common mistakes to avoid?",
];

interface DoubtSolverProps {
  deductCredit: (feature: string) => Promise<boolean>;
  onOutOfCredits: () => void;
}

const DoubtSolver = ({ deductCredit, onOutOfCredits }: DoubtSolverProps) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [subject, setSubject] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const sendMessage = async (messageText?: string) => {
    const text = (messageText || input).trim();
    if (!text || loading) return;

    // Deduct credit before calling AI
    const ok = await deductCredit("doubt_solver");
    if (!ok) { onOutOfCredits(); return; }

    const userMsg: Message = { role: "user", content: text, timestamp: new Date().toLocaleTimeString() };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const history = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const { data, error } = await supabase.functions.invoke("ai-study-tool", {
        body: {
          type: "doubt_solver",
          content: text,
          subject: subject || "General",
          history,
        },
      });
      if (error) throw error;

      const assistantMsg: Message = {
        role: "assistant",
        content: data.result || "I could not generate a response. Please try again.",
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
      setMessages((prev) => prev.slice(0, -1)); // remove user msg on error
    } finally { setLoading(false); }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const clearChat = () => setMessages([]);

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      <div className="mb-6 flex items-start justify-between shrink-0">
        <div>
          <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
            <MessageCircle className="h-8 w-8 text-blue-400" /> Doubt Solver
          </h1>
          <p className="text-muted-foreground">Ask any study question and get instant AI explanations</p>
        </div>
        <Button variant="outline" size="sm" onClick={clearChat} disabled={messages.length === 0}>
          <RotateCcw className="h-4 w-4 mr-1" /> Clear Chat
        </Button>
      </div>

      {/* Subject input */}
      <div className="glass-card p-3 mb-4 shrink-0 flex items-center gap-3">
        <BookOpen className="h-4 w-4 text-muted-foreground shrink-0" />
        <input value={subject} onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (optional) — e.g., Physics, History, Maths..."
          className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-muted-foreground" />
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto glass-card p-4 mb-4 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
            <div className="h-14 w-14 rounded-full bg-blue-400/10 flex items-center justify-center">
              <Lightbulb className="h-7 w-7 text-blue-400" />
            </div>
            <div>
              <p className="font-medium mb-1">Ask me anything!</p>
              <p className="text-sm text-muted-foreground">Stuck on a concept? Need a formula explained? I'm here to help.</p>
            </div>
            <div className="flex flex-wrap gap-2 justify-center max-w-md">
              {SUBJECT_PRESETS.map((preset) => (
                <button key={preset} onClick={() => { setInput(preset); textareaRef.current?.focus(); }}
                  className="text-xs px-3 py-1.5 rounded-full border border-border hover:border-blue-400/40 hover:bg-blue-400/10 hover:text-blue-400 transition-all">
                  {preset}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                {msg.role === "assistant" && (
                  <div className="h-8 w-8 rounded-full bg-blue-400/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="h-4 w-4 text-blue-400" />
                  </div>
                )}
                <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                  msg.role === "user"
                    ? "bg-primary/20 border border-primary/30 text-foreground rounded-tr-sm"
                    : "bg-secondary border border-border rounded-tl-sm"
                }`}>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  <p className="text-xs text-muted-foreground mt-1.5">{msg.timestamp}</p>
                </div>
                {msg.role === "user" && (
                  <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="h-4 w-4 text-primary" />
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex gap-3 justify-start">
                <div className="h-8 w-8 rounded-full bg-blue-400/10 flex items-center justify-center shrink-0">
                  <Bot className="h-4 w-4 text-blue-400" />
                </div>
                <div className="bg-secondary border border-border rounded-2xl rounded-tl-sm px-4 py-3">
                  <div className="flex gap-1 items-center">
                    <span className="h-2 w-2 rounded-full bg-blue-400 animate-bounce" style={{ animationDelay: "0ms" }} />
                    <span className="h-2 w-2 rounded-full bg-blue-400 animate-bounce" style={{ animationDelay: "150ms" }} />
                    <span className="h-2 w-2 rounded-full bg-blue-400 animate-bounce" style={{ animationDelay: "300ms" }} />
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input */}
      <div className="glass-card p-3 shrink-0">
        <div className="flex gap-3 items-end">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type your doubt here... (Enter to send, Shift+Enter for new line)"
            className="min-h-[60px] max-h-[150px] bg-secondary border-border resize-none flex-1"
          />
          <Button onClick={() => sendMessage()} disabled={loading || !input.trim()}
            className="bg-blue-500 hover:bg-blue-600 text-white shrink-0 h-10 w-10 p-0">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-2">Press Enter to send · Shift+Enter for new line</p>
      </div>
    </div>
  );
};

export default DoubtSolver;
