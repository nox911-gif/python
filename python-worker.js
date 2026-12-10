
"use strict";

// NOX Python Studio — Pyodide worker
const PYODIDE_VERSION = "0.29.5";
const PYODIDE_CDN = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

let pyodide = null;
let initPromise = null;
let running = false;

function send(type, data = {}) {
  self.postMessage({ type, ...data });
}

function errorText(error) {
  if (error && typeof error === "object") {
    return String(error.stack || error.message || error);
  }
  return String(error);
}

async function initialize() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      send("progress", {
        message: `تحميل Pyodide ${PYODIDE_VERSION}...`
      });

      if (typeof loadPyodide !== "function") {
        importScripts(PYODIDE_CDN + "pyodide.js");
      }

      if (typeof loadPyodide !== "function") {
        throw new Error(
          "لم يتم العثور على loadPyodide بعد تحميل pyodide.js"
        );
      }

      send("progress", {
        message: "تحميل بيئة Python الأساسية..."
      });

      pyodide = await loadPyodide({
        indexURL: PYODIDE_CDN,

        stdout: value => {
          send("stdout", { text: String(value) });
        },

        stderr: value => {
          send("stderr", { text: String(value) });
        }
      });

      // اختبار سلامة مكتبات Python الأساسية
      pyodide.runPython(
        "import sys, encodings, codecs; sys.version"
      );

      const pythonVersion = pyodide.runPython(
        "import sys; sys.version.split()[0]"
      );

      send("ready", {
        version: pythonVersion,
        pyodideVersion: PYODIDE_VERSION
      });

      return pyodide;

    } catch (error) {
      pyodide = null;
      throw error;

    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

async function runCode(code, requestId) {
  if (running) {
    send("error", {
      scope: "run",
      requestId,
      message: "هناك عملية Python أخرى قيد التنفيذ."
    });
    return;
  }

  running = true;

  try {
    const engine = await initialize();

    send("progress", {
      message: "فحص وتحميل المكتبات المدعومة...",
      requestId
    });

    // تحميل المكتبات المتوافقة المتاحة في Pyodide
    await engine.loadPackagesFromImports(code);

    send("running", { requestId });

    await engine.runPythonAsync(code);

    send("finished", { requestId });

  } catch (error) {
    send("error", {
      scope: pyodide ? "run" : "init",
      requestId,
      message: errorText(error)
    });

  } finally {
    running = false;
  }
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await initialize();

    } catch (error) {
      send("error", {
        scope: "init",
        message: errorText(error),
        version: PYODIDE_VERSION,
        cdn: PYODIDE_CDN
      });
    }

    return;
  }

  if (data.type === "run") {
    await runCode(
      String(data.code ?? ""),
      data.requestId ?? 0
    );
  }
};
