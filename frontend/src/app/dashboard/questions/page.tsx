"use client";
import { useEffect, useState } from "react";
import { HelpCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Question, Answer, User } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";

export default function QuestionsPage() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [selected, setSelected] = useState<Question | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("General Discussion");
  const [answerBody, setAnswerBody] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const userById = (id: string) => users.find(u => u.id === id);

  const load = () => apiFetch<Question[]>("/community/questions").then(setQuestions).catch(() => {});
  useEffect(() => { load(); apiFetch<User[]>("/users").then(setUsers).catch(() => {}); }, []);

  const openQuestion = async (q: Question) => {
    setSelected(q);
    const a = await apiFetch<Answer[]>(`/community/questions/${q.id}/answers`);
    setAnswers(a);
  };

  const createQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch("/community/questions", { method: "POST", body: JSON.stringify({ title, body, category, tags: "" }) });
      setTitle(""); setBody("");
      setMsg({ type: "ok", text: "Question posted." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const postAnswer = async () => {
    if (!selected || !answerBody.trim()) return;
    try {
      await apiFetch(`/community/questions/${selected.id}/answers`, { method: "POST", body: JSON.stringify({ body: answerBody }) });
      setAnswerBody("");
      openQuestion(selected);
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const accept = async (answerId: string) => {
    if (!selected) return;
    try {
      await apiFetch(`/community/questions/${selected.id}/accept/${answerId}`, { method: "POST" });
      openQuestion(selected);
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  return (
    <DashboardShell title="Community Questions">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}
        <form onSubmit={createQuestion} className="card-pad space-y-4">
          <h2 className="font-semibold text-ink">Ask a question</h2>
          <div><label className="label">Title</label><input className="input" value={title} onChange={e => setTitle(e.target.value)} required placeholder="What's your question?" /></div>
          <div><label className="label">Category</label>
            <select className="input" value={category} onChange={e => setCategory(e.target.value)}>
              {["General Discussion","Programming","Backend Development","Frontend Development","Artificial Intelligence","Machine Learning","Data Science","Cybersecurity","Entrepreneurship","Innovation"].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div><label className="label">Details</label><textarea className="input min-h-[100px]" value={body} onChange={e => setBody(e.target.value)} required placeholder="Describe the problem, what you tried, and what you need help with." /></div>
          <button className="btn-primary" type="submit">Post question</button>
        </form>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="card">
            <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Questions</h2></div>
            <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
              {questions.map(q => (
                <button key={q.id} onClick={() => openQuestion(q)} className="w-full text-left p-4 hover:bg-black/5 dark:hover:bg-surface/10">
                  <p className="font-medium text-ink">{q.title}</p>
                  <p className="text-xs text-muted mt-1">{q.category} · {q.views_count} views · {new Date(q.created_at).toLocaleDateString()}</p>
                </button>
              ))}
              {questions.length === 0 && <EmptyState icon={HelpCircle} title="No questions yet" description="Be the first to ask the community something." />}
            </div>
          </div>

          <div className="card">
            <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Question & Answers</h2></div>
            <div className="p-5">
              {!selected ? <p className="text-sm text-muted">Select a question to view answers.</p> : (
                <div className="space-y-4">
                  <div>
                    <p className="font-semibold text-ink">{selected.title}</p>
                    <p className="text-xs text-muted mt-1">{selected.category}</p>
                    <div className="flex items-center gap-2 mt-3">
                      <Avatar name={userById(selected.author_id)?.full_name} src={userById(selected.author_id)?.avatar_url} size={24} />
                      <span className="text-xs text-muted">{userById(selected.author_id)?.full_name || "Member"}</span>
                    </div>
                    <p className="text-sm text-muted mt-3 whitespace-pre-wrap">{selected.body}</p>
                  </div>
                  <hr className="border-border" />
                  <div className="space-y-3">
                    {answers.map(a => {
                      const author = userById(a.author_id);
                      return (
                      <div key={a.id} className={`p-3 rounded-lg border ${a.is_accepted ? "border-green-200 bg-green-50/50" : "border-border"}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Avatar name={author?.full_name} src={author?.avatar_url} size={22} />
                            <p className="text-xs text-muted">{author?.full_name || "Member"} {a.is_accepted ? "· Accepted answer" : ""}</p>
                          </div>
                          {!a.is_accepted && <button className="text-xs text-primary hover:underline" onClick={() => accept(a.id)}>Accept</button>}
                        </div>
                        <p className="text-sm text-ink mt-2 whitespace-pre-wrap">{a.body}</p>
                      </div>
                    );})}
                    {answers.length === 0 && <p className="text-sm text-muted">No answers yet.</p>}
                  </div>
                  <div>
                    <label className="label">Your answer</label>
                    <textarea className="input min-h-[100px]" value={answerBody} onChange={e => setAnswerBody(e.target.value)} placeholder="Write a helpful answer..." />
                    <button className="btn-primary mt-2" onClick={postAnswer}>Post answer</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
