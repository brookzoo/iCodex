import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// 指向临时 fixture 目录,再加载被测模块
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-mate-test-"));
process.env.CODEX_HOME = tmpHome;

const require = createRequire(import.meta.url);
const usage = require("../electron/lib/usage.cjs");
const sessionsLib = require("../electron/lib/sessions.cjs");
const config = require("../electron/lib/config.cjs");

const DAY = 24 * 3600 * 1000;
const now = Date.now();
const isoAt = (ms) => new Date(ms).toISOString();

function tokenCountLine(ms, totals) {
    return JSON.stringify({
        timestamp: isoAt(ms),
        type: "event_msg",
        payload: {
            type: "token_count",
            info: {
                total_token_usage: {
                    input_tokens: totals.input,
                    cached_input_tokens: totals.cached,
                    output_tokens: totals.output,
                    reasoning_output_tokens: 0,
                    total_tokens: totals.input + totals.output
                }
            }
        }
    });
}

before(() => {
    const dir = path.join(tmpHome, "sessions", "2026", "07", "03");
    fs.mkdirSync(dir, { recursive: true });
    const lines = [
        JSON.stringify({
            timestamp: isoAt(now - 3600_000),
            type: "session_meta",
            payload: {
                type: "session_meta",
                payload: { id: "sess-123", cwd: "C:/work/demo", timestamp: isoAt(now - 3600_000) }
            }
        }),
        JSON.stringify({
            timestamp: isoAt(now - 3500_000),
            type: "event_msg",
            payload: { type: "user_message", message: "帮我写一个贪吃蛇" }
        }),
        tokenCountLine(now - 3400_000, { input: 1000, cached: 200, output: 500 }),
        JSON.stringify({
            timestamp: isoAt(now - 3300_000),
            type: "event_msg",
            payload: { type: "agent_message", message: "好的,这是贪吃蛇代码…" }
        }),
        tokenCountLine(now - 3200_000, { input: 3000, cached: 800, output: 1500 })
    ];
    fs.writeFileSync(path.join(dir, "rollout-2026-07-03-sess-123.jsonl"), lines.join("\n") + "\n");

    // 8 天前的旧会话:只应计入 lifetime,不计入 today/7d
    const oldDir = path.join(tmpHome, "sessions", "2026", "06", "25");
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(
        path.join(oldDir, "rollout-old.jsonl"),
        tokenCountLine(now - 8 * DAY, { input: 10000, cached: 0, output: 4000 }) + "\n"
    );
});

describe("usage 解析", () => {
    it("按累计值差分并分桶", async () => {
        const result = await usage.readLocalUsage(now);
        assert.equal(result.fileCount, 2);
        assert.equal(result.today.input, 3000);
        assert.equal(result.today.output, 1500);
        assert.equal(result.today.cachedInput, 800);
        assert.equal(result.sevenDay.input, 3000);
        assert.equal(result.lifetime.input, 13000);
        assert.equal(result.lifetime.output, 5500);
    });
});

describe("sessions 管理", () => {
    it("列出会话并提取标题/元信息", async () => {
        const { sessions, total } = await sessionsLib.listSessions();
        assert.equal(total, 2);
        const first = sessions.find((s) => s.sessionId === "sess-123");
        assert.ok(first);
        assert.equal(first.title, "帮我写一个贪吃蛇");
        assert.equal(first.cwd, "C:/work/demo");
    });

    it("导出 Markdown 包含用户与助手消息", async () => {
        const { sessions } = await sessionsLib.listSessions();
        const first = sessions.find((s) => s.sessionId === "sess-123");
        const md = await sessionsLib.exportMarkdown(first.path);
        assert.match(md, /帮我写一个贪吃蛇/);
        assert.match(md, /贪吃蛇代码/);
        assert.match(md, /sess-123/);
    });

    it("删除会话移入回收站,文件不丢失", async () => {
        const { sessions } = await sessionsLib.listSessions();
        const old = sessions.find((s) => s.fileName === "rollout-old.jsonl");
        const { trashedTo } = sessionsLib.deleteSession(old.path);
        assert.ok(fs.existsSync(trashedTo));
        assert.ok(!fs.existsSync(old.path));
        const after = await sessionsLib.listSessions();
        assert.equal(after.total, 1);
    });
});

