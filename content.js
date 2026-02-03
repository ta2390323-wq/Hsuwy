// content.js

// --- Number inserter logic (existing) ---
let currentIndex = 0;

// Load numbers from storage
chrome.storage.local.get(['numbers'], function(result) {
  if(result.numbers) {
    window.numbers = result.numbers;
  } else {
    window.numbers = [];
  }
});

// Listen for Start button from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if(request.action === "insertNumber" && request.numbers){
    window.numbers = request.numbers; // Update numbers from popup
    insertNextNumber();
    sendResponse({status: "numbers_received"});
  } else if (request.action === "getFbId") {
    // respond with detected facebook id (or empty string)
    const id = detectFacebookId();
    sendResponse({facebookId: id});
  }
});

// CTRL+X listener in webpage to insert number
document.addEventListener('keydown', function(e) {
  if(e.ctrlKey && e.key.toLowerCase() === 'x') {
    e.preventDefault();
    insertNextNumber();
  }
});

// Function to insert number
function insertNextNumber() {
  if(!window.numbers || window.numbers.length === 0) return;
  let input = document.querySelector('input[type="text"], input[type="tel"], textarea');
  if(input){
    input.value = window.numbers[0];  // Always first number
    input.focus();
    // dispatch input events so page detects change
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    window.numbers.shift(); // Remove first number
    chrome.storage.local.set({numbers: window.numbers});
  }
}

// --- Facebook ID detection logic ---
function detectFacebookId() {
  try {
    // 1) Try meta tags (al:android:url or al:ios:url)
    const metas = document.querySelectorAll('meta[property], meta[name]');
    for (let m of metas) {
      const prop = m.getAttribute('property') || m.getAttribute('name') || '';
      if (/al:android:url|al:ios:url|al:web:url/i.test(prop)) {
        const content = m.content || '';
        const match = content.match(/profile\/(\d+)|id=(\d+)/);
        if (match) return match[1] || match[2];
      }
    }

    // 2) Look for canonical or og:url
    const og = document.querySelector('meta[property="og:url"], link[rel="canonical"]');
    if (og) {
      const url = og.getAttribute('content') || og.getAttribute('href') || '';
      const m = url.match(/profile.php\?id=(\d+)|facebook\.com\/(?:profile\.php\?id=)?(\d+)/);
      if (m) return m[1] || m[2];
    }

    // 3) Check window.location for profile.php?id=
    const loc = window.location.href;
    let m = loc.match(/[?&]id=(\d+)/);
    if (m) return m[1];
    m = loc.match(/facebook\.com\/profile\.php\?id=(\d+)/);
    if (m) return m[1];

    // 4) If on profile page with "people" or pathname being numeric (fb profile URL like /1000123456789)
    const pathParts = location.pathname.split('/').filter(Boolean);
    for (let part of pathParts) {
      if (/^\d{6,}$/.test(part)) return part;
    }

    // 5) Look for links that include profile.php?id= or /profile.php or data-gt or other attributes
    const link = document.querySelector('a[href*="profile.php?id="], a[href*="/profile.php"], a[href*="/1000"]');
    if (link) {
      const href = link.getAttribute('href') || '';
      m = href.match(/id=(\d+)/);
      if (m) return m[1];
      m = href.match(/\/(\d{6,})/);
      if (m) return m[1];
    }

    // 6) Try reading from other inline scripts or window variables (best-effort)
    const scripts = document.querySelectorAll('script:not([src])');
    for (let s of scripts) {
      const txt = s.textContent || '';
      let mm = txt.match(/["']profile_owner["']\s*[:=]\s*["']?(\d{6,})/);
      if (mm) return mm[1];
      mm = txt.match(/"entity_id":"(\d{6,})"/);
      if (mm) return mm[1];
      mm = txt.match(/"userID":"(\d{6,})"/);
      if (mm) return mm[1];
    }
  } catch (e) {
    // ignore
  }
  return ""; // not found
}
