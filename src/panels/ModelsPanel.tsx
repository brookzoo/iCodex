import { useCallback, useEffect, useState } from "react";
import type { ModelPreset, ModelState } from "../types";

const EMPTY: ModelPreset = {
    id: "",
    label: "",
    baseUrl: "",
    wireApi: "chat",
    model: "",
    envKey: "",
    apiKey: "",
    reasoningEffort: ""
};

export default function ModelsPanel() {
    const [state, setState] = useState<ModelState | null>(null);
    const [presets, setPresets] = useState<ModelPreset[]>([]);
    const [editing, setEditing] = useState<ModelPreset | null>(null);
    const [msg, setMsg] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        const [s, p] = await Promise.all([
            window.codexMate.models.state(),
            window.codexMate.models.presets()
        ]);
        if (s.ok && s.data) setState(s.data);
        else setErr(s.error || null);
        if (p.ok && p.data) setPresets(p.data);
    }, []);

    useEffect(() => { refresh(); }, [refresh]);

    const flash = (text: string) => {
        setMsg(text);
        setErr(null);
        setTimeout(() => setMsg(null), 4000);
    };

    const apply = async (id: string) => {
        const r = await window.codexMate.models.apply(id);
        if (r.ok && r.data) {
            setState(r.data.state);
            flash(`已切换到「${id}」。CLI 新会话立即生效;Codex App 需重启后生效。`);
        } else setErr(r.error || "切换失败");
    };

    const resetOfficial = async () => {
        const r = await window.codexMate.models.resetOfficial();
        if (r.ok && r.data) {
            setState(r.data.state);
            flash("已切回官方 ChatGPT 登录模式。");
        } else setErr(r.error || "操作失败");
    };

    const save = async () => {
        if (!editing) return;
        const preset: ModelPreset = {
            ...editing,
            envKey: editing.envKey?.trim() || undefined,
            apiKey: editing.apiKey?.trim() || undefined,
            reasoningEffort: editing.reasoningEffort?.trim() || undefined
        };
        const r = await window.codexMate.models.savePreset(preset);
        if (r.ok && r.data) {
            setPresets(r.data);
            setEditing(null);
            flash("预设已保存。");
        } else setErr(r.error || "保存失败");
    };

    const remove = async (id: string) => {
        const r = await window.codexMate.models.deletePreset(id);
        if (r.ok && r.data) setPresets(r.data);
    };

    const activeId = state?.modelProvider ?? null;

    return (
        <div className="panel">
            <div className="panel-head">
                <h2>模型切换</h2>
                <div className="row-gap">
                    <button className="btn" onClick={() => setEditing({ ...EMPTY })}>+ 新建预设</button>
                    <button className="btn" onClick={resetOfficial}>切回官方</button>
                </div>
            </div>

            {state && (
                <div className="account-line">
                    当前:<b>{state.model || "默认模型"}</b>
                    {" · provider: "}
                    <b>{state.modelProvider || "openai(官方)"}</b>
                    {state.reasoningEffort ? ` · effort: ${state.reasoningEffort}` : ""}
                    <div className="hint">{state.configPath}</div>
                </div>
            )}
            {msg && <div className="notice ok">{msg}</div>}
            {err && <div className="notice error">{err}</div>}

            <div className="preset-list">
                {presets.length === 0 && (
                    <div className="notice">
                        还没有预设。点「+ 新建预设」添加一个第三方模型(如 DeepSeek、Kimi、GLM
                        或任意 OpenAI 兼容中转)。
                    </div>
                )}
                {presets.map((p) => (
                    <div key={p.id} className={activeId === p.id ? "preset active" : "preset"}>
                        <div className="preset-main">
                            <div className="preset-name">
                                {p.label || p.id}
                                {activeId === p.id && <span className="badge">生效中</span>}
                            </div>
                            <div className="preset-sub">
                                {p.model} · {p.baseUrl} · {p.wireApi}
                                {p.envKey ? ` · env:${p.envKey}` : p.apiKey ? " · 内置 Key" : ""}
                            </div>
                        </div>
                        <div className="row-gap">
                            <button className="btn primary" onClick={() => apply(p.id)} disabled={activeId === p.id}>
                                {activeId === p.id ? "已生效" : "切换"}
                            </button>
                            <button className="btn" onClick={() => setEditing({ ...EMPTY, ...p })}>编辑</button>
                            <button className="btn danger" onClick={() => remove(p.id)}>删除</button>
                        </div>
                    </div>
                ))}
            </div>

            {editing && (
                <div className="editor section">
                    <h3>{presets.some((p) => p.id === editing.id) ? "编辑预设" : "新建预设"}</h3>
                    <div className="form-grid">
                        <label>
                            ID(英文,写入 config.toml)
                            <input
                                value={editing.id}
                                placeholder="deepseek"
                                onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                            />
                        </label>
                        <label>
                            显示名
                            <input
                                value={editing.label}
                                placeholder="DeepSeek V3"
                                onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                            />
                        </label>
                        <label>
                            Base URL
                            <input
                                value={editing.baseUrl}
                                placeholder="https://api.deepseek.com/v1"
                                onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                            />
                        </label>
                        <label>
                            模型名
                            <input
                                value={editing.model}
                                placeholder="deepseek-chat"
                                onChange={(e) => setEditing({ ...editing, model: e.target.value })}
                            />
                        </label>
                        <label>
                            接口协议
                            <select
                                value={editing.wireApi}
                                onChange={(e) =>
                                    setEditing({ ...editing, wireApi: e.target.value as "chat" | "responses" })
                                }
                            >
                                <option value="chat">chat(/chat/completions,大多数第三方)</option>
                                <option value="responses">responses(OpenAI Responses API)</option>
                            </select>
                        </label>
                        <label>
                            推理强度(可选)
                            <select
                                value={editing.reasoningEffort || ""}
                                onChange={(e) => setEditing({ ...editing, reasoningEffort: e.target.value })}
                            >
                                <option value="">默认</option>
                                <option value="minimal">minimal</option>
                                <option value="low">low</option>
                                <option value="medium">medium</option>
                                <option value="high">high</option>
                            </select>
                        </label>
                        <label>
                            API Key 环境变量名(推荐)
                            <input
                                value={editing.envKey || ""}
                                placeholder="DEEPSEEK_API_KEY"
                                onChange={(e) => setEditing({ ...editing, envKey: e.target.value })}
                            />
                        </label>
                        <label>
                            或直接填 API Key(明文写入 config.toml,注意安全)
                            <input
                                type="password"
                                value={editing.apiKey || ""}
                                placeholder="sk-…"
                                onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
                            />
                        </label>
                    </div>
                    <div className="row-gap">
                        <button className="btn primary" onClick={save}>保存</button>
                        <button className="btn" onClick={() => setEditing(null)}>取消</button>
                    </div>
                </div>
            )}

            <div className="notice hint-block">
                切换原理:把预设写入 <code>~/.codex/config.toml</code> 的
                <code> [model_providers.*]</code> 并设置顶层 <code>model</code>/<code>model_provider</code>。
                每次写入前自动备份(保留最近 30 份)。Codex CLI 新会话立即生效;Codex
                桌面 App 读取同一份配置,重启 App 后生效。
            </div>
        </div>
    );
}
