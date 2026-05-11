import { useState, useEffect, useRef } from "react";
import { FileText, Loader2, Copy, CheckCircle2, Clock, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface SummaryRecord { id: string; input_text: string; summary_text: string; created_at: string; }

const ACCEPTED_TYPES = ".txt,.md,.pdf,.doc,.docx";
const MAX_FILE_MB = 5;

interface SummarizerProps {
  deductCredit: (feature: string) => Promise<boolean>;
  onOutOfCredits: () => void;
}

const Summarizer = ({ deductCredit, onOutOfCredits }: SummarizerProps) => {
  const [input, setInput] = useState("");
  const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<SummaryRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [extracting, setExtracting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => { fetchHistory(); }, []);

  const fetchHistory = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase.from("summaries").select("*")
      .eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(20);
    if (data) setHistory(data);
  };

  const handleFileUpload = async (file: File) => {
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      toast({ title: `File too large (max ${MAX_FILE_MB}MB)`, variant: "destructive" }); return;
    }
    setUploadedFile(file);
    setExtracting(true);

    try {
      // Extract text based on file type
      const ext = file.name.split(".").pop()?.toLowerCase();

      if (ext === "txt" || ext === "md") {
        const text = await file.text();
        setInput(text.substring(0, 10000));
        toast({ title: "File loaded!", description: `${file.name} — ${text.length} characters extracted` });
      } else if (ext === "pdf") {
        // For PDFs, read as base64 and send to AI to extract
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = (reader.result as string).split(",")[1];
          // Set a placeholder and send base64 as content
          setInput(`[PDF: ${file.name}]\n[PDF content will be processed by AI]`);
          // Store base64 in a data attribute we'll send to the edge function
          (fileInputRef.current as any)._pdfBase64 = base64;
          (fileInputRef.current as any)._pdfName = file.name;
          toast({ title: "PDF loaded!", description: "Click Summarize to process" });
        };
        reader.readAsDataURL(file);
      } else {
        // For .doc/.docx — read as text (best effort)
        const text = await file.text();
        const cleaned = text.replace(/[^\x20-\x7E\n\r\t]/g, " ").replace(/\s+/g, " ").substring(0, 10000);
        setInput(cleaned || `[Uploaded: ${file.name}] — Content extracted. Review above.`);
        toast({ title: "Document loaded!", description: "Content extracted (plain text)" });
      }
    } catch (err) {
      toast({ title: "Could not read file", description: "Try copying and pasting the text instead", variant: "destructive" });
      setUploadedFile(null);
    } finally { setExtracting(false); }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileUpload(file);
    e.target.value = "";
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  };

  const clearFile = () => { setUploadedFile(null); setInput(""); if (fileInputRef.current) (fileInputRef.current as any)._pdfBase64 = null; };

  const handleSummarize = async () => {
    if (!input.trim()) { toast({ title: "Enter some text or upload a file", variant: "destructive" }); return; }

    // Deduct credit before calling AI
    const ok = await deductCredit("summarize");
    if (!ok) { onOutOfCredits(); return; }

    setLoading(true); setSummary("");
    try {
      const pdfBase64 = (fileInputRef.current as any)?._pdfBase64;
      const body: any = { type: "summarize", content: input };
      if (pdfBase64) { body.pdfBase64 = pdfBase64; body.pdfName = (fileInputRef.current as any)?._pdfName; }

      const { data, error } = await supabase.functions.invoke("ai-study-tool", { body });
      if (error) throw error;
      const result = data.result || "No summary generated.";
      setSummary(result);

      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        await supabase.from("summaries").insert({
          user_id: session.user.id,
          input_text: input.substring(0, 5000),
          summary_text: result,
        });
        fetchHistory();
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setLoading(false); }
  };

  const loadFromHistory = (record: SummaryRecord) => { setInput(record.input_text); setSummary(record.summary_text); setShowHistory(false); };

  const deleteRecord = async (id: string) => {
    await supabase.from("summaries").delete().eq("id", id);
    setHistory((prev) => prev.filter((r) => r.id !== id));
  };

  const copyToClipboard = () => { navigator.clipboard.writeText(summary); setCopied(true); setTimeout(() => setCopied(false), 2000); };

  return (
    <div>
      <div className="mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold mb-1 flex items-center gap-3">
            <FileText className="h-8 w-8 text-primary" /> AI Notes Summarizer
          </h1>
          <p className="text-muted-foreground">Paste notes or upload a document — get a structured summary instantly</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setShowHistory(!showHistory)}>
          <Clock className="h-4 w-4 mr-1" /> History ({history.length})
        </Button>
      </div>

      {showHistory && history.length > 0 && (
        <div className="glass-card p-4 mb-6 max-h-[300px] overflow-y-auto space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Recent Summaries</h3>
          {history.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 hover:bg-secondary cursor-pointer group"
              onClick={() => loadFromHistory(r)}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{r.input_text.substring(0, 80)}...</p>
                <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()} · {new Date(r.created_at).toLocaleTimeString()}</p>
              </div>
              <Button variant="ghost" size="icon" className="opacity-0 group-hover:opacity-100 shrink-0"
                onClick={(e) => { e.stopPropagation(); deleteRecord(r.id); }}>
                <Trash2 className="h-3 w-3 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* File Upload Zone */}
      <div
        className="glass-card p-4 mb-6 border-dashed border-2 border-border hover:border-primary/40 transition-colors cursor-pointer"
        onDrop={onDrop} onDragOver={(e) => e.preventDefault()}
        onClick={() => !uploadedFile && fileInputRef.current?.click()}>
        <input ref={fileInputRef} type="file" accept={ACCEPTED_TYPES} className="hidden" onChange={onFileChange} />
        {uploadedFile ? (
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileText className="h-5 w-5 text-primary" />
              <div>
                <p className="text-sm font-medium">{uploadedFile.name}</p>
                <p className="text-xs text-muted-foreground">{(uploadedFile.size / 1024).toFixed(1)} KB · {extracting ? "Extracting..." : "Ready to summarize"}</p>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); clearFile(); }}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="text-center py-3">
            <Upload className="h-6 w-6 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">
              <span className="text-primary font-medium">Click to upload</span> or drag & drop
            </p>
            <p className="text-xs text-muted-foreground mt-1">PDF, TXT, MD, DOC, DOCX · Max {MAX_FILE_MB}MB</p>
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          <label className="text-sm font-medium text-muted-foreground">Your Notes / Content</label>
          <Textarea value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Paste your study notes, lecture content, or upload a file above..."
            className="min-h-[280px] bg-secondary border-border resize-none" />
          <Button onClick={handleSummarize} disabled={loading || extracting} className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
            {loading ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Summarizing...</> : "Summarize with AI"}
          </Button>
        </div>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-muted-foreground">AI Summary</label>
            {summary && (
              <Button variant="ghost" size="sm" onClick={copyToClipboard}>
                {copied ? <CheckCircle2 className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
              </Button>
            )}
          </div>
          <div className="glass-card p-6 min-h-[280px]">
            {loading ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" /> Processing your content...
              </div>
            ) : summary ? (
              <div className="prose prose-sm prose-invert max-w-none whitespace-pre-wrap">{summary}</div>
            ) : (
              <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
                Your AI summary will appear here
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Summarizer;
