# NOX Python Studio

A static Arabic-first Python editor that runs Python in the browser using Pyodide WebAssembly.

## Features

- CodeMirror Python editor with line numbers, bracket matching and indentation.
- Run Python in a dedicated Web Worker so ordinary long-running code does not freeze the editor UI.
- Import a Python/text file or an entire folder.
- Autosave workspace in the current browser's local storage.
- Download the active file or export the entire workspace as ZIP.
- Encrypt the active file as `.noxenc` using AES-256-GCM with a PBKDF2-SHA256 derived key.
- Import a `.noxenc` file and decrypt it with its password.
- Install compatible Python packages through `micropip`.
- HTTP requests through `pyodide.http.pyfetch` (subject to browser CORS rules).

## Run locally

Because Web Workers and browser security APIs behave differently on `file://`, use a static web server for local preview. For example, with Python installed:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

The deployed site itself runs directly at its GitHub Pages or Vercel HTTPS URL; it does not need a backend server or a localhost service for visitors.

## Deploy to GitHub Pages

1. Create a GitHub repository.
2. Upload the contents of this folder to the repository root (make sure `index.html` is at the root).
3. Open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and `/ (root)`, then save.

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. In Vercel, import that repository.
3. Select **Other** as the framework preset if prompted.
4. Leave the build command empty and use the repository root as the output/root directory.
5. Deploy.

No environment variables or server functions are required.

## Important browser limits

This is not a native desktop Python interpreter. Python runs in a WebAssembly sandbox inside the browser. It cannot launch Windows `.exe` files, access arbitrary files on the computer, open raw TCP/UDP sockets, or control the operating system. Files are read through the browser's file picker and saved by downloading them. HTTP/HTTPS requests made with `pyfetch` are subject to CORS rules; an API that blocks browser origins may reject the request. Only packages built for Pyodide/WebAssembly can be installed.

The first run downloads the pinned Pyodide runtime from its CDN and therefore requires internet access. The project itself is static and does not send editor contents to a server by design; autosaved workspace data is stored in this browser's local storage.

## Shortcuts

- `Ctrl + S`: Download the current file.
- `Ctrl + Enter`: Run the current file.
