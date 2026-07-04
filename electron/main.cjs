"use strict";
const { app, BrowserWindow, ipcMain, shell, dialog } = require("electron");
const path = require("path");
const fs = require("fs");

const { readAccountSnapshot } = require("./lib/appServer.cjs");
const usage = require("./lib/usage.cjs");
const sessions = require("./lib/sessions.cjs");
const config = require("./lib/config.cjs");
const { trashDir, sessionsDir } = require("./lib/codexHome.cjs");

const DEV_URL = "http://localhost:5199";

function createWindow() {
    const win = new BrowserWindow({
        width: 920,
        height: 680,
        minWidth: 720,
        minHeight: 520,
        title: "CodexMate",
        backgroundColor: "#0a0f1e",
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false
        }
    });

    if (process.env.CODEX_MATE_DEV || !app.isPackaged) {
        const distIndex = path.join(__dirname, "..", "dist", "index.html");
        if (!process.env.CODEX_MATE_DEV && fs.existsSync(distIndex)) {
            win.loadFile(distIndex);
        } else {
            win.loadURL(DEV_URL);
        }
    } else {
        win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
    }
    return win;
}

/* ---------------- IPC ---------------- */

const wrap = (fn) => async (_event, ...args) => {
    try {
        return { ok: true, data: await fn(...args) };
    } catch (err) {
        return { ok: false, error: err.message || String(err) };
    }
};

ipcMain.handle(
    "quota:read",
    wrap(async () => {
        const snapshot = await readAccountSnapshot();
        if (!Array.isArray(snapshot.messages)) snapshot.messages = [];
        // app-server 拿不到额度时,退回本地会话文件里的 rate_limits 快照
        if (!snapshot.rateLimits) {
            const local = await usage.readLocalRateLimits();
            if (local) {
                snapshot.rateLimits = {
                    limitId: null,
                    limitName: null,
                    primary: local.primary,
                    secondary: local.secondary,
                    credits: null
                };
                const asOf = new Date(local.asOf).toLocaleString("zh-CN", {
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit"
                });
                snapshot.messages.push(`额度来自本地会话缓存(截至 ${asOf}),app-server 不可用`);
            }
        }
        return snapshot;
    })
);
ipcMain.handle("usage:read", wrap(() => usage.readLocalUsage()));

ipcMain.handle("models:state", wrap(() => config.currentState()));
ipcMain.handle("models:presets", wrap(() => config.listPresets()));
ipcMain.handle("models:savePreset", wrap((preset) => config.upsertPreset(preset)));
ipcMain.handle("models:deletePreset", wrap((id) => config.deletePreset(id)));
ipcMain.handle("models:apply", wrap((id) => config.applyPreset(id)));
ipcMain.handle("models:resetOfficial", wrap((model) => config.resetToOfficial(model)));
ipcMain.handle("models:backups", wrap(() => config.listBackups()));
ipcMain.handle("models:restoreBackup", wrap((p) => config.restoreBackup(p)));

ipcMain.handle("sessions:list", wrap((opts) => sessions.listSessions(opts)));
ipcMain.handle("sessions:conversation", wrap((p) => sessions.readConversation(p)));
ipcMain.handle(
    "sessions:exportMarkdown",
    wrap(async (p) => {
        const md = await sessions.exportMarkdown(p);
        const { canceled, filePath } = await dialog.showSaveDialog({
            title: "导出会话为 Markdown",
            defaultPath: path.basename(p, ".jsonl") + ".md",
            filters: [{ name: "Markdown", extensions: ["md"] }]
        });
        if (canceled || !filePath) return { saved: false };
        fs.writeFileSync(filePath, md, "utf8");
        return { saved: true, path: filePath };
    })
);
ipcMain.handle(
    "sessions:remove",
    wrap((p) => {
        const resolved = path.resolve(p);
        const home = path.resolve(sessionsDir(), "..");
        if (!resolved.startsWith(home)) throw new Error("路径不在 ~/.codex 下,拒绝删除");
        return sessions.deleteSession(resolved);
    })
);
ipcMain.handle("sessions:reveal", wrap((p) => shell.showItemInFolder(p)));
ipcMain.handle("sessions:openTrash", wrap(() => shell.openPath(trashDir())));

app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
