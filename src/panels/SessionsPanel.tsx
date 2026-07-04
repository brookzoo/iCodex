import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConversationMessage, SessionItem } from "../types";

function fmtSize(bytes: number): string {
    if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + " MB";
    if (bytes >= 1e3) return (bytes / 1e3).toFixed(0) + " KB";
    return bytes + " B";
}

function fmtDate(ms: number): string {
    return new Date(ms).toLocaleString("zh-CN", {
        month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"
    });
}

export default function SessionsPanel() {
    const [sessions, setSessions] = useState<SessionItem[]>([]);
    const [total, setTotal] = useState(0);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState<SessionItem | null>(null);
    const [conversation, setConversation] = useState<ConversationMessage[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        const r = await window.codexMate.sessions.list({ includeArchived: true, limit: 300 });
        if (r.ok && r.data) {
            setSessions(r.data.sessions);
            setTotal(r.data.total);
        }
        setLoading(false);
    }, []);

    useEffect(() => { refresh(); }, [refresh]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return sessions;
        return sessions.filter(
            (s) =>
                s.title.toLowerCase().includes(q) ||
                (s.cwd || "").toLowerCase().includes(q) ||
                (s.model || "").toLowerCase().includes(q) ||
                s.fileName.toLowerCase().includes(q)
        );
    }, [sessions, query]);

    const open = async (s: SessionItem) => {
        setSelected(s);
        setConversation(null);
        const r = await window.codexMate.sessions.conversation(s.path);
        if (r.ok && r.data) setConversation(r.data);
    };

    const flash = (text: string) => {
        setMsg(text);
        setTimeout(() => setMsg(null), 4000);
    };

    const exportMd = async (s: SessionItem) => {
        const r = await window.codexMate.sessions.exportMarkdown(s.path);
        if (r.ok && r.data?.saved) flash(`已导出:${r.data.path}`);
    };

    const remove = async (s: SessionItem) => {
        if (!confirm(`删除会话「${s.title}」?\n文件会移入 CodexMate 回收站,可手动恢复。`)) return;
        const r = await window.codexMate.sessions.remove(s.path);
        if (r.ok) {
            flash("已移入回收站。");
            if (selected?.path === s.path) {
                setSelected(null);
                setConversation(null);
            }
            refresh();
        } else {
            flash(r.error || "删除失败");
        }
    };

    return (
        <div className="panel sessions-panel">
            <div className="panel-head">
                <h2>本地会话 <span className="hint">({filtered.length}/{total})</span></h2>
                <div className="row-gap">
                    <input
                        className="search"
                        placeholder="搜索标题 / 目录 / 模型…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <button className="btn" onClick={() => window.codexMate.sessions.openTrash()}>回收站</button>
                    <button className="btn" onClick={refresh} disabled={loading}>
                        {loading ? "…" : "刷新"}
                    </button>
                </div>
            </div>
            {msg && <div className="notice ok">{msg}</div>}

            <div className="sessions-layout">
                <div className="session-list">
                    {filtered.map((s) => (
                        <div
                            key={s.path}
                            className={selected?.path === s.path ? "session active" : "session"}
                            onClick={() => open(s)}
                        >
                            <div className="session-title">
                                {s.archived && <span className="badge gray">归档</span>}
                                <span className="session-title-text">{s.title}</span>
                            </div>
                            <div className="session-sub">
                                {fmtDate(s.modifiedAt)} · {fmtSize(s.sizeBytes)}
                                {s.model ? ` · ${s.model}` : ""}
                            </div>
                            {s.cwd && <div className="session-cwd">{s.cwd}</div>}
                        </div>
                    ))}
                    {filtered.length === 0 && !loading && (
                        <div className="notice">没有找到会话文件(~/.codex/sessions)。</div>
                    )}
                </div>

                <div className="session-detail">
                    {!selected && <div className="notice">选择左侧会话查看内容。</div>}
                    {selected && (
                        <>
                            <div className="detail-head">
                                <div className="detail-title">{selected.title}</div>
                                <div className="row-gap">
                                    <button className="btn" onClick={() => exportMd(selected)}>导出 MD</button>
                                    <button className="btn" onClick={() => window.codexMate.sessions.reveal(selected.path)}>
                                        所在目录
                                    </button>
                                    <button className="btn danger" onClick={() => remove(selected)}>删除</button>
                                </div>
                            </div>
                            <div className="conversation">
                                {conversation === null && <div className="notice">加载中…</div>}
                                {conversation?.length === 0 && (
                                    <div className="notice">未解析到用户/助手消息(可能是纯工具调用会话)。</div>
                                )}
                                {conversation?.map((m, i) => (
                                    <div key={i} className={`bubble ${m.role}`}>
                                        <div className="bubble-role">{m.role === "user" ? "🧑 用户" : "🤖 Codex"}</div>
                                        <pre className="bubble-text">{m.text}</pre>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
