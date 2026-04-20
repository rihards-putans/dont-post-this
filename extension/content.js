(function () {
  "use strict";
  if (window.__DPT_V4__) return;
  window.__DPT_V4__ = true;

  // ===================== CONFIG =====================
  var API_URL = "https://web-production-d8917.up.railway.app/analyze";
  var API_TOKEN = "hoNRhrKXgrlfuBfnCi04m7Gp5s52EErP0Q1i5sd8UJc";

  // ===================== STATE =====================
  var isChecking = false;
  var bypassNextClick = false;

  // ===================== HELPERS =====================
  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ===================== TEXT GATHERING =====================

  function getEditableText(el) {
    if (!el) return "";
    var tag = (el.tagName || "").toLowerCase();
    if (tag === "textarea" || tag === "input") return el.value || "";
    if (el.isContentEditable) return el.innerText || el.textContent || "";
    return "";
  }

  function gatherText(buttonEl) {
    var texts = [];

    var form = buttonEl ? buttonEl.closest("form") : null;
    if (form) {
      var formEls = form.querySelectorAll(
        'textarea, input[type="text"], input:not([type]), [contenteditable="true"]'
      );
      for (var i = 0; i < formEls.length; i++) {
        var t = getEditableText(formEls[i]).trim();
        if (t) texts.push(t);
      }
    }

    if (texts.length === 0 && buttonEl) {
      var container = buttonEl.closest(
        'article, section, [role="dialog"], [class*="compose"], [class*="editor"], [class*="modal"]'
      );
      if (!container) container = buttonEl.parentElement;
      if (container) {
        var contEls = container.querySelectorAll(
          'textarea, input[type="text"], input:not([type]), [contenteditable="true"]'
        );
        for (var j = 0; j < contEls.length; j++) {
          var t2 = getEditableText(contEls[j]).trim();
          if (t2 && texts.indexOf(t2) === -1) texts.push(t2);
        }
      }
    }

    if (texts.length === 0) {
      var active = document.activeElement;
      if (active) {
        var t3 = getEditableText(active).trim();
        if (t3) texts.push(t3);
      }
    }

    if (texts.length === 0) {
      var all = document.querySelectorAll(
        'textarea, input[type="text"], input:not([type]), [contenteditable="true"]'
      );
      var best = null;
      var bestArea = 0;
      for (var k = 0; k < all.length; k++) {
        var rect = all[k].getBoundingClientRect();
        if (rect.width > 50 && rect.height > 20) {
          var area = rect.width * rect.height;
          var txt = getEditableText(all[k]).trim();
          if (txt && area > bestArea) {
            best = txt;
            bestArea = area;
          }
        }
      }
      if (best) texts.push(best);
    }

    return texts.join("\n").trim();
  }

  // ===================== SUBMIT BUTTON DETECTION =====================

  var SUBMIT_WORDS = /^(post|submit|send|publish|tweet|reply|comment|share|toot|update|done)$/i;
  var SUBMIT_PHRASES = /\b(post|submit|send|publish|tweet|reply|comment|share|toot)\b/i;

  function isEditableElement(el) {
    if (!el) return false;
    var tag = (el.tagName || "").toLowerCase();
    if (tag === "textarea") return true;
    if (tag === "input") {
      var type = (el.getAttribute("type") || "").toLowerCase();
      if (["text", "search", "email", "url", "", "tel", "password"].indexOf(type) !== -1) return true;
    }
    if (el.isContentEditable) return true;
    if (el.closest && el.closest('[contenteditable="true"]')) return true;
    return false;
  }

  function isSocialContext(buttonEl) {
    // Walk up to find the nearest meaningful container
    var container = (
      buttonEl.closest('form, [role="dialog"], [role="main"], article, section, [class*="compose"], [class*="editor"], [class*="post"], [class*="comment"]') ||
      buttonEl.parentElement
    );
    if (!container) return true;

    var containerText = ((container.className || "") + " " + (container.id || "")).toLowerCase();

    // Hard negatives — definitely not a social post context
    if (container.querySelector('input[type="password"]')) return false;
    if (container.querySelector('input[type="search"]') || container.closest('[role="search"]')) return false;
    if (container.querySelector('[autocomplete*="cc-"], [name*="cvv"], [name*="zip"]')) return false;
    if (/checkout|payment|billing|shipping|cart|address|credit-card/.test(containerText)) return false;
    if (/\b(login|sign-in|signin|sign_in|register|signup|sign-up|sign_up|subscribe)\b/.test(containerText)) return false;

    // Hard positives — very likely a social compose context
    if (container.querySelector('[contenteditable="true"]')) return true;
    if (/compose|status|tweet|post|reply|comment|messenger|feed/.test(containerText)) return true;

    // Input density: forms with many fields are probably not social compose boxes
    var inputs = container.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, [contenteditable="true"]');
    if (inputs.length > 3) return false;

    return true;
  }

  function isSubmitButton(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el.closest("#dpt_overlay")) return false;
    if (isEditableElement(el)) return false;

    var tag = (el.tagName || "").toLowerCase();
    var role = (el.getAttribute("role") || "").toLowerCase();

    var isClickable = (
      tag === "button" ||
      (tag === "a" && role === "button") ||
      role === "button" ||
      (tag === "input" && ["submit", "button"].indexOf((el.getAttribute("type") || "").toLowerCase()) !== -1)
    );

    if (!isClickable && el.parentElement) {
      var parent = el.parentElement;
      var pTag = (parent.tagName || "").toLowerCase();
      var pRole = (parent.getAttribute("role") || "").toLowerCase();
      if (pTag === "button" || pRole === "button") {
        if (!isEditableElement(parent)) {
          el = parent;
          isClickable = true;
        }
      }
    }

    if (!isClickable) return false;
    if (el.closest && el.closest('[contenteditable="true"]')) return false;
    if (!isSocialContext(el)) return false;

    var text = (el.textContent || "").trim();
    if (text.length <= 30) {
      if (SUBMIT_WORDS.test(text)) return true;
      if (SUBMIT_PHRASES.test(text)) return true;
    }

    var ariaLabel = (el.getAttribute("aria-label") || "").trim();
    if (ariaLabel && SUBMIT_PHRASES.test(ariaLabel)) return true;

    var title = (el.getAttribute("title") || "").trim();
    if (title && SUBMIT_PHRASES.test(title)) return true;

    var testId = (el.getAttribute("data-testid") || "").toLowerCase();
    if (testId && SUBMIT_PHRASES.test(testId)) return true;

    if (tag === "input" && (el.getAttribute("type") || "").toLowerCase() === "submit") return true;

    return false;
  }

  function findSubmitAncestor(el, depth) {
    if (!el || depth > 4) return null;
    if (isEditableElement(el)) return null;
    if (isSubmitButton(el)) return el;
    return findSubmitAncestor(el.parentElement, (depth || 0) + 1);
  }

  // ===================== AI CHECK =====================

  function checkWithAI(text, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", API_URL, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("X-DPT-Token", API_TOKEN);
    xhr.timeout = 10000;

    xhr.onload = function () {
      try {
        callback(null, JSON.parse(xhr.responseText));
      } catch (e) {
        callback(null, { should_warn: false });
      }
    };
    xhr.onerror = function () { callback(null, { should_warn: false }); };
    xhr.ontimeout = function () { callback(null, { should_warn: false }); };

    xhr.send(JSON.stringify({ text: text }));
  }

  // ===================== UI =====================

  function getOverlay() {
    var overlay = document.getElementById("dpt_overlay");
    if (overlay) return overlay;

    overlay = document.createElement("div");
    overlay.id = "dpt_overlay";
    overlay.className = "dpt_hidden";

    overlay.addEventListener("mousedown", function (e) { e.stopPropagation(); });
    overlay.addEventListener("click", function (e) { e.stopPropagation(); });

    document.documentElement.appendChild(overlay);
    return overlay;
  }

  function showLoading() {
    var overlay = getOverlay();
    overlay.innerHTML =
      '<div class="dpt_card">' +
        '<div class="dpt_loading">' +
          '<div class="dpt_spinner"></div>' +
          '<div class="dpt_loading_text">Checking…</div>' +
        '</div>' +
      '</div>';
    overlay.classList.remove("dpt_hidden");
  }

  function showWarning(result, onGoBack, onPostAnyway) {
    var overlay = getOverlay();

    var emoji = "⚠️";
    var levelClass = "dpt_level_medium";
    var levelText = "Medium risk";
    if (result.risk_level === "high") {
      emoji = "🛑";
      levelClass = "dpt_level_high";
      levelText = "High risk";
    } else if (result.risk_level === "low") {
      emoji = "⚡";
      levelClass = "dpt_level_low";
      levelText = "Low risk";
    }

    // Screenshot test (new)
    var screenshotHtml = "";
    if (result.screenshot_test) {
      screenshotHtml =
        '<div class="dpt_screenshot">' +
          '📸 ' + escapeHtml(result.screenshot_test) +
        '</div>';
    }

    // Rewrite suggestion
    var rewriteHtml = "";
    if (result.suggested_rewrite) {
      rewriteHtml =
        '<div class="dpt_rewrite">' +
          '<div class="dpt_rewrite_label">Try this instead:</div>' +
          '<div class="dpt_rewrite_text">"' + escapeHtml(result.suggested_rewrite) + '"</div>' +
        '</div>';
    }

    overlay.innerHTML =
      '<div class="dpt_card">' +
        '<div class="dpt_topbar ' + levelClass + '">' +
          '<span class="dpt_emoji">' + emoji + '</span>' +
          '<span class="dpt_level_text">' + levelText + '</span>' +
        '</div>' +
        '<div class="dpt_card_body">' +
          '<div class="dpt_headline">' + escapeHtml(result.headline) + '</div>' +
          screenshotHtml +
          rewriteHtml +
          '<div class="dpt_actions">' +
            '<button class="dpt_btn_goback" id="dpt_goback">✏️ Edit my post</button>' +
            '<button class="dpt_btn_postanyway" id="dpt_postanyway">Post anyway</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    overlay.classList.remove("dpt_hidden");

    document.getElementById("dpt_goback").addEventListener("click", function (e) {
      e.stopPropagation();
      overlay.classList.add("dpt_hidden");
      if (onGoBack) onGoBack();
    });

    document.getElementById("dpt_postanyway").addEventListener("click", function (e) {
      e.stopPropagation();
      overlay.classList.add("dpt_hidden");
      if (onPostAnyway) onPostAnyway();
    });
  }

  function hideOverlay() {
    var overlay = document.getElementById("dpt_overlay");
    if (overlay) overlay.classList.add("dpt_hidden");
  }

  // ===================== INTERCEPT LOGIC =====================

  function handleSubmitIntercept(submitEl, originalEvent) {
    var text = gatherText(submitEl).trim();
    if (!text || text.length < 3) return;

    originalEvent.preventDefault();
    originalEvent.stopPropagation();
    originalEvent.stopImmediatePropagation();

    isChecking = true;
    showLoading();

    checkWithAI(text, function (err, result) {
      isChecking = false;

      if (!result || !result.should_warn) {
        hideOverlay();
        bypassNextClick = true;
        submitEl.click();
        setTimeout(function () { bypassNextClick = false; }, 500);
        return;
      }

      showWarning(
        result,
        function () {},
        function () {
          bypassNextClick = true;
          submitEl.click();
          setTimeout(function () { bypassNextClick = false; }, 500);
        }
      );
    });
  }

  // ===================== EVENT LISTENERS =====================

  document.addEventListener("click", function (e) {
    if (bypassNextClick) return;
    if (isChecking) { e.preventDefault(); e.stopPropagation(); return; }

    var submitEl = findSubmitAncestor(e.target, 0);
    if (!submitEl) return;

    handleSubmitIntercept(submitEl, e);
  }, true);

  document.addEventListener("keydown", function (e) {
    if (bypassNextClick) return;
    if (e.key !== "Enter") return;
    if (!e.ctrlKey && !e.metaKey) return;

    var active = document.activeElement;
    if (!active || !isEditableElement(active)) return;

    var text = getEditableText(active).trim();
    if (!text || text.length < 3) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    isChecking = true;
    showLoading();

    checkWithAI(text, function (err, result) {
      isChecking = false;

      if (!result || !result.should_warn) {
        hideOverlay();
        var form = active.closest("form");
        var btn = form ? form.querySelector('button[type="submit"], input[type="submit"], button') : null;
        if (btn) {
          bypassNextClick = true;
          btn.click();
          setTimeout(function () { bypassNextClick = false; }, 500);
        }
        return;
      }

      showWarning(
        result,
        function () {},
        function () {
          var form = active.closest("form");
          var btn = form ? form.querySelector('button[type="submit"], input[type="submit"], button') : null;
          if (btn) {
            bypassNextClick = true;
            btn.click();
            setTimeout(function () { bypassNextClick = false; }, 500);
          }
        }
      );
    });
  }, true);

})();
