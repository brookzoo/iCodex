"use strict";
const os = require("os");
const path = require("path");
const fs = require("fs");

/** ~/.codex 目录(可用 CODEX_HOME 环境变量覆盖,便于测试) */
function codexHome() {
    return process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
}

function configPath() {
    return path.join(codexHome(), "config.toml");
}

function sessionsDir() {
    return path.join(codexHome(), "sessions");
}

function archivedSessionsDir() {
    return path.join(codexHome(), "archived_sessions");
}

/** CodexMate 自己的数据目录(备份、回收站) */
function mateDir() {
    const dir = path.join(codexHome(), "codex-mate");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function backupsDir() {
    const dir = path.join(mateDir(), "backups");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function trashDir() {
    const dir = path.join(mateDir(), "trash");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

/**
 * 从 Codex 桌面 App 安装目录中找自带的 codex 二进制(用户可能只装了 App 没装 CLI)。
 * Windows: MSIX(WindowsApps\OpenAI.Codex_*)或 %LOCALAPPDATA%\Programs
 */
function findDesktopAppCodex() {
    const roots = [];
    if (process.platform === "win32") {
        const pf = process.env.ProgramFiles || "C:\\Program Files";
        const wa = path.join(pf, "WindowsApps");
        try {
            for (const name of fs.readdirSync(wa)) {
                if (/^OpenAI\.Codex_/i.test(name)) roots.push(path.join(wa, name));
            }
        } catch { /* WindowsApps 可能无法列目录 */ }
        const la = process.env.LOCALAPPDATA;
        if (la) {
            roots.push(path.join(la, "Programs", "Codex"));
            roots.push(path.join(la, "Programs", "OpenAI Codex"));
            roots.push(path.join(la, "Codex"));
        }
    } else if (process.platform === "darwin") {
        roots.push("/Applications/Codex.app/Contents/Resources");
        roots.push(path.join(os.homedir(), "Applications", "Codex.app", "Contents", "Resources"));
    }

    const matches = [];
    const walk = (dir, depth) => {
        if (depth > 5 || matches.length > 20) return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entries) {
            const full = path.join(dir, e.name);
            if (e.isFile()) {
                const n = e.name.toLowerCase();
                const isCandidate =
                    process.platform === "win32"
                        ? /^codex(-[a-z0-9_.-]+)?\.exe$/.test(n)
                        : n === "codex";
                if (isCandidate) matches.push({ full, depth });
            } else if (e.isDirectory() && !/^(locales|swiftshader|\.git)$/i.test(e.name)) {
                walk(full, depth + 1);
            }
        }
    };
    for (const root of roots) walk(root, 0);
    if (!matches.length) return null;

    // 优先 resources/bin 目录下的(根目录的 Codex.exe 是 GUI 本体,排除)
    const scored = matches
        .filter((m) => !(m.depth === 0 && /codex\.exe$/i.test(m.full)))
        .sort((a, b) => {
            const score = (x) =>
                (/[\\/](resources|bin|vendor)[\\/]/i.test(x.full) ? -10 : 0) + x.depth;
            return score(a) - score(b);
        });
    return (scored[0] || matches[0]).full;
}

/** 查找 codex 可执行文件(跨平台) */
function findCodexBinary() {
    const isWin = process.platform === "win32";
    const home = os.homedir();
    const candidates = [];

    if (isWin) {
        const npmGlobal = path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "npm");
        candidates.push(
            path.join(npmGlobal, "codex.cmd"),
            path.join(npmGlobal, "codex.exe"),
            path.join(home, ".local", "bin", "codex.exe")
        );
    } else {
        candidates.push(
            "/Applications/Codex.app/Contents/Resources/codex",
            "/opt/homebrew/bin/codex",
            "/usr/local/bin/codex",
            "/usr/bin/codex",
            path.join(home, ".local", "bin", "codex"),
            path.join(home, ".npm-global", "bin", "codex")
        );
    }

    for (const p of candidates) {
        try {
            fs.accessSync(p, fs.constants.X_OK);
            return p;
        } catch {
            /* 继续 */
        }
    }
    // CLI 没装:找桌面 App 自带的 codex
    const fromApp = findDesktopAppCodex();
    if (fromApp) return fromApp;
    // 兜底:交给 PATH 解析
    return isWin ? "codex.cmd" : "codex";
}

module.exports = {
    codexHome,
    configPath,
    sessionsDir,
    archivedSessionsDir,
    mateDir,
    backupsDir,
    trashDir,
    findCodexBinary,
    findDesktopAppCodex
};
