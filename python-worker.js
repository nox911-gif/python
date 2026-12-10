"use strict";

// NOX Python Studio worker
const PYODIDE_VERSION = "0.29.5";
const PYODIDE_CDN =
  `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

let pyodide = null;
let initPromise = null;
let isRunning = false;

function send(type, data = {}) {
  self.postMessage({ type, ...data });
}

function errorText(error) {
  if (error?.stack) return String(error.stack);
  if (error?.message) return String(error.message);
  return String(error);
}

async function initialize() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      send("progress", {
        message: `تحميل مكتبة Pyodide ${PYODIDE_VERSION}...`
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
        message: "تحميل ملفات Python الأساسية..."
      });

      pyodide = await loadPyodide({
        indexURL: PYODIDE_CDN,
        fullStdLib: true,

        stdout: text => {
          send("stdout", { text: String(text) });
        },

        stderr: text => {
          send("stderr", { text: String(text) });
        }
      });

      // اختبار سلامة مكتبات Python الأساسية
      pyodide.runPython(`
import sys
import encodings
import codecs

assert sys.version_info.major == 3
      `);

      const version = pyodide.runPython(
        "import sys; sys.version.split()[0]"
      );

      send("ready", { version });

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
  if (isRunning) {
    send("error", {
      scope: "run",
      requestId,
      message: "هناك عملية Python أخرى قيد التنفيذ."
    });
    return;
  }

  isRunning = true;

  try {
    const engine = await initialize();

    send("progress", {
      message: "فحص المكتبات المطلوبة...",
      requestId
    });

    // تحميل المكتبات المدعومة المطلوبة بواسطة import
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
    isRunning = false;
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
      String(data.code || ""),
      data.requestId || 0
    );
  }
};
