"use strict";
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const { findCodexBinary } = require("./codexHome.cjs");

/** 解析 codex 可执行文件:环境变量 > where/which > 常见路径/桌面 App */
function resolveCodexBinary() {
    if (process.env.CODEX_MATE_BIN && fs.existsSync(process.env.CODEX_MATE_BIN)) {
        return process.env.CODEX_MATE_BIN;
    }
    const isWin = process.platform === "win32";
    try {
        const out = execFileSync(isWin ? "where.exe" : "which", ["codex"], {
            encoding: "utf8",
            windowsHide: true,
            timeout: 5000
        });
        const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length) {
            const exe = lines.find((l) => l.toLowerCase().endsWith(".exe"));
            const cmd = lines.find((l) => l.toLowerCase().endsWith(".cmd"));
            return exe || cmd || lines[0];
        }
    } catch {
        /* where/which 没找到,继续用候选路径 */
    }
    return findCodexBinary();
}

/**
 * 通过 `codex app-server` JSON-RPC 读取账户与额度信息。
 */
function readAccountSnapshot({ timeoutMs = 15000 } = {}) {
    return new Promise((resolve) => {
        const bin = resolveCodexBinary();
        const needShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(bin);
        let child;
        try {
            child = spawn(needShell ? `"${bin}"` : bin, ["app-server"], {
                stdio: ["pipe", "pipe", "pipe"],
                shell: needShell,
                windowsHide: true
            });
        } catch (err) {
            resolve({ ok: false, error: `无法启动 codex app-server: ${err.message}`, binary: bin, account: null, rateLimits: null, usage: null, messages: [] });
            return;
        }

        const snapshot = {
            ok: true,
            account: null,
            rateLimits: null,
            usage: null,
            messages: [],
            binary: bin
        };
        const pending = new Set([2, 3, 4]);
        let buffer = "";
        let stderrBuf = "";
        let settled = false;
        let sentAccountRequests = false;

        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { child.stdin.end(); } catch { /* ignore */ }
            try { child.kill(); } catch { /* ignore */ }
            resolve(snapshot);
        };

        const timer = setTimeout(() => {
            if (pending.size === 3) {
                snapshot.ok = false;
                snapshot.error = "codex app-server 响应超时(请确认已安装并登录 Codex)";
            } else {
                snapshot.messages.push("部分请求超时");
            }
            finish();
        }, timeoutMs);

        const send = (obj) => {
            try {
                child.stdin.write(JSON.stringify(obj) + "\n");
            } catch { /* ignore */ }
        };

        const complete = (id) => {
            pending.delete(id);
            if (pending.size === 0) finish();
        };

        const handleLine = (line) => {
            let obj;
            try {
                obj = JSON.parse(line);
            } catch {
                return;
            }
            const id = obj.id;
            if (id === 1) {
                if (!sentAccountRequests) {
                    sentAccountRequests = true;
                    send({ method: "initialized" });
                    send({ id: 2, method: "account/read", params: { refreshToken: false } });
                    send({ id: 3, method: "account/rateLimits/read" });
                    send({ id: 4, method: "account/usage/read" });
                }
                return;
            }
            if (typeof id !== "number") return;

            if (obj.error) {
                snapshot.messages.push(`app-server ${id}: ${obj.error.message || "未知错误"}`);
                complete(id);
                return;
            }
            const result = obj.result;
            if (!result) {
                complete(id);
                return;
            }
            if (id === 2) snapshot.account = parseAccount(result);
            if (id === 3) snapshot.rateLimits = parseRateLimits(result);
            if (id === 4) snapshot.usage = parseUsage(result);
            complete(id);
        };

        child.stdout.on("data", (data) => {
            buffer += data.toString("utf8");
            let idx;
            while ((idx = buffer.indexOf("\n")) >= 0) {
                const line = buffer.slice(0, idx).trim();
                buffer = buffer.slice(idx + 1);
                if (line) handleLine(line);
            }
        });
        child.stderr.on("data", (data) => {
            if (stderrBuf.length < 4000) stderrBuf += data.toString("utf8");
        });

        child.on("error", (err) => {
            snapshot.ok = false;
            snapshot.error = `codex app-server 启动失败: ${err.message}(binary: ${bin})`;
            finish();
        });
        child.on("exit", (code) => {
            if (pending.size === 3 && !settled) {
                snapshot.ok = false;
                const errLine =
                    stderrBuf.split(/\r?\n/).find((l) => l.trim()) || "无 stderr 输出";
                snapshot.error =
                    `codex app-server 退出(code ${code})\n` +
                    `binary: ${bin}\n` +
                    `stderr: ${errLine.slice(0, 300)}`;
                finish();
            }
        });

        send({
            id: 1,
            method: "initialize",
            params: {
                clientInfo: { name: "codex-mate", title: "CodexMate", version: "0.1.0" },
                capabilities: { experimentalApi: true }
            }
        });
    });
}

function parseAccount(result) {
    const account = result && result.account;
    if (!account || typeof account.type !== "string") return null;
    return {
        type: account.type,
        planType: account.planType || null,
        email: typeof account.email === "string" ? account.email : null
    };
}

function parseRateWindow(value) {
    if (!value || typeof value !== "object") return null;
    const used = Number(value.usedPercent);
    if (!Number.isFinite(used)) return null;
    return {
        usedPercent: used,
        windowDurationMins: Number.isFinite(Number(value.windowDurationMins))
            ? Number(value.windowDurationMins)
            : null,
        resetsAt: Number.isFinite(Number(value.resetsAt)) ? Number(value.resetsAt) * 1000 : null
    };
}

function parseRateLimits(result) {
    if (!result) return null;
    let limits = null;
    if (result.rateLimitsByLimitId && result.rateLimitsByLimitId.codex) {
        limits = result.rateLimitsByLimitId.codex;
    } else if (result.rateLimits) {
        limits = result.rateLimits;
    }
    if (!limits) return null;

    const out = {
        limitId: limits.limitId || null,
        limitName: limits.limitName || null,
        primary: parseRateWindow(limits.primary),
        secondary: parseRateWindow(limits.secondary),
        credits: null
    };
    if (limits.credits && typeof limits.credits === "object") {
        out.credits = {
            hasCredits: !!limits.credits.hasCredits,
            unlimited: !!limits.credits.unlimited,
            balance: limits.credits.balance != null ? String(limits.credits.balance) : null
        };
    }
    return out;
}

function parseUsage(result) {
    const summary = result && result.summary;
    if (!summary) return null;
    const lifetime = Number(summary.lifetimeTokens);
    return { cloudLifetimeTokens: Number.isFinite(lifetime) ? lifetime : null };
}

module.exports = { readAccountSnapshot, parseRateLimits, parseAccount, resolveCodexBinary };
