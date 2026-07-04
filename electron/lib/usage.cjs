"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { sessionsDir } = require("./codexHome.cjs");

/** 递归收集 sessions 目录下所有 .jsonl 文件 */
function collectRolloutFiles(root) {
    const out = [];
    const walk = (dir) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.isFile() && entry.name.endsWith(".jsonl")) out.push(full);
        }
    };
    walk(root);
    return out;
}

const ZERO = { input: 0, cachedInput: 0, output: 0, reasoningOutput: 0, total: 0 };

function breakdownFrom(totalUsage) {
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    return {
        input: n(totalUsage.input_tokens),
        cachedInput: n(totalUsage.cached_input_tokens),
        output: n(totalUsage.output_tokens),
        reasoningOutput: n(totalUsage.reasoning_output_tokens),
        total: n(totalUsage.total_tokens)
    };
}

function subtract(a, b) {
    return {
        input: a.input - b.input,
        cachedInput: a.cachedInput - b.cachedInput,
        output: a.output - b.output,
        reasoningOutput: a.reasoningOutput - b.reasoningOutput,
        total: a.total - b.total
    };
}

const hasNegative = (d) => Object.values(d).some((v) => v < 0);
const isZero = (d) => Object.values(d).every((v) => v === 0);

function addInto(acc, d) {
    acc.input += d.input;
    acc.cachedInput += d.cachedInput;
    acc.output += d.output;
    acc.reasoningOutput += d.reasoningOutput;
    acc.total += d.total;
}

/**
 * 逐行解析单个 rollout 文件的 token_count 事件。
 * token_count 里的 total_token_usage 是"累计值",按事件差分得到增量。
 */
async function parseRolloutUsage(filePath) {
    const deltas = [];
    let previous = { ...ZERO };
    let stream;
    try {
        stream = fs.createReadStream(filePath, { encoding: "utf8" });
    } catch {
        return deltas;
    }
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    for await (const line of rl) {
        if (!line.includes('"type":"token_count"')) continue;
        let obj;
        try {
            obj = JSON.parse(line);
        } catch {
            continue;
        }
        const payload = obj.payload;
        if (!payload || payload.type !== "token_count") continue;
        const info = payload.info;
        if (!info || !info.total_token_usage) continue;
        const ts = Date.parse(obj.timestamp);
        if (!Number.isFinite(ts)) continue;

        const current = breakdownFrom(info.total_token_usage);
        let delta = subtract(current, previous);
        if (hasNegative(delta)) delta = current;
        previous = current;
        if (!isZero(delta)) deltas.push({ ts, tokens: delta });
    }
    return deltas;
}

const cache = new Map();

async function cachedRolloutUsage(filePath) {
    let stat;
    try {
        stat = fs.statSync(filePath);
    } catch {
        return [];
    }
    const hit = cache.get(filePath);
    if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) return hit.deltas;
    const deltas = await parseRolloutUsage(filePath);
    cache.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, deltas });
    return deltas;
}

/** 汇总本机 token 用量:今日 / 近7天 / 本月 / 累计 */
async function readLocalUsage(now = Date.now()) {
    const files = collectRolloutFiles(sessionsDir());
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(now);
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const sevenDayStart = now - 7 * 24 * 3600 * 1000;

    const buckets = {
        today: { ...ZERO },
        sevenDay: { ...ZERO },
        month: { ...ZERO },
        lifetime: { ...ZERO }
    };
    let eventCount = 0;

    for (const file of files) {
        const deltas = await cachedRolloutUsage(file);
        for (const { ts, tokens } of deltas) {
            eventCount += 1;
            addInto(buckets.lifetime, tokens);
            if (ts >= dayStart.getTime()) addInto(buckets.today, tokens);
            if (ts >= sevenDayStart) addInto(buckets.sevenDay, tokens);
            if (ts >= monthStart.getTime()) addInto(buckets.month, tokens);
        }
    }

    return { fileCount: files.length, eventCount, ...buckets };
}

/*
 * 本地额度兜底:token_count 事件里带有 rate_limits 快照
 * (app-server 不可用时,用最近一次会话记录的额度,可能略旧)
 */

function parseLocalRateWindow(win, eventTs) {
    if (!win || typeof win !== "object") return null;
    const used = Number(win.used_percent != null ? win.used_percent : win.usedPercent);
    if (!Number.isFinite(used)) return null;

    const mins = Number(
        win.window_minutes != null
            ? win.window_minutes
            : win.window_duration_mins != null
              ? win.window_duration_mins
              : win.windowDurationMins
    );

    let resetsAt = null;
    const resetsInSec = Number(win.resets_in_seconds);
    const resetsAtSec = Number(win.resets_at != null ? win.resets_at : win.resetsAt);
    if (Number.isFinite(resetsInSec)) resetsAt = eventTs + resetsInSec * 1000;
    else if (Number.isFinite(resetsAtSec)) resetsAt = resetsAtSec * 1000;

    return {
        usedPercent: used,
        windowDurationMins: Number.isFinite(mins) ? mins : null,
        resetsAt
    };
}

/**
 * 从最近修改的 rollout 文件中找最后一条带 rate_limits 的 token_count 事件。
 * 返回 { primary, secondary, asOf } 或 null。
 */
async function readLocalRateLimits({ maxFiles = 15 } = {}) {
    const files = collectRolloutFiles(sessionsDir())
        .map((file) => {
            try {
                return { file, mtimeMs: fs.statSync(file).mtimeMs };
            } catch {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, maxFiles);

    for (const { file } of files) {
        let best = null;
        let stream;
        try {
            stream = fs.createReadStream(file, { encoding: "utf8" });
        } catch {
            continue;
        }
        const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
        for await (const line of rl) {
            if (!line.includes('"rate_limits"')) continue;
            let obj;
            try {
                obj = JSON.parse(line);
            } catch {
                continue;
            }
            const payload = obj.payload || {};
            const rateLimits = payload.rate_limits || (payload.info && payload.info.rate_limits);
            if (!rateLimits) continue;
            const ts = Date.parse(obj.timestamp);
            if (!Number.isFinite(ts)) continue;
            const primary = parseLocalRateWindow(rateLimits.primary, ts);
            const secondary = parseLocalRateWindow(rateLimits.secondary, ts);
            if (primary || secondary) best = { primary, secondary, asOf: ts };
        }
        if (best) return best;
    }
    return null;
}

module.exports = { readLocalUsage, parseRolloutUsage, collectRolloutFiles, readLocalRateLimits };
