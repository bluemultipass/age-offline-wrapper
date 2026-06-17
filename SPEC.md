# Spec — Local Passphrase File Encryptor (age / typage, single HTML file)

## 1. Goal & threat model

A single, self-contained HTML file that a user double-clicks (opened via `file://`) to
encrypt or decrypt **one file at a time with a passphrase**, using the `age` format via the
typage library. No install, no terminal, no local server, no code signing, no network.

**Threat model (state it in the UI/README so expectations are honest):** this is a
convenience tool for things like emailing a file to someone who has the passphrase. It is
*not* hardened against a compromised machine (OS malware/keyloggers), a tampered copy of the
HTML file, or a malicious browser extension that has file-URL access. Those are out of scope
and no in-browser code can defend against them. What it *does* guarantee: bytes never leave
the machine, and output is a standard `.age` file.

## 2. Non-goals (scope discipline)

- No public-key / recipient / keypair mode. Passphrase only.
- No folders or multi-file input. Single file; if the user wants a folder, they zip it first.
- No hosting, PWA, installer, or auto-update.
- No network calls of any kind (enforced by CSP, see §8).
- No streaming in v1 — whole file is processed in memory, bounded by a size cap (§7).

## 3. Architecture

One HTML file containing three inlined parts, assembled at build time (§9):

1. **UI layer** — inline CSS + a small main-thread script. Handles file selection,
   passphrase entry, validation, progress display, and triggering the download. It does
   **not** contain typage and does **not** run any crypto.
2. **Worker source** — a single JS string baked into the HTML, containing the *entire
   typage bundle* followed by the worker message-handling glue. All crypto (including the
   slow scrypt key derivation) runs here, off the main thread.
3. **Glue** — main thread spins up the worker from that string via a Blob URL.

Rationale: a `toString()`/Blob worker runs in its own global with no access to the page's
scope, so typage cannot be shared from the page — it must be inlined *into the worker
source*. Doing all crypto in the worker keeps scrypt off the UI thread (the reason for the
worker) and means the main thread needs no crypto library at all.

### Data flow

```
[main] read file -> ArrayBuffer
[main] new Worker(blob URL)                // typage is inside the worker string
[main] worker.postMessage({op, passphrase, data}, [data])   // transfer the buffer (no copy)
[worker] typage encrypt/decrypt (scrypt here)
[worker] postMessage({type:'progress', ...}) (0..n)
[worker] postMessage({type:'done', data}, [data])           // transfer result back
[main] new Blob([result]) -> object URL -> <a download> click
[main] worker.terminate()                  // drop worker heap (best-effort secret hygiene)
```

### Worker lifecycle

Create a fresh worker per operation and `terminate()` it on completion or error. Re-parsing
the inlined typage bundle each time is cheap relative to scrypt, and terminating tears down
the heap holding the passphrase and plaintext at once — a coarse but real hygiene win that JS
can't otherwise guarantee.

## 4. typage integration

Use the **pre-bundled** typage build that exposes `age` as a global variable, not the
ES-module npm form (ES modules don't load over `file://` and don't fit a classic worker).
Pin the version and record its SHA-256 in the repo.

Passphrase API (input/output are `Uint8Array`):

```js
// encrypt
const enc = new age.Encrypter();
enc.setPassphrase(passphrase);
const ciphertext = await enc.encrypt(plaintextBytes);

// decrypt
const dec = new age.Decrypter();
dec.addPassphrase(passphrase);
const plaintext = await dec.decrypt(ciphertextBytes);
```

Output is binary `.age` by default. (typage also supports ASCII armor; out of scope for v1.)

### Worker glue (skeleton — appended after the inlined typage bundle)

```js
self.onmessage = async (e) => {
  const { op, passphrase, data } = e.data;
  try {
    const bytes = new Uint8Array(data);
    let out;
    if (op === 'encrypt') {
      const enc = new age.Encrypter();
      enc.setPassphrase(passphrase);
      out = await enc.encrypt(bytes);          // scrypt runs here
    } else {
      const dec = new age.Decrypter();
      dec.addPassphrase(passphrase);
      out = await dec.decrypt(bytes);
    }
    const buf = out.buffer;
    self.postMessage({ type: 'done', data: buf }, [buf]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
```

### Message contract

- main -> worker: `{ op: 'encrypt' | 'decrypt', passphrase: string, data: ArrayBuffer }`
  (transfer `data`).
- worker -> main: `{ type: 'progress', stage: string, pct?: number }`,
  then `{ type: 'done', data: ArrayBuffer }` (transfer) **or** `{ type: 'error', message: string }`.

## 5. UI behavior

Single screen.

- **File input:** drag-and-drop zone plus a "Choose file" button.
- **Mode:** auto-select based on extension — `.age` -> Decrypt, otherwise Encrypt — with a
  visible toggle so the user can override.
- **Passphrase:** masked field with a show/hide toggle.
- **Encrypt only — confirm passphrase:** a second masked field. The Encrypt button stays
  disabled until both match. This is the single most important safety control: a passphrase
  is unrecoverable, so a silent typo on encryption means permanent, undetectable data loss.
