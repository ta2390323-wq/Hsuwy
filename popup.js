// popup.js

const startBtn = document.getElementById('startBtn');
const clearBtn = document.getElementById('clearBtn');
const numberList = document.getElementById('numberList');

const base32Input = document.getElementById('base32Input');
const pasteGenBtn = document.getElementById('pasteGenBtn');
const otpDisplay = document.getElementById('otpDisplay');
const fbIdDiv = document.getElementById('fbId');

// Load saved numbers from storage
chrome.storage.local.get(['numbers'], function(result) {
  if(result.numbers) {
    numberList.value = result.numbers.join('\n');
  }
});

// Save numbers to storage
function saveNumbers() {
  const numbers = numberList.value.split('\n').map(n => n.trim()).filter(n => n !== '');
  chrome.storage.local.set({numbers: numbers});
}
numberList.addEventListener('input', saveNumbers);

// Start button: send numbers to active tab (content script)
startBtn.addEventListener('click', () => {
  chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
    const numbers = numberList.value.split('\n').map(n => n.trim()).filter(n => n !== '');
    if(numbers.length === 0) return;
    chrome.tabs.sendMessage(tabs[0].id, {action: "insertNumber", numbers: numbers}, (resp) => {
      // optional feedback
    });
  });
});

// Clear button
clearBtn.addEventListener('click', () => {
  numberList.value = '';
  chrome.storage.local.set({numbers: []});
});

// --- Clipboard paste + generate OTP ---
pasteGenBtn.addEventListener('click', async () => {
  try {
    // read clipboard and paste into base32Input (best-effort)
    const text = await navigator.clipboard.readText().catch(()=>"");
    if(text && text.trim().length > 0) {
      base32Input.value = text.trim();
    }
  } catch (e) {
    // ignore if permission not granted
  }

  const secret = base32Input.value.trim();
  if(!secret) {
    otpDisplay.textContent = 'No secret';
    return;
  }
  otpDisplay.textContent = 'Generating...';
  try {
    const otp = await generateTOTP(secret);
    otpDisplay.textContent = otp;
  } catch (e) {
    otpDisplay.textContent = 'Err';
    console.error(e);
  }
});

// Click OTP to copy
otpDisplay.addEventListener('click', async () => {
  const code = otpDisplay.textContent.trim();
  if(!code || code === '—' || code === 'Generating...' || code === 'No secret' || code === 'Err') return;
  try {
    await navigator.clipboard.writeText(code);
    // quick visual feedback
    const prev = otpDisplay.textContent;
    otpDisplay.textContent = 'COPIED';
    setTimeout(()=> { otpDisplay.textContent = prev; }, 900);
  } catch (e) {
    console.error('copy failed', e);
  }
});

// Click FB ID to copy
fbIdDiv.addEventListener('click', async () => {
  const txt = fbIdDiv.textContent || '';
  const m = txt.match(/Facebook ID\s*:\s*(\d+)/);
  if(m) {
    try {
      await navigator.clipboard.writeText(m[1]);
      const prev = fbIdDiv.textContent;
      fbIdDiv.textContent = 'ID COPIED';
      setTimeout(()=> { fbIdDiv.textContent = prev; }, 900);
    } catch(e){
      console.error(e);
    }
  }
});

// On popup load, ask content script for facebook id
function requestFbId() {
  chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
    if(!tabs || tabs.length === 0) return;
    chrome.tabs.sendMessage(tabs[0].id, {action: "getFbId"}, (response) => {
      if(response && response.facebookId) {
        fbIdDiv.textContent = `Facebook ID : ${response.facebookId}`;
      } else {
        fbIdDiv.textContent = 'Facebook ID : —';
      }
    });
  });
}
requestFbId();

// ------------------ TOTP Implementation (Base32 decode, HMAC-SHA1 using SubtleCrypto) ------------------

// Base32 decode (RFC4648) -> Uint8Array
function base32toBytes(base32) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xFF);
    }
  }
  return new Uint8Array(bytes);
}

// Convert counter (number) to 8-byte big-endian buffer
function counterToBuffer(counter) {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  // high 32 bits
  const high = Math.floor(counter / Math.pow(2,32));
  const low = counter >>> 0;
  view.setUint32(0, high);
  view.setUint32(4, low);
  return new Uint8Array(buf);
}

// HMAC-SHA1 via SubtleCrypto
async function hmacSha1(keyBytes, dataBytes) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: { name: 'SHA-1' } },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataBytes);
  return new Uint8Array(sig);
}

// Generate TOTP (6 digits, 30s step)
async function generateTOTP(base32secret, timeStep = 30, digits = 6) {
  const key = base32toBytes(base32secret);
  if(!key || key.length === 0) throw new Error('Invalid Base32 secret');

  const epoch = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epoch / timeStep);
  const counterBuf = counterToBuffer(counter);

  const hmac = await hmacSha1(key, counterBuf);
  // dynamic truncation
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) |
               ((hmac[offset + 1] & 0xff) << 16) |
               ((hmac[offset + 2] & 0xff) << 8) |
               (hmac[offset + 3] & 0xff);
  const otp = (code % Math.pow(10, digits)).toString().padStart(digits, '0');
  return otp;
}