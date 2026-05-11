import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json();
    const { type, content, difficulty, subject, history } = body;

    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!GROQ_API_KEY) throw new Error("GROQ_API_KEY not configured");

    let systemPrompt = "";
    let messages: any[] = [];

    const diffLabel = difficulty ? `Difficulty level: ${difficulty?.toUpperCase()}. ` : "";
    const diffInstructions: Record<string, string> = {
      easy:     "Keep questions simple, testing basic recall and definitions. Avoid tricky wording.",
      medium:   "Test understanding and application. Include some scenario-based questions.",
      hard:     "Focus on analysis, edge cases, and multi-step reasoning. Questions should require deeper thinking.",
      advanced: "Expert-level synthesis. Questions should combine multiple concepts, involve nuance, and challenge even strong students.",
    };
    const diffHint = difficulty ? (diffInstructions[difficulty] || "") : "";

    if (type === "summarize") {
      systemPrompt = `You are a study assistant. Summarize the given notes into a clear, structured format with:
- Key Concepts (bullet points)
- Important Details
- Summary (2-3 sentences)
Keep it concise and student-friendly. Do NOT use chatbot language. Output the summary directly.`;
      messages = [{ role: "user", content }];

    } else if (type === "quiz") {
      systemPrompt = `Generate exactly 5 multiple-choice questions about the given topic. ${diffLabel}${diffHint}
Each question must have exactly 4 options.
You MUST respond with ONLY a valid JSON object in this exact format, no other text:
{
  "questions": [
    {
      "question": "Question text here",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct": 0
    }
  ]
}`;
      messages = [{ role: "user", content }];

    } else if (type === "flashcards") {
      systemPrompt = `Generate exactly 8 flashcards about the given topic. ${diffLabel}${diffHint}
You MUST respond with ONLY a valid JSON object in this exact format, no other text:
{
  "cards": [
    {
      "front": "Question or term here",
      "back": "Answer or definition here"
    }
  ]
}`;
      messages = [{ role: "user", content }];

    } else if (type === "study_plan") {
      systemPrompt = `You are an expert academic planner. Create a structured, realistic day-by-day study plan.
Be specific with tasks and times. Each day should have 2-4 concrete study tasks.
You MUST respond with ONLY a valid JSON object in this exact format, no other text:
{
  "plan": [
    {
      "day": "Day 1 - Monday",
      "date": "Jan 15",
      "tasks": [
        {
          "subject": "Mathematics",
          "topic": "Algebra basics",
          "duration": "1h 30min",
          "type": "Read"
        }
      ]
    }
  ]
}`;
      messages = [{ role: "user", content }];

    } else if (type === "doubt_solver") {
      systemPrompt = `You are an expert student tutor specializing in ${subject || "all subjects"}.
Your job is to explain concepts clearly, solve problems step-by-step, and help students understand deeply.
- Use simple language first, then add technical detail
- Break down complex ideas into smaller parts
- Use examples, analogies, and mnemonics where helpful
- If solving a problem, show every step clearly
- Keep responses focused and structured
- Encourage the student at the end`;

      const historyMessages = (history || []).map((m: any) => ({ role: m.role, content: m.content }));
      messages = [
        ...historyMessages,
        { role: "user", content },
      ];

    } else {
      throw new Error("Invalid type.");
    }

    const requestBody = {
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
      temperature: 0.7,
      max_tokens: 2048,
    };

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      if (response.status === 429) return new Response(JSON.stringify({ error: "Rate limited. Please try again shortly." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const t = await response.text();
      console.error("Groq API error:", response.status, t);
      throw new Error("Groq API error: " + t);
    }

    const data = await response.json();
    const rawText = data.choices?.[0]?.message?.content || "";

    let result;

    if (type === "summarize" || type === "doubt_solver") {
      result = rawText || "No response generated.";
    } else {
      try {
        const cleaned = rawText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
        const parsed = JSON.parse(cleaned);

        if (type === "quiz") result = parsed.questions || [];
        else if (type === "flashcards") result = parsed.cards || [];
        else if (type === "study_plan") result = parsed.plan || [];
      } catch (e) {
        console.error("JSON parse error:", e, "Raw:", rawText);
        throw new Error("Failed to parse AI response as JSON");
      }
    }

    return new Response(JSON.stringify({ result }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("Error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});