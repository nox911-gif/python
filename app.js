(() => {
  "use strict";

  const STORAGE_KEY = "nox-python-studio.workspace.v1";
  const DEFAULT_CODE = `# أهلاً بك في NOX Python Studio\n# اكتب كود Python ثم اضغط تشغيل الكود.\n\nname = "NOX"\nprint(f"Hello, {name}!")\nprint("Python يعمل داخل المتصفح.")\n`;
  const $ = (id) => document.getElementById(id);

  const elements = {
    fileList: $("fileList"), activeFileName: $("activeFileName"), dirtyDot: $("dirtyDot"),
    runtimeStatus: $("runtimeStatus"), appStatus: $("appStatus"), storageStatus: $("storageStatus"),
    consoleOutput: $("consoleOutput"), consoleState: $("consoleState"), executionInfo: $("executionInfo"),
    cursorPosition: $("cursorPosition"), runButton: $("runButton"), stopButton: $("stopButton"),
    fileInput: $("fileInput"), folderInput: $("folderInput"), secretDialog: $("secretDialog"),
    secretForm: $("secretForm"), secretInput: $("secretInput"), secretConfirmInput: $("secretConfirmInput"),
    secretConfirmWrap: $("secretConfirmWrap"), secretTitle: $("secretTitle"), secretDescription: $("secretDescription"),
    secretError: $("secretError"), secretCancel: $("secretCancel"), packageDialog: $("packageDialog"), packageForm: $("packageForm"),
    packageInput: $("packageInput")
  };

  let files = { "main.py": DEFAULT_CODE };
  let activePath = "main.py";
  let editor = null;
  let worker = null;
  let running = false;
  let dirty = false;
  let timeoutHandle = null;
  let pendingSecretResolve = null;
  let pendingPackageResolve = null;
  let storageTimer = null;
  let themeIsLight = false;

  function setStatus(message, runtimeMessage = message) {
    elements.appStatus.textContent = message;
    elements.runtimeStatus.textContent = runtimeMessage;
  }

  function appendOutput(text, kind = "normal") {
    const line = document.createElement("div");
    line.className = `output-line${kind === "stderr" ? " stderr" : kind === "system" ? " system" : kind === "success" ? " success" : ""}`;
    line.textContent = String(text);
    elements.consoleOutput.appendChild(line);
    elements.consoleOutput.scrollTop = elements.consoleOutput.scrollHeight;
  }

  function clearConsole() {
    elements.consoleOutput.replaceChildren();
  }

  function setDirty(value) {
    dirty = Boolean(value);
    elements.dirtyDot.hidden = !dirty;
  }

  function safePath(path) {
    const normalized = String(path || "untitled.py").replace(/\\/g, "/").replace(/^\/+/, "");
    const parts = normalized.split("/").filter((part) => part && part !== "." && part !== "..");
    return parts.join("/") || "untitled.py";
  }

  function saveWorkspace() {
    try {
      const payload = { version: 1, activePath, files };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      elements.storageStatus.textContent = "تم الحفظ تلقائياً";
      setDirty(false);
      return true;
    } catch (error) {
      elements.storageStatus.textContent = "مساحة التخزين ممتلئة";
      appendOutput("تعذر الحفظ التلقائي: مساحة تخزين المتصفح غير كافية. استخدم حفظ الملف أو تصدير ZIP.", "stderr");
      return false;
    }
  }

  function scheduleSave() {
    elements.storageStatus.textContent = "جارٍ الحفظ…";
    window.clearTimeout(storageTimer);
    storageTimer = window.setTimeout(saveWorkspace, 450);
  }

  function loadWorkspace() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 1 && parsed.files && typeof parsed.files === "object") {
        const cleanFiles = {};
        for (const [path, content] of Object.entries(parsed.files)) {
          cleanFiles[safePath(path)] = String(content ?? "");
        }
        if (Object.keys(cleanFiles).length) files = cleanFiles;
        activePath = files[safePath(parsed.activePath)] !== undefined ? safePath(parsed.activePath) : Object.keys(files)[0];
      }
    } catch (error) {
      console.warn("Could not restore NOX workspace", error);
    }
  }

  function renderFileList() {
    elements.fileList.replaceChildren();
    const paths = Object.keys(files).sort((a, b) => a.localeCompare(b));
    for (const path of paths) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `file-item${path === activePath ? " active" : ""}`;
      button.title = path;
      const type = document.createElement("span");
      type.className = "file-type";
      type.textContent = path.toLowerCase().endsWith(".py") ? "Py" : path.split(".").pop().slice(0, 2).toUpperCase();
      const name = document.createElement("span");
      name.className = "file-path";
      name.textContent = path;
      button.append(type, name);
      button.addEventListener("click", () => activateFile(path));
      elements.fileList.appendChild(button);
    }
  }

  function activateFile(path) {
    const safe = safePath(path);
    if (!(safe in files)) return;
    if (editor) files[activePath] = editor.getValue();
    activePath = safe;
    editor.setValue(files[activePath]);
    elements.activeFileName.textContent = activePath;
    renderFileList();
    setDirty(false);
    saveWorkspace();
    editor.focus();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadText(text, filename, mime = "text/plain;charset=utf-8") {
    downloadBlob(new Blob([text], { type: mime }), filename);
  }

  function saveCurrentFile() {
    if (editor) files[activePath] = editor.getValue();
    downloadText(files[activePath] ?? "", activePath.split("/").pop() || "main.py", "text/x-python;charset=utf-8");
    saveWorkspace();
    appendOutput(`تم تجهيز الملف للتنزيل: ${activePath}`, "success");
  }

  function createFile() {
    const input = window.prompt("اسم الملف الجديد (مثال: tools/helper.py):", "new_file.py");
    if (input === null) return;
    const path = safePath(input.trim());
    if (!path || path.endsWith(".noxenc")) {
      window.alert("اختر اسم ملف صالحاً. امتداد .noxenc مخصص للملفات المشفرة.");
      return;
    }
    if (Object.prototype.hasOwnProperty.call(files, path)) {
      window.alert("يوجد ملف بهذا الاسم بالفعل.");
      return;
    }
    files[path] = "# " + path.split("/").pop() + "\n\n";
    renderFileList();
    activateFile(path);
    appendOutput(`تم إنشاء ${path}`, "system");
  }

  async function importOneFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".noxenc")) {
        const password = await requestSecret({ mode: "decrypt" });
        if (password === null) return;
        const decrypted = await decryptText(text, password);
        const target = safePath(file.name.replace(/\.noxenc$/i, "") || "decrypted.py");
        files[target] = decrypted;
        renderFileList();
        activateFile(target);
        appendOutput(`تم فك تشفير واستيراد ${target}`, "success");
        return;
      }
      const path = safePath(file.name);
      files[path] = text;
      renderFileList();
      activateFile(path);
      appendOutput(`تم استيراد ${path}`, "success");
    } catch (error) {
      appendOutput(`تعذر استيراد الملف: ${error.message || error}`, "stderr");
    }
  }

  async function importFolder(fileList) {
    const selected = Array.from(fileList || []);
    if (!selected.length) return;
    let imported = 0;
    for (const file of selected) {
      const relative = file.webkitRelativePath ? file.webkitRelativePath.split("/").slice(1).join("/") : file.name;
      const path = safePath(relative || file.name);
      if (path.toLowerCase().endsWith(".noxenc")) continue;
      try {
        files[path] = await file.text();
        imported += 1;
      } catch (error) {
        appendOutput(`تخطّيت ${path}: ${error.message || error}`, "stderr");
      }
    }
    renderFileList();
    if (files[activePath] === undefined) activePath = Object.keys(files)[0];
    editor.setValue(files[activePath] || "");
    elements.activeFileName.textContent = activePath;
    saveWorkspace();
    appendOutput(`اكتمل استيراد ${imported} ملف.`, "success");
  }

  async function exportProjectZip() {
    if (!window.JSZip) {
      appendOutput("تعذر تحميل مكتبة ZIP. تحقق من اتصال الإنترنت ثم أعد المحاولة.", "stderr");
      return;
    }
    if (editor) files[activePath] = editor.getValue();
    const zip = new JSZip();
    for (const [path, content] of Object.entries(files)) zip.file(path, content);
    try {
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 5 } });
      downloadBlob(blob, "NOX-Python-Project.zip");
      appendOutput("تم تصدير المشروع بصيغة ZIP.", "success");
      saveWorkspace();
    } catch (error) {
      appendOutput(`فشل تصدير ZIP: ${error.message || error}`, "stderr");
    }
  }

  function bytesToBase64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function deriveEncryptionKey(password, salt) {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptText(plainText, password) {
    if (!crypto.subtle) throw new Error("التشفير يحتاج اتصال HTTPS أو بيئة آمنة في المتصفح.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveEncryptionKey(password, salt);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plainText));
    return JSON.stringify({
      format: "NOXENC1",
      cipher: "AES-256-GCM",
      kdf: "PBKDF2-SHA256",
      iterations: 310000,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(cipher))
    }, null, 2);
  }

  async function decryptText(serialized, password) {
    if (!crypto.subtle) throw new Error("فك التشفير يحتاج اتصال HTTPS أو بيئة آمنة في المتصفح.");
    const payload = JSON.parse(serialized);
    if (!payload || payload.format !== "NOXENC1" || payload.cipher !== "AES-256-GCM") throw new Error("صيغة ملف NOX المشفر غير صحيحة.");
    const salt = base64ToBytes(payload.salt);
    const iv = base64ToBytes(payload.iv);
    const key = await deriveEncryptionKey(password, salt);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, base64ToBytes(payload.data));
    return new TextDecoder().decode(plaintext);
  }

  function requestSecret({ mode }) {
    return new Promise((resolve) => {
      pendingSecretResolve = resolve;
      const encryptMode = mode === "encrypt";
      elements.secretTitle.textContent = encryptMode ? "تشفير الملف" : "فك تشفير الملف";
      elements.secretDescription.textContent = encryptMode ? "أنشئ كلمة مرور لحماية نسخة مشفرة من الملف الحالي." : "أدخل كلمة المرور المستخدمة عند تشفير هذا الملف.";
      elements.secretConfirmWrap.hidden = !encryptMode;
      elements.secretInput.value = "";
      elements.secretConfirmInput.value = "";
      elements.secretInput.autocomplete = encryptMode ? "new-password" : "current-password";
      elements.secretError.textContent = "";
      elements.secretSubmit.textContent = encryptMode ? "تشفير وتنزيل" : "فك التشفير";
      elements.secretDialog.showModal();
      window.setTimeout(() => elements.secretInput.focus(), 50);
    });
  }

  function finishSecret(value) {
    if (!pendingSecretResolve) return;
    const resolve = pendingSecretResolve;
    pendingSecretResolve = null;
    elements.secretDialog.close();
    resolve(value);
  }

  async function encryptCurrentFile() {
    if (editor) files[activePath] = editor.getValue();
    const password = await requestSecret({ mode: "encrypt" });
    if (password === null) return;
    try {
      const encrypted = await encryptText(files[activePath] || "", password);
      const outputName = `${activePath.split("/").pop()}.noxenc`;
      downloadText(encrypted, outputName, "application/json;charset=utf-8");
      appendOutput(`تم تشفير ${activePath} وتنزيل نسخة .noxenc. احتفظ بكلمة المرور.`, "success");
    } catch (error) {
      appendOutput(`فشل التشفير: ${error.message || error}`, "stderr");
    }
  }

  function createWorker() {
    if (worker) worker.terminate();
    worker = new Worker("js/python-worker.js");
    worker.addEventListener("message", onWorkerMessage);
    worker.addEventListener("error", (event) => {
      appendOutput(`خطأ في عامل Python: ${event.message || "تعذر تشغيل Worker"}`, "stderr");
      finishRun();
    });
  }

  function finishRun() {
    running = false;
    window.clearTimeout(timeoutHandle);
    elements.runButton.disabled = false;
    elements.stopButton.disabled = true;
    elements.consoleState.textContent = "اكتمل";
  }

  function onWorkerMessage(event) {
    const message = event.data || {};
    switch (message.type) {
      case "ready":
        elements.executionInfo.textContent = `Pyodide ${message.version} · Python WebAssembly`;
        setStatus("بيئة Python جاهزة", "Python runtime جاهز");
        break;
      case "stdout": appendOutput(message.text); break;
      case "stderr": appendOutput(message.text, "stderr"); break;
      case "run-started": elements.consoleState.textContent = "يعمل"; break;
      case "result": appendOutput(message.text); break;
      case "package-installed":
        appendOutput(`تم تثبيت الحزمة: ${message.name}`, "success");
        finishRun();
        break;
      case "error": appendOutput(message.message || "حدث خطأ غير معروف.", "stderr"); break;
      case "done": finishRun(); break;
      default: break;
    }
  }

  function runCode() {
    if (running) return;
    if (!worker) createWorker();
    files[activePath] = editor.getValue();
    saveWorkspace();
    clearConsole();
    running = true;
    elements.runButton.disabled = true;
    elements.stopButton.disabled = false;
    elements.consoleState.textContent = "تهيئة";
    setStatus("جارٍ تشغيل Python…", "تحميل بيئة Python أو تشغيل الكود");
    appendOutput(`$ python ${activePath}`, "system");
    worker.postMessage({
      type: "run",
      filename: activePath,
      code: files[activePath],
      files: Object.entries(files).map(([path, content]) => ({ path, content }))
    });
    timeoutHandle = window.setTimeout(() => {
      if (!running) return;
      appendOutput("تم إيقاف التنفيذ تلقائياً بعد 60 ثانية لتجنب تعليق البيئة.", "stderr");
      stopCode(false);
    }, 60000);
  }

  function stopCode(showMessage = true) {
    if (worker) worker.terminate();
    worker = null;
    window.clearTimeout(timeoutHandle);
    const wasRunning = running;
    running = false;
    elements.runButton.disabled = false;
    elements.stopButton.disabled = true;
    elements.consoleState.textContent = "متوقف";
    setStatus("تم إيقاف بيئة التشغيل", "توقفت بيئة Python");
    if (showMessage && wasRunning) appendOutput("تم إيقاف التنفيذ وإعادة ضبط بيئة Python.", "system");
  }

  function requestExample() {
    const snippet = `import asyncio\nfrom pyodide.http import pyfetch\n\nasync def get_data():\n    response = await pyfetch("https://api.github.com")\n    print("HTTP status:", response.status)\n    data = await response.json()\n    print(data.get("current_user_url", "Request completed"))\n\nawait get_data()\n`;
    const cursor = editor.getCursor();
    editor.replaceRange(snippet, cursor);
    editor.focus();
  }

  function installPackage() {
    pendingPackageResolve = true;
    elements.packageInput.value = "";
    elements.packageDialog.showModal();
    elements.packageInput.focus();
  }

  function startPackageInstall(packageName) {
    const name = packageName.trim();
    if (!name) return;
    if (!worker) createWorker();
    running = true;
    elements.runButton.disabled = true;
    elements.stopButton.disabled = false;
    elements.consoleState.textContent = "تثبيت";
    appendOutput(`جارٍ تثبيت الحزمة: ${name}`, "system");
    worker.postMessage({ type: "install-package", name });
    timeoutHandle = window.setTimeout(() => {
      if (running) {
        appendOutput("انتهت مهلة تثبيت الحزمة.", "stderr");
        stopCode(false);
      }
    }, 90000);
  }

  function toggleTheme() {
    themeIsLight = !themeIsLight;
    document.documentElement.style.setProperty("--bg", themeIsLight ? "#e8e8eb" : "#0c0c0d");
    document.documentElement.style.setProperty("--panel", themeIsLight ? "#f5f5f6" : "#121214");
    document.documentElement.style.setProperty("--text", themeIsLight ? "#19191c" : "#ededee");
    document.body.classList.toggle("light-mode", themeIsLight);
    appendOutput(themeIsLight ? "تم تفعيل السمة الفاتحة جزئياً." : "تمت استعادة السمة الداكنة.", "system");
  }

  function bindEvents() {
    $("newFileButton").addEventListener("click", createFile);
    $("importFileButton").addEventListener("click", () => elements.fileInput.click());
    $("importFolderButton").addEventListener("click", () => elements.folderInput.click());
    elements.fileInput.addEventListener("change", async (event) => {
      await importOneFile(event.target.files && event.target.files[0]);
      event.target.value = "";
    });
    elements.folderInput.addEventListener("change", async (event) => {
      await importFolder(event.target.files);
      event.target.value = "";
    });
    $("saveButton").addEventListener("click", saveCurrentFile);
    $("exportZipButton").addEventListener("click", exportProjectZip);
    $("encryptButton").addEventListener("click", encryptCurrentFile);
    $("requestExampleButton").addEventListener("click", requestExample);
    $("installPackageButton").addEventListener("click", installPackage);
    $("runButton").addEventListener("click", runCode);
    $("stopButton").addEventListener("click", () => stopCode(true));
    $("clearConsoleButton").addEventListener("click", clearConsole);
    $("copyConsoleButton").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(elements.consoleOutput.innerText);
        appendOutput("تم نسخ الإخراج.", "success");
      } catch {
        appendOutput("لم يسمح المتصفح بالنسخ. حدد النص وانسخه يدوياً.", "stderr");
      }
    });
    $("themeButton").addEventListener("click", toggleTheme);

    elements.secretCancel.addEventListener("click", () => finishSecret(null));
    elements.secretForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const password = elements.secretInput.value;
      if (password.length < 8) {
        elements.secretError.textContent = "كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.";
        return;
      }
      if (!elements.secretConfirmWrap.hidden && password !== elements.secretConfirmInput.value) {
        elements.secretError.textContent = "كلمتا المرور غير متطابقتين.";
        return;
      }
      finishSecret(password);
    });
    elements.secretDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finishSecret(null);
    });

    $("packageCancel").addEventListener("click", () => elements.packageDialog.close());
    elements.packageForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = elements.packageInput.value;
      elements.packageDialog.close();
      pendingPackageResolve = false;
      startPackageInstall(name);
    });
    elements.packageDialog.addEventListener("cancel", () => { pendingPackageResolve = false; });

    window.addEventListener("beforeunload", () => {
      if (editor) files[activePath] = editor.getValue();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, activePath, files })); } catch { /* storage quota is handled on the next save */ }
    });

    document.addEventListener("keydown", (event) => {
      const isMac = navigator.platform.toUpperCase().includes("MAC");
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveCurrentFile();
      }
      if (mod && event.key === "Enter") {
        event.preventDefault();
        runCode();
      }
    });
  }

  function initialize() {
    loadWorkspace();
    editor = CodeMirror.fromTextArea($("codeEditor"), {
      mode: "python",
      theme: "material-darker",
      lineNumbers: true,
      matchBrackets: true,
      styleActiveLine: true,
      indentUnit: 4,
      tabSize: 4,
      indentWithTabs: false,
      lineWrapping: false,
      autofocus: true,
      extraKeys: {
        Tab(cm) {
          if (cm.somethingSelected()) cm.indentSelection("add");
          else cm.replaceSelection("    ", "end");
        },
        "Ctrl-Enter": runCode,
        "Cmd-Enter": runCode
      }
    });
    editor.setValue(files[activePath] || "");
    editor.on("change", () => {
      files[activePath] = editor.getValue();
      setDirty(true);
      scheduleSave();
    });
    editor.on("cursorActivity", () => {
      const cursor = editor.getCursor();
      elements.cursorPosition.textContent = `سطر ${cursor.line + 1}، عمود ${cursor.ch + 1}`;
    });
    elements.activeFileName.textContent = activePath;
    renderFileList();
    bindEvents();
    editor.refresh();
    setStatus("المحرر جاهز", "جاهز — شغّل كود Python للبدء");
    appendOutput("تم تحميل واجهة NOX. سيتم تحميل Python WebAssembly عند أول تشغيل.", "system");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();