describe("config.toml 模型切换", () => {
    it("保存预设并应用,保留原有配置与注释", () => {
        fs.writeFileSync(
            path.join(tmpHome, "config.toml"),
            '# 我的注释\nmodel = "gpt-5.1-codex"\npreferred_auth_method = "chatgpt"\n\n[tools]\nweb_search = true\n'
        );
        config.upsertPreset({
            id: "deepseek",
            label: "DeepSeek V3",
            baseUrl: "https://api.deepseek.com/v1",
            wireApi: "chat",
            model: "deepseek-chat",
            envKey: "DEEPSEEK_API_KEY"
        });
        const { state, backup } = config.applyPreset("deepseek");
        assert.ok(backup);
        assert.equal(state.model, "deepseek-chat");
        assert.equal(state.modelProvider, "deepseek");

        const raw = fs.readFileSync(path.join(tmpHome, "config.toml"), "utf8");
        assert.match(raw, /# 我的注释/);
        assert.match(raw, /preferred_auth_method/);
        assert.match(raw, /\[tools\]/);
        assert.match(raw, /\[model_providers\.deepseek\]/);
        assert.match(raw, /wire_api = "chat"/);
        // 顶层键在第一个 table 之前
        assert.ok(raw.indexOf('model_provider = "deepseek"') < raw.indexOf("[tools]"));
    });

    it("重复应用不产生重复区块", () => {
        config.applyPreset("deepseek");
        config.applyPreset("deepseek");
        const raw = fs.readFileSync(path.join(tmpHome, "config.toml"), "utf8");
        assert.equal(raw.split("[model_providers.deepseek]").length - 1, 1);
        assert.equal(raw.split(">>> codex-mate providers >>>").length - 1, 1);
    });

    it("切回官方后移除 model_provider,provider 定义保留", () => {
        const { state } = config.resetToOfficial("gpt-5.1-codex");
        assert.equal(state.modelProvider, null);
        assert.equal(state.model, "gpt-5.1-codex");
        const raw = fs.readFileSync(path.join(tmpHome, "config.toml"), "utf8");
        assert.match(raw, /\[model_providers\.deepseek\]/);
    });

    it("非法预设 id 被拒绝", () => {
        assert.throws(() => config.upsertPreset({ id: "bad id!", model: "x" }));
    });

    it("与用户自建 provider 同名时拒绝", () => {
        const file = path.join(tmpHome, "config.toml");
        fs.appendFileSync(file, '\n[model_providers.myown]\nname = "mine"\n');
        assert.throws(() => config.upsertPreset({ id: "myown", model: "x", baseUrl: "https://x" }));
    });

    it("apiKey 直填时写入 http_headers", () => {
        config.upsertPreset({
            id: "relay",
            label: "中转",
            baseUrl: "https://relay.example.com/v1",
            wireApi: "responses",
            model: "gpt-5.1-codex",
            apiKey: "sk-test-123"
        });
        config.applyPreset("relay");
        const raw = fs.readFileSync(path.join(tmpHome, "config.toml"), "utf8");
        assert.match(raw, /Bearer sk-test-123/);
        assert.match(raw, /wire_api = "responses"/);
    });

    it("删除预设后区块同步移除", () => {
        config.deletePreset("relay");
        config.deletePreset("deepseek");
        const raw = fs.readFileSync(path.join(tmpHome, "config.toml"), "utf8");
        assert.ok(!raw.includes("[model_providers.deepseek]"));
        assert.ok(!raw.includes("[model_providers.relay]"));
        // 用户自建 provider 不受影响
        assert.match(raw, /\[model_providers\.myown\]/);
    });
});

// 放在最后:会往 sessions 目录新增文件,避免影响前面的计数断言
describe("本地 rate_limits 兜底", () => {
    it("从 token_count 事件解析额度快照", async () => {
        const dir = path.join(tmpHome, "sessions", "2026", "07", "03");
        fs.mkdirSync(dir, { recursive: true });
        const ts = now - 600_000;
        const line = JSON.stringify({
            timestamp: isoAt(ts),
            type: "event_msg",
            payload: {
                type: "token_count",
                info: {
                    total_token_usage: {
                        input_tokens: 100, cached_input_tokens: 0, output_tokens: 50,
                        reasoning_output_tokens: 0, total_tokens: 150
                    }
                },
                rate_limits: {
                    primary: { used_percent: 18, window_minutes: 300, resets_in_seconds: 7200 },
                    secondary: { used_percent: 19, window_minutes: 10080, resets_in_seconds: 300000 }
                }
            }
        });
        fs.writeFileSync(path.join(dir, "rollout-limits.jsonl"), line + "\n");

        const result = await usage.readLocalRateLimits();
        assert.ok(result);
        assert.equal(result.primary.usedPercent, 18);
        assert.equal(result.primary.windowDurationMins, 300);
        assert.equal(result.primary.resetsAt, ts + 7200 * 1000);
        assert.equal(result.secondary.usedPercent, 19);
        assert.equal(result.asOf, ts);
    });
});
