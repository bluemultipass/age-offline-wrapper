#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = __dirname;

const ageLib  = fs.readFileSync(path.join(root, 'vendor', 'age.js'), 'utf8');
const glue    = fs.readFileSync(path.join(root, 'src', 'worker-glue.js'), 'utf8');
const appJs   = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');
const tmpl    = fs.readFileSync(path.join(root, 'src', 'index.template.html'), 'utf8');

// The worker runs vendor/age.js (sets global `age`) then the glue handler.
const workerSrc = ageLib + '\n' + glue;

const html = tmpl
  .replace('{{WORKER_SRC}}', JSON.stringify(workerSrc))
  .replace('{{APP_JS}}', appJs);

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const outPath = path.join(root, 'dist', 'age-tool.html');
fs.writeFileSync(outPath, html, 'utf8');

const sha256 = crypto.createHash('sha256').update(html, 'utf8').digest('hex');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built  dist/age-tool.html  (${kb} KB)`);
console.log(`SHA-256  ${sha256}`);