- **Optional:** a non-blocking passphrase-strength hint. Do not enforce.
- **Action button:** disabled until (file present) AND (passphrase present) AND (on encrypt,
  confirm matches).
- **Progress:** spinner with a stage label ("Deriving key…", "Encrypting…"). If typage
  exposes scrypt progress, drive a bar from it; otherwise leave it indeterminate (see §10).
- **Result:** auto-trigger a download. Naming: encrypt -> `<originalname>.age`; decrypt ->
  strip a trailing `.age` (`notes.txt.age` -> `notes.txt`; bare `secret.age` -> `secret`).
- **Original file is never modified.** The app only reads the input and produces a new
  download, so there is no destructive path. State this as a guarantee.

### Error handling (friendly, not raw)

- Wrong passphrase / not an age file (the common decrypt failure): "Couldn't decrypt — the
  passphrase is incorrect, or this isn't an age file." Do not surface the raw exception.
- Over size cap: "This file is larger than the N MB limit this tool supports."
- Worker construction failure: a clear message plus a hint to try a current Chrome/Firefox.

## 6. Output format

Standard `age` passphrase-encrypted (scrypt) files. They remain decryptable by the official
`age`/`rage` CLIs and any other age implementation with the same passphrase — no custom
container, no lock-in. The recipient can use this same tool or any age tool.

## 7. Size cap

Everything is held in memory (input bytes + result bytes + library overhead ≈ 2–3× the file
size transiently), so the cap is a memory constraint, not a policy. Default to a
conservative limit (suggest **100 MB**) so it stays safe on low-end laptops/phones; make it a
single constant that's easy to change. Reject oversized files before reading them, with the
message in §5. (Streaming via typage's ReadableStream API could relax this later; deferred.)

## 8. Security properties & residual risk

- **No network:** add a strict meta CSP so even a bug can't exfiltrate. Meta CSP applies
  under `file://`. Target roughly:
  `default-src 'none'; script-src 'self' 'unsafe-inline' blob:; worker-src blob:; img-src 'self' data:; style-src 'unsafe-inline'; connect-src 'none'`
  (tune to what the page actually needs; `connect-src 'none'` is the key line — no fetch/XHR/WebSocket anywhere).
- **Best-effort secret hygiene:** terminate the worker after each op (drops its heap);
  overwrite passphrase variables after use. Note honestly that JS cannot truly zeroize
  memory (immutable strings, opaque GC) — this is best-effort, not a guarantee.
- **Integrity of the file itself:** publish a SHA-256 of the released HTML so a careful user
  can verify they got an unmodified copy. This is the main defense available against a
  tampered download; a single HTML file is also easier to inspect than a binary.
- **Out of scope (cannot be mitigated in-app):** OS malware/keyloggers; a browser profile
  running an extension that has file-URL access; a backdoored copy of the file.
- **No recovery:** make "if you lose the passphrase, the data is gone — there is no reset"
  explicit in the UI.

## 9. Build & repo layout

A build step assembles the single HTML — even though the output is one static file, the
inputs are kept separate for sanity (inlining a whole library by hand is unmaintainable).

```
/src
  index.template.html     # markup + CSS + UI script, with a {{WORKER_SRC}} placeholder
  app.js                  # main-thread UI logic (inlined into the template)
  worker-glue.js          # the §4 worker handler
/vendor
  age.js                  # pinned typage global bundle (+ recorded SHA-256)
build.js                  # reads vendor/age.js + worker-glue.js -> WORKER_SRC string;
                          # injects app.js and WORKER_SRC into the template;
                          # writes dist/age-tool.html
/dist
  age-tool.html           # the shippable single file
```

`build.js` responsibilities: concatenate `vendor/age.js` + `worker-glue.js` into one string,
JSON-stringify or template-escape it safely into `{{WORKER_SRC}}`, inline `app.js`, emit
`dist/age-tool.html`, and print its SHA-256.

## 10. GitHub Actions / distribution

No compile matrix is needed — the artifact is one platform-independent HTML file. On a
tagged release: run `node build.js`, attach `dist/age-tool.html` to the GitHub Release, and
publish its SHA-256 in the release notes so users can verify integrity. That's the whole
pipeline; the cross-platform packaging/signing problem disappears because there's no binary.

## 11. Open items to verify before/while building

- **Confirm the inlined typage global bundle runs inside a classic Blob worker on `file://`
  end-to-end** (you confirmed a bare blob worker; re-confirm with the real, larger typage
  payload — should hold, but verify, since the failure mode would be silent).
- **Does typage expose scrypt progress?** If yes, wire it to the progress bar; if not, use an
  indeterminate spinner with stage labels.
- **Is typage's scrypt already cooperatively yielding?** Mostly moot now that it runs in a
  worker (the main thread stays responsive regardless), but it affects whether you can show
  smooth in-worker progress.
- **Pick the exact size cap** after testing encrypt/decrypt timing and memory on a low-end
  device with a passphrase (scrypt is the slow part).
- **Decrypt naming edge cases:** decide behavior when the decrypted name collides or when the
  input wasn't named `*.age`.