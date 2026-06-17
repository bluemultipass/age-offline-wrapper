const MAX_BYTES = 100 * 1024 * 1024;

let currentFile = null;

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const fileNameEl = document.getElementById('file-name');
const modeEncryptBtn = document.getElementById('mode-encrypt');
const modeDecryptBtn = document.getElementById('mode-decrypt');
const passphraseEl = document.getElementById('passphrase');
const confirmEl = document.getElementById('confirm');
const confirmRow = document.getElementById('confirm-row');
const togglePass = document.getElementById('toggle-pass');
const toggleConfirm = document.getElementById('toggle-confirm');
const strengthEl = document.getElementById('strength');
const actionBtn = document.getElementById('action-btn');
const progressEl = document.getElementById('progress');
const stageEl = document.getElementById('stage');
const statusEl = document.getElementById('status');

let mode = 'encrypt';

function setMode(m) {
  mode = m;
  modeEncryptBtn.classList.toggle('active', m === 'encrypt');
  modeEncryptBtn.setAttribute('aria-pressed', String(m === 'encrypt'));
  modeDecryptBtn.classList.toggle('active', m === 'decrypt');
  modeDecryptBtn.setAttribute('aria-pressed', String(m === 'decrypt'));
  confirmRow.hidden = (m === 'decrypt');
  actionBtn.textContent = m === 'encrypt' ? 'Encrypt' : 'Decrypt';
  updateButton();
}

function detectMode(name) {
  return name.toLowerCase().endsWith('.age') ? 'decrypt' : 'encrypt';
}

function setFile(file) {
  if (file.size > MAX_BYTES) {
    showError('This file is larger than the 100 MB limit this tool supports.');
    return;
  }
  currentFile = file;
  fileNameEl.textContent = file.name;
  fileNameEl.classList.add('visible');
  setMode(detectMode(file.name));
  clearStatus();
  updateButton();
}

function updateButton() {
  const hasFile = currentFile !== null;
  const hasPass = passphraseEl.value.length > 0;
  const confirmOk = mode === 'decrypt' || passphraseEl.value === confirmEl.value;
  actionBtn.disabled = !(hasFile && hasPass && confirmOk);
}

function showError(msg) {
  statusEl.textContent = msg;
  statusEl.className = 'status error';
}

function showSuccess(msg) {
  statusEl.textContent = msg;
  statusEl.className = 'status success';
}

function clearStatus() {
  statusEl.textContent = '';
  statusEl.className = 'status';
}

function setProgress(visible, stage) {
  progressEl.hidden = !visible;
  if (stage !== undefined) stageEl.textContent = stage;
  if (visible) {
    actionBtn.disabled = true;
  } else {
    updateButton();
  }
}

function checkStrength(p) {
  if (!p) return '';
  if (p.length < 8) return 'weak';
  if (p.length < 14 || !/[0-9]/.test(p) || !/[^a-zA-Z0-9]/.test(p)) return 'fair';
  return 'strong';
}

// Drop zone
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const f = e.dataTransfer.files[0];
  if (f) setFile(f);
});
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) setFile(fileInput.files[0]);
});

// Mode
modeEncryptBtn.addEventListener('click', () => setMode('encrypt'));
modeDecryptBtn.addEventListener('click', () => setMode('decrypt'));

// Passphrase
passphraseEl.addEventListener('input', () => {
  const s = checkStrength(passphraseEl.value);
  strengthEl.textContent = s ? 'Strength: ' + s : '';
  strengthEl.className = 'strength ' + s;
  updateButton();
});
confirmEl.addEventListener('input', updateButton);

togglePass.addEventListener('click', () => {
  const next = passphraseEl.type === 'password' ? 'text' : 'password';
  passphraseEl.type = next;
  togglePass.textContent = next === 'password' ? 'Show' : 'Hide';
});
toggleConfirm.addEventListener('click', () => {
  const next = confirmEl.type === 'password' ? 'text' : 'password';
  confirmEl.type = next;
  toggleConfirm.textContent = next === 'password' ? 'Show' : 'Hide';
});

// Action
actionBtn.addEventListener('click', async () => {
  if (!currentFile) return;
  clearStatus();
  setProgress(true, 'Reading file…');

  let data;
  try {
    data = await currentFile.arrayBuffer();
  } catch (err) {
    setProgress(false);
    showError('Could not read the file.');
    return;
  }

  let workerBlob;
  try {
    workerBlob = new Blob([WORKER_SRC], { type: 'application/javascript' });
  } catch (err) {
    setProgress(false);
    showError('Could not create worker. Try a current Chrome or Firefox.');
    return;
  }

  const workerUrl = URL.createObjectURL(workerBlob);
  let worker;
  try {
    worker = new Worker(workerUrl);
  } catch (err) {
    URL.revokeObjectURL(workerUrl);
    setProgress(false);
    showError('Could not start worker. Try a current Chrome or Firefox.');
    return;
  }
  URL.revokeObjectURL(workerUrl);

  const op = mode;
  const passphrase = passphraseEl.value;
  const origName = currentFile.name;

  worker.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      stageEl.textContent = msg.stage;
    } else if (msg.type === 'done') {
      worker.terminate();
      setProgress(false);
      let outName;
      if (op === 'encrypt') {
        outName = origName + '.age';
      } else {
        outName = origName.toLowerCase().endsWith('.age')
          ? origName.slice(0, -4)
          : origName;
        if (!outName) outName = 'decrypted';
      }
      const blob = new Blob([msg.data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showSuccess('Done! Downloading as “' + outName + '”.');
    } else if (msg.type === 'error') {
      worker.terminate();
      setProgress(false);
      if (op === 'decrypt') {
        showError("Couldn’t decrypt — the passphrase is incorrect, or this isn’t an age file.");
      } else {
        showError('Encryption failed: ' + msg.message);
      }
    }
  };

  worker.onerror = (e) => {
    worker.terminate();
    setProgress(false);
    showError('Worker error. Try a current Chrome or Firefox.');
  };

  worker.postMessage({ op, passphrase, data }, [data]);
  stageEl.textContent = 'Deriving key…';
});

setMode('encrypt');
