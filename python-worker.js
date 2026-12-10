
"use strict";

const VERSION = "0.27.7";
const CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;

let pyodide = null;
let initializing = null;
let running = false;

function send(type, extra = {}) {
  self.postMessage({ type, ...extra });
}

async function initialize() {
  if (pyodide) return pyodide;
  if (initializing) return initializing;

  initializing = (async () => {
    try {
      send("progress", {message:"تحميل مكتبة Pyodide..."});

      importScripts(CDN + "pyodide.js");

      send("progress", {message:"تهيئة بيئة Python..."});

      pyodide = await loadPyodide({
        indexURL: CDN,
        stdout: text => send("stdout", {text}),
        stderr: text => send("stderr", {text})
      });

      send("ready");
      return pyodide;
    } catch (error) {
      pyodide = null;
      throw error;
    } finally {
      initializing = null;
    }
  })();

  return initializing;
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await initialize();
    } catch (error) {
      send("error", {
        message:"فشل تحميل محرك Python: " + (error.message || String(error))
      });
    }
    return;
  }

  if (data.type === "run") {
    if (running) {
      send("error", {message:"هناك عملية أخرى قيد التنفيذ."});
      return;
    }

    running = true;

    try {
      const engine = await initialize();

      send("progress", {message:"فحص المكتبات المطلوبة..."});

      await engine.loadPackagesFromImports(data.code);

      send("running");

      await engine.runPythonAsync(data.code);

      send("finished");
    } catch (error) {
      send("error", {
        message:error.message || String(error)
      });
    } finally {
      running = false;
    }
  }
};
