"use strict";
const fs = require("fs");
const path = require("path");
const { configPath, backupsDir, mateDir } = require("./codexHome.cjs");

/**
 * config.toml 采用"外科手术式"编辑,不整份重写:
 * - 顶层键(model / model_provider / model_reasoning_effort)只改对应行
 * - 自定义 provider 统一放在 CodexMate 管理区块内,整块重生成
 * 这样能完整保留用户原有注释、格式和其它配置。
 */

const BLOCK_START = "# >>> codex-mate providers >>> (此区块由 CodexMate 管理,请勿手改)";
const BLOCK_END = "# <<< codex-mate providers <<<";

/* ---------------- 基础读写 ---------------- */

function readRaw() {
    try {
        return fs.readFileSync(configPath(), "utf8");
    } catch {
        return "";
    }
}

function backupConfig() {
    const file = configPath();
    if (!fs.existsSync(file)) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const target = path.join(backupsDir(), `config-${stamp}.toml`);
    fs.copyFileSync(file, target);
    const backups = fs
        .readdirSync(backupsDir())
        .filter((f) => f.startsWith("config-") && f.endsWith(".toml"))
        .sort();
    while (backups.length > 30) {
        const oldest = backups.shift();
        try { fs.unlinkSync(path.join(backupsDir(), oldest)); } catch { /* ignore */ }
    }
    return target;
}

function writeRaw(text) {
    const backup = backupConfig();
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), text, "utf8");
    return { backup };
}

/* ---------------- TOML 片段工具 ---------------- */

function tomlString(value) {
    return '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

/** 顶层区域 = 第一个 [table] 头之前的行 */
function splitTopLevel(raw) {
    const lines = raw.split(/\r?\n/);
    let firstTable = lines.length;
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*\[/.test(lines[i])) {
            firstTable = i;
            break;
        }
    }
    return { head: lines.slice(0, firstTable), rest: lines.slice(firstTable) };
}

/** 在顶层区域设置/删除某个键(value 为 null 表示删除) */
function upsertTopKey(headLines, key, value) {
    const pattern = new RegExp(`^\\s*${key}\\s*=`);
    const idx = headLines.findIndex((l) => pattern.test(l));
    if (value == null) {
        if (idx >= 0) headLines.splice(idx, 1);
        return headLines;
    }
    const line = `${key} = ${tomlString(value)}`;
    if (idx >= 0) headLines[idx] = line;
    else headLines.push(line);
    return headLines;
}

