
"use strict";

// NOX Python Studio — Pyodide Worker
const PYODIDE_VERSION = "0.29.5";
const PYODIDE_CDN =
  `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

const INPUT_HEADER_BYTES = 12;
const INPUT_STATE_EMPTY = 0;
const INPUT_STATE_READY = 1;
const INPUT_STATE_EOF = 2;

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
          "تعذر العثور على loadPyodide بعد تحميل pyodide.js."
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

      pyodide.runPython(
        "import sys, encodings, codecs; sys.version"
      );

      const version = pyodide.runPython(
        "import sys; sys.version.split()[0]"
      );

      send("ready", {
        version,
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

function createStdinReader(sharedBuffer, requestId) {
  if (
    typeof SharedArrayBuffer === "undefined" ||
    !(sharedBuffer instanceof SharedArrayBuffer)
  ) {
    return null;
  }

  const control = new Int32Array(
    sharedBuffer,
    0,
    3
  );

  const inputBytes = new Uint8Array(
    sharedBuffer,
    INPUT_HEADER_BYTES
  );

  let requestSent = false;

  return {
    isatty: true,

    read(target) {
      while (true) {
        const state = Atomics.load(control, 0);

        if (state === INPUT_STATE_EOF) {
          return 0;
        }

        if (state === INPUT_STATE_READY) {
          const length = Atomics.load(control, 1);
          const offset = Atomics.load(control, 2);

          const count = Math.min(
            target.length,
            Math.max(0, length - offset)
          );

          if (count > 0) {
            target.set(
              inputBytes.subarray(
                offset,
                offset + count
              ),
              0
            );
          }

          const nextOffset = offset + count;

          if (nextOffset >= length) {
            Atomics.store(control, 1, 0);
            Atomics.store(control, 2, 0);
            Atomics.store(
              control,
              0,
              INPUT_STATE_EMPTY
            );

            requestSent = false;
          } else {
            Atomics.store(control, 2, nextOffset);
          }

          return count;
        }

        if (!requestSent) {
          requestSent = true;

          send("input_request", {
            requestId
          });
        }

        Atomics.wait(
          control,
          0,
          INPUT_STATE_EMPTY
        );
      }
    }
  };
}

function getVirtualFilename(filename) {
  const name = String(filename || "main.py")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    .replace(/[\u0000-\u001f]/g, "_");

  return `/home/pyodide/${name || "main.py"}`;
}

async function runCode(
  code,
  requestId,
  filename,
  inputBuffer
) {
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

    await engine.loadPackagesFromImports(code);

    // تجهيز اسم الملف ومساره داخل بيئة Python
    const scriptPath = getVirtualFilename(filename);

    engine.globals.set("__file__", scriptPath);
    engine.globals.set("__nox_source__", code);

    engine.runPython(`
import os as __nox_os

__nox_os.makedirs(
    __nox_os.path.dirname(__file__),
    exist_ok=True
)

with open(__file__, "w", encoding="utf-8") as __nox_file:
    __nox_file.write(__nox_source__)

del __nox_os, __nox_file, __nox_source__
`);

    // إعداد input()
    const stdinReader = createStdinReader(
      inputBuffer,
      requestId
    );

    if (stdinReader) {
      engine.setStdin(stdinReader);
    } else {
      engine.setStdin({ error: true });

      send("input_unavailable", {
        requestId
      });
    }

    send("running", {
      requestId
    });

    await engine.runPythonAsync(code);

    send("finished", {
      requestId
    });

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
      data.requestId ?? 0,
      data.filename || "main.py",
      data.inputBuffer || null
    );
  }
};
