/* NOX Python Studio worker — Python runs in a dedicated Web Worker. */
const PYODIDE_VERSION = "0.29.5";
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
let pyodidePromise = null;

function send(type, payload = {}) {
  self.postMessage({ type, ...payload });
}

async function getRuntime() {
  if (!pyodidePromise) {
    try {
      importScripts(`${PYODIDE_BASE}pyodide.js`);
      pyodidePromise = loadPyodide({ indexURL: PYODIDE_BASE }).then((runtime) => {
        runtime.setStdout({ batched: (text) => send("stdout", { text }) });
        runtime.setStderr({ batched: (text) => send("stderr", { text }) });
        runtime.FS.mkdirTree("/workspace");
        runtime.runPython("import os, sys\nos.chdir('/workspace')\nif '/workspace' not in sys.path: sys.path.insert(0, '/workspace')");
        send("ready", { version: PYODIDE_VERSION });
        return runtime;
      }).catch((error) => {
        pyodidePromise = null;
        throw error;
      });
    } catch (error) {
      pyodidePromise = null;
      throw error;
    }
  }
  return pyodidePromise;
}

function safeRelativePath(path) {
  const normalized = String(path || "untitled.py").replace(/\\/g, "/");
  const parts = normalized.split("/").filter((part) => part && part !== "." && part !== "..");
  return parts.join("/") || "untitled.py";
}

async function syncFiles(runtime, files) {
  runtime.FS.mkdirTree("/workspace");
  for (const file of files || []) {
    const relative = safeRelativePath(file.path);
    const absolute = `/workspace/${relative}`;
    const parent = absolute.slice(0, absolute.lastIndexOf("/"));
    runtime.FS.mkdirTree(parent);
    runtime.FS.writeFile(absolute, String(file.content ?? ""));
  }
}

self.onmessage = async (event) => {
  const message = event.data || {};
  if (message.type === "run") {
    try {
      const runtime = await getRuntime();
      await syncFiles(runtime, message.files);
      const filename = safeRelativePath(message.filename || "main.py");
      runtime.globals.set("__nox_filename__", filename);
      runtime.runPython("import os, sys\nos.chdir('/workspace')\nsys.argv = ['/workspace/' + __nox_filename__]\n__file__ = '/workspace/' + __nox_filename__");
      send("run-started", { filename });
      const result = await runtime.runPythonAsync(String(message.code || ""));
      if (result !== undefined && result !== null) {
        let printable;
        try {
          printable = result.toString();
        } catch {
          printable = String(result);
        }
        if (printable && printable !== "None") send("result", { text: printable });
        if (result && typeof result.destroy === "function") result.destroy();
      }
      send("done");
    } catch (error) {
      send("error", { message: error && error.message ? error.message : String(error) });
      send("done");
    }
    return;
  }

  if (message.type === "install-package") {
    try {
      const runtime = await getRuntime();
      await runtime.loadPackage("micropip");
      const micropip = runtime.pyimport("micropip");
      try {
        await micropip.install(String(message.name || ""));
      } finally {
        micropip.destroy();
      }
      send("package-installed", { name: String(message.name || "") });
    } catch (error) {
      send("error", { message: error && error.message ? error.message : String(error) });
      send("done");
    }
  }
};
