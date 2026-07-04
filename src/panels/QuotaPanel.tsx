import { useCallback, useEffect, useState } from "react";
import type { LocalUsage, QuotaSnapshot, RateWindow, TokenBreakdown } from "../types";

function fmtTokens(n: number | null | undefined): string {
    if (n == null) return "—";
    if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(n);
}

function fmtReset(ms: number | null): string {
    if (!ms) return "—";
    const diff = ms - Date.now();
    if (diff <= 0) return "已重置";
    const d = new Date(ms);
    const sameDay = new Date().toDateString() === d.toDateString();
    const hm = d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
    if (sameDay) return hm;
    return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function windowTag(win: RateWindow | null, fallback: string): string {
    if (!win || !win.windowDurationMins) return fallback;
    const mins = win.windowDurationMins;
    if (mins % (24 * 60) === 0) return `${mins / (24 * 60)}d`;
    if (mins % 60 === 0) return `${mins / 60}h`;
    return `${mins}m`;
}

const remainOf = (win: RateWindow | null) =>
    win ? Math.max(0, Math.min(100, 100 - win.usedPercent)) : null;

/** codexU 同款同心双环:外环 5h(品牌蓝),内环 7d(品牌紫) */
function QuotaRings({ primary, secondary }: { primary: RateWindow | null; secondary: RateWindow | null }) {
    const size = 210;
    const c = size / 2;
    const rOuter = 88;
    const rInner = 61;
    const w = 17;
    const outerRemain = remainOf(primary);
    const innerRemain = remainOf(secondary);
    const circOuter = 2 * Math.PI * rOuter;
    const circInner = 2 * Math.PI * rInner;

    const arc = (circ: number, remain: number | null) =>
        remain == null ? 0 : (circ * remain) / 100;

    return (
        <div className="ring-wrap">
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                <defs>
                    <linearGradient id="grad5h" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#1F59ED" />
                        <stop offset="60%" stopColor="#4778FB" />
                        <stop offset="100%" stopColor="#7BA0FF" />
                    </linearGradient>
                    <linearGradient id="grad7d" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#8B6DFF" />
                        <stop offset="70%" stopColor="#A195F4" />
                        <stop offset="100%" stopColor="#DAA3FA" />
                    </linearGradient>
                </defs>
                <g transform={`rotate(-90 ${c} ${c})`}>
                    {/* 轨道 */}
                    <circle cx={c} cy={c} r={rOuter} fill="none" stroke="var(--track)" strokeWidth={w} />
                    <circle cx={c} cy={c} r={rInner} fill="none" stroke="var(--track)" strokeWidth={w} />
                    {/* 剩余弧 */}
                    {outerRemain != null && (
                        <circle
                            cx={c} cy={c} r={rOuter} fill="none"
                            stroke="url(#grad5h)" strokeWidth={w} strokeLinecap="round"
                            strokeDasharray={`${arc(circOuter, outerRemain)} ${circOuter}`}
                        />
                    )}
                    {innerRemain != null && (
                        <circle
                            cx={c} cy={c} r={rInner} fill="none"
                            stroke="url(#grad7d)" strokeWidth={w} strokeLinecap="round"
                            strokeDasharray={`${arc(circInner, innerRemain)} ${circInner}`}
                        />
                    )}
                </g>
            </svg>
            <div className="ring-center">
                <div className="ring-line">
                    <span className="ring-tag c5h">5h</span>
                    <span className="ring-val">{outerRemain != null ? `${Math.round(outerRemain)}%` : "—"}</span>
                </div>
                <div className="ring-line">
                    <span className="ring-tag c7d">7d</span>
                    <span className="ring-val">{innerRemain != null ? `${Math.round(innerRemain)}%` : "—"}</span>
                </div>
                <div className="ring-caption">剩余</div>
            </div>
        </div>
    );
}

const ICONS: Record<string, string> = { 今日: "☀️", "近 7 天": "🗓️", 累计: "∑" };

function UsageCard({ title, usage }: { title: string; usage: TokenBreakdown }) {
    const uncached = Math.max(0, usage.input - usage.cachedInput);
    const cached = usage.cachedInput;
    const output = usage.output;
    const sum = uncached + cached + output;
    const pct = (v: number) => (sum > 0 ? (v / sum) * 100 : 0);
    return (
        <div className="card usage-card">
            <div className="usage-head">
                <span><span className="ico">{ICONS[title] || ""}</span>{title}</span>
            </div>
            <div className="usage-total">{fmtTokens(usage.total)}</div>
            <div className="split-bar">
                <div className="seg-input" style={{ width: `${pct(uncached)}%` }} />
                <div className="seg-cached" style={{ width: `${pct(cached)}%` }} />
                <div className="seg-output" style={{ width: `${pct(output)}%` }} />
            </div>
            <div className="usage-rows">
                <div className="usage-row">
                    <span className="k"><span className="dot input" />未缓存</span>
                    <span className="v">{fmtTokens(uncached)}</span>
                </div>
                <div className="usage-row">
                    <span className="k"><span className="dot cached" />缓存</span>
                    <span className="v">{fmtTokens(cached)}</span>
                </div>
                <div className="usage-row">
                    <span className="k"><span className="dot output" />输出</span>
                    <span className="v">{fmtTokens(output)}</span>
                </div>
            </div>
        </div>
    );
}

export default function QuotaPanel() {
    const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
    const [local, setLocal] = useState<LocalUsage | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        const [q, u] = await Promise.all([
            window.codexMate.quota.read(),
            window.codexMate.quota.localUsage()
        ]);
        if (q.ok && q.data) setQuota(q.data);
        else setError(q.error || "读取额度失败");
        if (u.ok && u.data) setLocal(u.data);
        setLoading(false);
    }, []);

    useEffect(() => {
        refresh();
        const timer = setInterval(refresh, 5 * 60 * 1000);
        return () => clearInterval(timer);
    }, [refresh]);

    const account = quota?.account;
    const limits = quota?.rateLimits ?? null;
    const plan = account?.planType || (account ? account.type : null);

    return (
        <div className="panel">
            <div className="panel-head">
                <h2>
                    订阅额度{" "}
                    {plan && <span className="badge solid">{plan.toUpperCase()}</span>}
                </h2>
                <button className="btn" onClick={refresh} disabled={loading}>
                    {loading ? "刷新中…" : "⟳ 刷新"}
                </button>
            </div>

            {((quota && !quota.ok) || error) && (
                <div className="notice error">{quota?.error || error}</div>
            )}
            {quota?.messages?.map((m, i) => (
                <div key={i} className="notice">{m}</div>
            ))}

            <div className="section">
                <div className="quota-layout">
                    <div className="ring-block">
                        <QuotaRings primary={limits?.primary ?? null} secondary={limits?.secondary ?? null} />
                        <div className="ring-legend">
                            <div className="ring-legend-row">
                                <span className="k">
                                    <span className="dot c5h" />
                                    {windowTag(limits?.primary ?? null, "5h")} 重置
                                </span>
                                <span>{fmtReset(limits?.primary?.resetsAt ?? null)}</span>
                            </div>
                            <div className="ring-legend-row">
                                <span className="k">
                                    <span className="dot c7d" />
                                    {windowTag(limits?.secondary ?? null, "7d")} 重置
                                </span>
                                <span>{fmtReset(limits?.secondary?.resetsAt ?? null)}</span>
                            </div>
                        </div>
                    </div>

                    {local ? (
                        <div className="usage-grid">
                            <UsageCard title="今日" usage={local.today} />
                            <UsageCard title="近 7 天" usage={local.sevenDay} />
                            <UsageCard title="累计" usage={local.lifetime} />
                        </div>
                    ) : (
                        <div className="quota-empty">正在解析本地会话文件…</div>
                    )}
                </div>
            </div>

            {local && (
                <div className="hint" style={{ margin: "0 4px" }}>
                    本机 token 统计来自 {local.fileCount} 个会话文件 · {local.eventCount} 个 token 事件
                    {limits?.credits?.balance ? ` · 积分余额 ${limits.credits.balance}` : ""}
                </div>
            )}
        </div>
    );
}
