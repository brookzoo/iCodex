import { useState } from "react";
import QuotaPanel from "./panels/QuotaPanel";
import ModelsPanel from "./panels/ModelsPanel";
import SessionsPanel from "./panels/SessionsPanel";

type Tab = "quota" | "models" | "sessions";

const TABS: { key: Tab; label: string }[] = [
    { key: "quota", label: "额度" },
    { key: "models", label: "模型" },
    { key: "sessions", label: "会话" }
];

export default function App() {
    const [tab, setTab] = useState<Tab>("quota");

    return (
        <div className="app">
            <header className="app-header">
                <div className="brand">
                    <span className="brand-dot" />
                    CodexMate
                </div>
                <nav className="tabs">
                    {TABS.map((t) => (
                        <button
                            key={t.key}
                            className={tab === t.key ? "tab active" : "tab"}
                            onClick={() => setTab(t.key)}
                        >
                            {t.label}
                        </button>
                    ))}
                </nav>
            </header>
            <main className="app-body">
                {tab === "quota" && <QuotaPanel />}
                {tab === "models" && <ModelsPanel />}
                {tab === "sessions" && <SessionsPanel />}
            </main>
        </div>
    );
}
