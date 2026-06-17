# age encryptor

A single, self-contained HTML file for encrypting and decrypting files with a passphrase using the [age](https://age-encryption.org/) format. No install, no server, no network — open it with any modern browser.

## Usage

Download `dist/age-tool.html` and open it directly in your browser (`file://`). No dependencies, no setup.

- **Encrypt:** drop a file, enter and confirm a passphrase, click Encrypt. You'll get `<filename>.age`.
- **Decrypt:** drop a `.age` file, enter the passphrase, click Decrypt. You'll get the original file back.

Output is a standard age file, decryptable by the official `age`/`rage` CLIs or any other age implementation with the same passphrase.

## Threat model

This tool guarantees that bytes never leave your machine and that output is a standard `.age` file.

It does **not** protect against a compromised OS (keyloggers, malware), a tampered copy of the HTML file, or a browser extension with `file://` access. Those are out of scope for any in-browser tool.

**If you lose the passphrase, the encrypted data is gone permanently. There is no reset.**

## Building

Requires Node.js (no npm dependencies).

```sh
node build.js
# → dist/age-tool.html
# → SHA-256: <hash>
```

Verify the output against the SHA-256 printed at build time before distributing.

## Project layout

```
vendor/age.js              typage 0.3.0 pre-bundled global build
src/index.template.html    markup + CSS, with {{WORKER_SRC}} and {{APP_JS}} placeholders
src/app.js                 main-thread UI logic
src/worker-glue.js         crypto worker (runs inside a Blob worker, off the main thread)
build.js                   assembles dist/age-tool.html and prints SHA-256
dist/age-tool.html         shippable single file
```

## Size limit

Files over 100 MB are rejected. The entire file is held in memory during processing (input + output ≈ 2–3× the file size). For large archives, zip first and encrypt the zip.
