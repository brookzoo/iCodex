export interface IpcResult<T> {
    ok: boolean;
    data?: T;
    error?: string;
}

export interface RateWindow {
    usedPercent: number;
    windowDurationMins: number | null;
    resetsAt: number | null;
}

export interface QuotaSnapshot {
    ok: boolean;
    error?: string;
    account: { type: string; planType: string | null; email: string | null } | null;
    rateLimits: {
        limitName: string | null;
        primary: RateWindow | null;
        secondary: RateWindow | null;
        credits: { hasCredits: boolean; unlimited: boolean; balance: string | null } | null;
    } | null;
    usage: { cloudLifetimeTokens: number | null } | null;
    messages: string[];
}

export interface TokenBreakdown {
    input: number;
    cachedInput: number;
    output: number;
    reasoningOutput: number;
    total: number;
}

export interface LocalUsage {
    fileCount: number;
    eventCount: number;
    today: TokenBreakdown;
    sevenDay: TokenBreakdown;
    month: TokenBreakdown;
    lifetime: TokenBreakdown;
}

export interface ModelPreset {
    id: string;
    label: string;
    baseUrl: string;
    wireApi: "chat" | "responses";
    model: string;
    envKey?: string;
    apiKey?: string;
    reasoningEffort?: string;
}

export interface ModelState {
    model: string | null;
    modelProvider: string | null;
    reasoningEffort: string | null;
    providers: Record<string, unknown>;
    configPath: string;
}

export interface SessionItem {
    path: string;
    fileName: string;
    archived: boolean;
    sizeBytes: number;
    modifiedAt: number;
    sessionId: string | null;
    cwd: string | null;
    model: string | null;
    title: string;
}

export interface ConversationMessage {
    role: "user" | "assistant";
    text: string;
    ts: string | null;
}

export interface CodexMateApi {
    quota: {
        read: () => Promise<IpcResult<QuotaSnapshot>>;
        localUsage: () => Promise<IpcResult<LocalUsage>>;
    };
    models: {
        state: () => Promise<IpcResult<ModelState>>;
        presets: () => Promise<IpcResult<ModelPreset[]>>;
        savePreset: (p: ModelPreset) => Promise<IpcResult<ModelPreset[]>>;
        deletePreset: (id: string) => Promise<IpcResult<ModelPreset[]>>;
        apply: (id: string) => Promise<IpcResult<{ applied: string; backup: string | null; state: ModelState }>>;
        resetOfficial: (model?: string) => Promise<IpcResult<{ applied: string; state: ModelState }>>;
        backups: () => Promise<IpcResult<string[]>>;
        restoreBackup: (p: string) => Promise<IpcResult<ModelState>>;
    };
    sessions: {
        list: (opts?: { includeArchived?: boolean; limit?: number }) => Promise<
            IpcResult<{ total: number; sessions: SessionItem[] }>
        >;
        conversation: (p: string) => Promise<IpcResult<ConversationMessage[]>>;
        exportMarkdown: (p: string) => Promise<IpcResult<{ saved: boolean; path?: string }>>;
        remove: (p: string) => Promise<IpcResult<{ trashedTo: string }>>;
        reveal: (p: string) => Promise<IpcResult<void>>;
        openTrash: () => Promise<IpcResult<void>>;
    };
}

declare global {
    interface Window {
        codexMate: CodexMateApi;
    }
}
