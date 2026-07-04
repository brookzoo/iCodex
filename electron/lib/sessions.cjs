"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { sessionsDir, archivedSessionsDir, trashDir } = require("./codexHome.cjs");
const { collectRolloutFiles } = require("./usage.cjs");

const previewCache = new Map();

/**
 * 读取 rollout 文件头部,提取会话元信息与首条用户消息。
 */
async function readSessionHead(filePath, maxLines = 80) {
    let stat;
    try {
        stat = fs.statSync(filePath);
    } catch {
        return null;
    }
    const hit = previewCache.get(filePath);
    if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) return hit.head;

    const head = { id: null, cwd: null, timestamp: null, model: null, firstUserMessage: null };
    const stream = fs.createReadStream(filePath, { encoding: "utf8" });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let lineNo = 0;
    try {
        for await (const line of rl) {
            lineNo += 1;
            if (lineNo > maxLines && head.firstUserMessage) break;
            if (lineNo > 400) break;
            let obj;
            try {
                obj = JSON.parse(line);
            } catch {
                continue;
            }
            const payload = obj.payload || {};
            if (payload.type === "session_meta" || obj.type === "session_meta") {
                const meta = payload.payload || payload;
                head.id = meta.id || head.id;
                head.cwd = meta.cwd || head.cwd;
                head.timestamp = obj.timestamp || meta.timestamp || head.timestamp;
                if (meta.model) head.model = meta.model;
            }
            if (payload.type === "turn_context" && payload.model) head.model = payload.model;
            if (!head.firstUserMessage) {
                // event_msg 用户消息
                if (payload.type === "user_message" && typeof payload.message === "string") {
                    head.firstUserMessage = payload.message;
                } else if (
                    payload.type === "message" &&
                    payload.role === "user" &&
                    Array.isArray(payload.content)
                ) {
                    const text = payload.content
                        .map((c) => (typeof c === "string" ? c : c.text || ""))
                        .join("")
                        .trim();
                    if (text) head.firstUserMessage = text;
                }
            }
        }
    } catch {
        /* 解析失败就用已有信息 */
    } finally {
        rl.close();
        stream.destroy();
    }
    previewCache.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, head });
    return head;
}

function cleanTitle(text) {
    if (!text) return null;
    // 去掉 IDE/环境注入的 <environment_context> 等标签块
    const stripped = text.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, "").trim();
    const line = (stripped || text).split("\n").find((l) => l.trim());
    if (!line) return null;
    return line.trim().slice(0, 120);
}

/** 列出所有本地会话(含归档),按修改时间倒序 */
async function listSessions({ includeArchived = true, limit = 300 } = {}) {
    const roots = [{ root: sessionsDir(), archived: false }];
    if (includeArchived) roots.push({ root: archivedSessionsDir(), archived: true });

    const items = [];
    for (const { root, archived } of roots) {
        for (const file of collectRolloutFiles(root)) {
            let stat;
            try {
                stat = fs.statSync(file);
            } catch {
                continue;
            }
            items.push({ file, archived, size: stat.size, mtimeMs: stat.mtimeMs });
        }
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const sliced = items.slice(0, limit);

    const result = [];
    for (const item of sliced) {
        const head = await readSessionHead(item.file);
        result.push({
            path: item.file,
            fileName: path.basename(item.file),
            archived: item.archived,
            sizeBytes: item.size,
            modifiedAt: item.mtimeMs,
            sessionId: head?.id || null,
            cwd: head?.cwd || null,
            model: head?.model || null,
            title: cleanTitle(head?.firstUserMessage) || path.basename(item.file)
        });
    }
    return { total: items.length, sessions: result };
}

/** 读取会话完整消息流(用户/助手消息),用于预览与导出 */
async function readConversation(filePath, maxMessages = 2000) {
    const messages = [];
    const stream = fs.createReadStream(filePath, { encoding: "utf8" });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
        if (messages.length >= maxMessages) break;
        let obj;
        try {
            obj = JSON.parse(line);
        } catch {
            continue;
        }
        const payload = obj.payload || {};
        const ts = obj.timestamp || null;
        if (payload.type === "user_message" && typeof payload.message === "string") {
            messages.push({ role: "user", text: payload.message, ts });
        } else if (payload.type === "agent_message" && typeof payload.message === "string") {
            messages.push({ role: "assistant", text: payload.message, ts });
        } else if (payload.type === "message" && Array.isArray(payload.content)) {
            const role = payload.role === "user" ? "user" : payload.role === "assistant" ? "assistant" : null;
            if (role) {
                const text = payload.content
                    .map((c) => (typeof c === "string" ? c : c.text || ""))
                    .join("")
                    .trim();
                if (text) messages.push({ role, text, ts });
            }
        }
    }
    return messages;
}

/** 导出会话为 Markdown 文本 */
async function exportMarkdown(filePath) {
    const head = await readSessionHead(filePath);
    const messages = await readConversation(filePath);
    const lines = [];
    lines.push(`# Codex 会话导出`);
    lines.push("");
    if (head?.id) lines.push(`- 会话 ID: \`${head.id}\``);
    if (head?.timestamp) lines.push(`- 开始时间: ${head.timestamp}`);
    if (head?.cwd) lines.push(`- 工作目录: \`${head.cwd}\``);
    if (head?.model) lines.push(`- 模型: \`${head.model}\``);
    lines.push(`- 源文件: \`${path.basename(filePath)}\``);
    lines.push("");
    for (const msg of messages) {
        lines.push(msg.role === "user" ? "## 🧑 用户" : "## 🤖 Codex");
        if (msg.ts) lines.push(`> ${msg.ts}`);
        lines.push("");
        lines.push(msg.text);
        lines.push("");
    }
    if (messages.length === 0) lines.push("_(未解析到用户/助手消息)_");
    return lines.join("\n");
}

/** 删除会话:移入 CodexMate 回收站(不直接物理删除) */
function deleteSession(filePath) {
    const base = path.basename(filePath);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const target = path.join(trashDir(), `${stamp}__${base}`);
    fs.renameSync(filePath, target);
    return { trashedTo: target };
}

/** 从回收站恢复 */
function restoreSession(trashedPath, originalDir) {
    const base = path.basename(trashedPath).replace(/^[0-9TZ-]+__/, "");
    const target = path.join(originalDir, base);
    fs.renameSync(trashedPath, target);
    return { restoredTo: target };
}

module.exports = {
    listSessions,
    readSessionHead,
    readConversation,
    exportMarkdown,
    deleteSession,
    restoreSession,
    cleanTitle
};
