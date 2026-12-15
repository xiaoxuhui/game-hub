"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.archiveError = void 0;
exports.saveArchive = saveArchive;
exports.queueArchive = queueArchive;
exports.archiveList = archiveList;
exports.readArchive = readArchive;
exports.parseArchiveFile = parseArchiveFile;
exports.captureExistingLocalSaves = captureExistingLocalSaves;
const DATABASE = "turing-machine-local-archive";
const STORE = "snapshots";
let database;
let lastError = "";
const pending = new Map();
function openDatabase() {
    if (!database)
        database = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE, 1);
            request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: "id" }); };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(new Error("无法打开本地存档。"));
        }).catch(error => { database = undefined; throw error; });
    return database;
}
function report(error) { lastError = error instanceof Error ? error.message : "本地历史存档未能保存，请下载备份。"; }
const archiveError = () => lastError;
exports.archiveError = archiveError;
async function saveArchive(snapshot, source = "手动保存") {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot.content));
    const id = snapshot.kind + ":" + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
    const entry = { ...snapshot, id, savedAt: new Date().toISOString(), source };
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, "readwrite"), store = transaction.objectStore(STORE);
        let saved = entry;
        const existing = store.get(id);
        existing.onsuccess = () => {
            if (existing.result)
                saved = existing.result;
            else
                store.add(entry);
        };
        transaction.oncomplete = () => { lastError = ""; resolve(saved); };
        transaction.onerror = transaction.onabort = () => reject(new Error("本地历史存档未能保存，请下载备份。"));
    });
}
function queueArchive(snapshot) {
    if (typeof indexedDB === "undefined")
        return;
    clearTimeout(pending.get(snapshot.kind));
    pending.set(snapshot.kind, setTimeout(() => {
        pending.delete(snapshot.kind);
        void saveArchive(snapshot, "自动备份").catch(report);
    }, 1000));
}
async function archiveList() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE), request = transaction.objectStore(STORE).openCursor();
        const summaries = [];
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor)
                return;
            const { content: _content, ...summary } = cursor.value;
            summaries.push(summary);
            cursor.continue();
        };
        transaction.oncomplete = () => resolve(summaries.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
        transaction.onerror = () => reject(new Error("读取本地存档失败。"));
    });
}
async function readArchive(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error("读取存档内容失败。"));
    });
}
function parseArchiveFile(raw) {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object")
        throw new Error("不是有效的存档文件。");
    const file = data;
    if (file.format === "turing-machine-simulator" && file.version === 1 && typeof file.rules === "string")
        return [{ kind: "project", title: typeof file.name === "string" ? file.name : "导入的实验台项目", content: JSON.stringify(file) }];
    if (file.format === "turing-machine-campaign" && file.version === 1 && file.progress && typeof file.progress === "object")
        return [{ kind: "campaign", title: "导入的关卡备份", content: JSON.stringify(file.progress) }];
    if (file.format !== "turing-machine-local-archive" || file.version !== 1 || !Array.isArray(file.entries))
        throw new Error("不支持的本地存档格式。");
    return file.entries.map((item) => {
        if (!item || typeof item !== "object")
            throw new Error("存档条目无效。");
        const entry = item;
        if (!["project", "draft", "campaign"].includes(String(entry.kind)) || typeof entry.title !== "string" || typeof entry.content !== "string")
            throw new Error("存档条目缺少名称或内容。");
        const content = JSON.parse(entry.content);
        if (!content || typeof content !== "object" || Array.isArray(content))
            throw new Error("存档内容不是有效数据。");
        return { kind: entry.kind, title: entry.title, content: entry.content };
    });
}
/** Read the raw values before migrations can remove retired levels or unfinished source. */
async function captureExistingLocalSaves() {
    const snapshots = [];
    for (const [kind, title, key] of [
        ["project", "原有实验台项目", "turing-machine-simulator.project.v1"],
        ["draft", "原有编辑器草稿", "turing-machine-simulator.editor-draft.v1"],
        ["campaign", "原有关卡进度与解法", "turing-machine-simulator.campaign.v1"],
    ]) {
        try {
            const content = localStorage.getItem(key);
            if (content)
                snapshots.push({ kind, title, content });
        }
        catch { /* Keep other recoverable records. */ }
    }
    try {
        for (const snapshot of snapshots)
            await saveArchive(snapshot, "迁移前备份");
        if (false) {
            const response = await fetch(`${'./'}__local-archive-seed`);
            if (response.ok)
                for (const snapshot of parseArchiveFile(await response.text()))
                    await saveArchive(snapshot, "本机原稿备份");
        }
    }
    catch (error) {
        report(error);
    }
}