function readTopKey(raw, key) {
    const { head } = splitTopLevel(raw);
    const pattern = new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`);
    for (const line of head) {
        const m = line.match(pattern);
        if (m) {
            const v = m[1].trim().replace(/\s+#.*$/, "");
            const s = v.match(/^"(.*)"$/) || v.match(/^'(.*)'$/);
            return s ? s[1] : v;
        }
    }
    return null;
}

function removeManagedBlock(raw) {
    const start = raw.indexOf(BLOCK_START);
    if (start < 0) return raw;
    const end = raw.indexOf(BLOCK_END, start);
    if (end < 0) return raw.slice(0, start).replace(/\n+$/, "\n");
    let tail = raw.slice(end + BLOCK_END.length);
    tail = tail.replace(/^\r?\n/, "");
    return raw.slice(0, start).replace(/\n+$/, "\n") + tail;
}

function renderProviderSection(preset) {
    const lines = [`[model_providers.${preset.id}]`];
    lines.push(`name = ${tomlString(preset.label || preset.id)}`);
    lines.push(`base_url = ${tomlString(preset.baseUrl || "")}`);
    lines.push(`wire_api = ${tomlString(preset.wireApi === "responses" ? "responses" : "chat")}`);
    if (preset.envKey) lines.push(`env_key = ${tomlString(preset.envKey)}`);
    if (preset.apiKey) {
        lines.push(`http_headers = { "Authorization" = ${tomlString("Bearer " + preset.apiKey)} }`);
    }
    return lines.join("\n");
}

function renderManagedBlock(presets) {
    if (!presets.length) return "";
    const sections = presets.map(renderProviderSection).join("\n\n");
    return `${BLOCK_START}\n${sections}\n${BLOCK_END}\n`;
}

/** 检查 preset id 是否与用户自己(区块外)定义的 provider 冲突 */
function hasForeignProvider(raw, id) {
    const withoutBlock = removeManagedBlock(raw);
    return new RegExp(`^\\s*\\[model_providers\\.${id}(\\.|\\])`, "m").test(withoutBlock);
}

function listProviderIds(raw) {
    const ids = new Set();
    const re = /^\s*\[model_providers\.([A-Za-z0-9_-]+)[\].]/gm;
    let m;
    while ((m = re.exec(raw))) ids.add(m[1]);
    return [...ids];
}

/* ---------------- 预设存储 ---------------- */

function presetsPath() {
    return path.join(mateDir(), "presets.json");
}

function listPresets() {
    try {
        const data = JSON.parse(fs.readFileSync(presetsPath(), "utf8"));
        return Array.isArray(data.presets) ? data.presets : [];
    } catch {
        return [];
    }
}

function savePresets(presets) {
    fs.writeFileSync(presetsPath(), JSON.stringify({ presets }, null, 2), "utf8");
}

function upsertPreset(preset) {
    if (!preset || !preset.id || !preset.model) throw new Error("预设缺少 id 或 model");
    if (!/^[A-Za-z0-9_-]+$/.test(preset.id)) throw new Error("预设 id 只能包含字母、数字、- 和 _");
    if (hasForeignProvider(readRaw(), preset.id)) {
        throw new Error(`config.toml 已有同名 provider「${preset.id}」(非 CodexMate 管理),请换一个 id`);
    }
    const presets = listPresets();
    const idx = presets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) presets[idx] = preset;
    else presets.push(preset);
    savePresets(presets);
    return presets;
}

function deletePreset(id) {
    const presets = listPresets().filter((p) => p.id !== id);
    savePresets(presets);
    // 同步刷新管理区块并写盘
    let raw = syncManagedBlock(presets);
    if (raw && !raw.endsWith("\n")) raw += "\n";
    writeRaw(raw);
    return presets;
}

/* ---------------- 生效逻辑 ---------------- */

function currentState() {
    const raw = readRaw();
    return {
        model: readTopKey(raw, "model"),
        modelProvider: readTopKey(raw, "model_provider"),
        reasoningEffort: readTopKey(raw, "model_reasoning_effort"),
        providers: listProviderIds(raw),
        configPath: configPath()
    };
}

function syncManagedBlock(presets) {
    let raw = readRaw();
    raw = removeManagedBlock(raw);
    const block = renderManagedBlock(presets);
    if (block) {
        if (raw && !raw.endsWith("\n")) raw += "\n";
        if (raw && !raw.endsWith("\n\n")) raw += "\n";
        raw += block;
    }
    return raw;
}

function applyPreset(presetId) {
    const preset = listPresets().find((p) => p.id === presetId);
    if (!preset) throw new Error(`预设不存在: ${presetId}`);
    if (hasForeignProvider(readRaw(), preset.id)) {
        throw new Error(`config.toml 已有同名 provider「${preset.id}」(非 CodexMate 管理)`);
    }

    // 1) 重新生成管理区块(包含全部预设,便于手动 --profile 等用法)
    let raw = syncManagedBlock(listPresets());

    // 2) 设置顶层键
    const { head, rest } = splitTopLevel(raw);
    upsertTopKey(head, "model", preset.model);
    upsertTopKey(head, "model_provider", preset.id);
    upsertTopKey(head, "model_reasoning_effort", preset.reasoningEffort || null);
    raw = [...head, ...rest].join("\n");
    if (!raw.endsWith("\n")) raw += "\n";

    const { backup } = writeRaw(raw);
    return { applied: preset.id, backup, state: currentState() };
}

function resetToOfficial(model = "gpt-5.1-codex") {
    let raw = readRaw();
    const { head, rest } = splitTopLevel(raw);
    upsertTopKey(head, "model_provider", null);
    upsertTopKey(head, "model_reasoning_effort", null);
    if (model) upsertTopKey(head, "model", model);
    raw = [...head, ...rest].join("\n");
    if (!raw.endsWith("\n")) raw += "\n";
    const { backup } = writeRaw(raw);
    return { applied: "official", backup, state: currentState() };
}

function listBackups() {
    try {
        return fs
            .readdirSync(backupsDir())
            .filter((f) => f.endsWith(".toml"))
            .sort()
            .reverse()
            .map((f) => path.join(backupsDir(), f));
    } catch {
        return [];
    }
}

function restoreBackup(backupPath) {
    const resolved = path.resolve(backupPath);
    if (!resolved.startsWith(path.resolve(backupsDir()))) throw new Error("非法备份路径");
    backupConfig();
    fs.copyFileSync(resolved, configPath());
    return currentState();
}

module.exports = {
    listPresets,
    upsertPreset,
    deletePreset,
    applyPreset,
    resetToOfficial,
    currentState,
    listBackups,
    restoreBackup,
    backupConfig,
    // 供测试使用
    _internal: { removeManagedBlock, renderManagedBlock, splitTopLevel, upsertTopKey, readTopKey }
};
