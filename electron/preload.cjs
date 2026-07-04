"use strict";
const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld("codexMate", {
    quota: {
        read: invoke("quota:read"),
        localUsage: invoke("usage:read")
    },
    models: {
        state: invoke("models:state"),
        presets: invoke("models:presets"),
        savePreset: invoke("models:savePreset"),
        deletePreset: invoke("models:deletePreset"),
        apply: invoke("models:apply"),
        resetOfficial: invoke("models:resetOfficial"),
        backups: invoke("models:backups"),
        restoreBackup: invoke("models:restoreBackup")
    },
    sessions: {
        list: invoke("sessions:list"),
        conversation: invoke("sessions:conversation"),
        exportMarkdown: invoke("sessions:exportMarkdown"),
        remove: invoke("sessions:remove"),
        reveal: invoke("sessions:reveal"),
        openTrash: invoke("sessions:openTrash")
    }
});
