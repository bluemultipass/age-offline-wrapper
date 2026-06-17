self.onmessage = async (e) => {
  const { op, passphrase, data } = e.data;
  try {
    const bytes = new Uint8Array(data);
    let out;
    if (op === 'encrypt') {
      const enc = new age.Encrypter();
      enc.setPassphrase(passphrase);
      self.postMessage({ type: 'progress', stage: 'Deriving key…' });
      out = await enc.encrypt(bytes);
    } else {
      const dec = new age.Decrypter();
      dec.addPassphrase(passphrase);
      self.postMessage({ type: 'progress', stage: 'Decrypting…' });
      out = await dec.decrypt(bytes);
    }
    const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    self.postMessage({ type: 'done', data: buf }, [buf]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
