/**
 * Robust helper: returns the most-recently-downloaded file name from
 * chrome://downloads  or  edge://downloads.
 *
 * Strategy (in order):
 *   1. chrome.downloads API  – most stable; never breaks on DOM updates.
 *   2. Shadow-DOM traversal  – multiple known selector paths tried in order,
 *      so a single browser update only silences one path, not the whole script.
 *   3. Generic text search   – last-resort scan for anything that looks like
 *      a file-link or title inside a download component.
 *
 * Drop this entire string into executeJS() inside Deluge:
 *   fileName = executeJS(download_filename_helper_js);
 */

(function getLastDownloadedFileName() {

  /* ── 1. Prefer the downloads API (Chrome ≥ 31 / Edge ≥ 79) ────────────── */
  if (typeof chrome !== "undefined" && chrome.downloads && chrome.downloads.search) {
    return new Promise(function (resolve) {
      chrome.downloads.search(
        { limit: 1, orderBy: ["-startTime"], state: "complete" },
        function (items) {
          if (items && items.length > 0) {
            var full = items[0].filename || "";
            resolve(full.split(/[/\\]/).pop());
          } else {
            resolve(null);
          }
        }
      );
    });
  }

  /* ── 2. Shadow-DOM traversal with multiple fallback paths ──────────────── */

  /**
   * Safely pierces one shadow root and queries a selector.
   * Returns null instead of throwing when any step is missing.
   */
  function shadowQuery(root, selector) {
    try {
      return root && root.shadowRoot
        ? root.shadowRoot.querySelector(selector)
        : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * Walk an array of [hostSelector, innerSelector] pairs against a root.
   * Returns the first non-empty text found.
   */
  function tryPath(steps, rootDocument) {
    try {
      var node = rootDocument;
      for (var i = 0; i < steps.length; i++) {
        var step = steps[i];
        if (i === 0) {
          node = rootDocument.querySelector(step);
        } else {
          node = shadowQuery(node, step) || (node && node.querySelector && node.querySelector(step));
        }
        if (!node) return null;
      }
      return node.textContent ? node.textContent.trim() : null;
    } catch (_) {
      return null;
    }
  }

  /* ---- Chrome selector paths (oldest → newest) ---- */
  var chromePaths = [
    /* Chrome ≤ 119  (original shadow structure) */
    ["downloads-manager", "#downloadsList", "downloads-item", "#file-link"],
    /* Chrome ≤ 119  (alternate attribute seen in some builds) */
    ["downloads-manager", "#downloadsList", "downloads-item", "#fileLink"],
    /* Chrome 120–125 interim redesign */
    ["downloads-manager", "downloads-item-view", ".title-area .filename-link"],
    /* Chrome 126+ (new MWC-based UI) */
    ["cr-router-view", "downloads-page", "downloads-list", "downloads-item", ".title"],
    /* Generic catch-all for future Chrome builds */
    ["downloads-manager", "downloads-item", ".title"],
    ["downloads-manager", "downloads-item", "[id*='file']"],
  ];

  /* ---- Edge selector paths (oldest → newest) ---- */
  var edgePaths = [
    /* Edge ≤ 119 */
    [
      "downloads-full-page-app",
      "downloads-list",
      "download-group",
      "download-item",
      ".title",
    ],
    /* Edge 120+ (aligned with Chromium redesign) */
    [
      "downloads-full-page-app",
      "downloads-list",
      "download-item",
      ".title",
    ],
    /* Edge fallback */
    ["downloads-full-page-app", "download-item", ".filename"],
    ["downloads-full-page-app", "download-item", "[aria-label]"],
  ];

  var isEdge = /edge|edg\//i.test(navigator.userAgent);
  var pathSets = isEdge
    ? edgePaths.concat(chromePaths)   // Edge tries Edge paths first, then Chrome paths
    : chromePaths.concat(edgePaths);

  for (var p = 0; p < pathSets.length; p++) {
    var result = tryPath(pathSets[p], document);
    if (result) return result;
  }

  /* ── 3. Generic scan: find the first visible download-item text ─────────── */
  try {
    var candidates = document.querySelectorAll(
      "downloads-item, download-item, [is='downloads-item'], [is='download-item']"
    );
    for (var c = 0; c < candidates.length; c++) {
      var sr = candidates[c].shadowRoot;
      if (!sr) continue;
      var link = sr.querySelector(
        "#file-link, #fileLink, .title, .filename-link, [aria-label*='.'], a[href]"
      );
      if (link) {
        var text = (link.textContent || link.getAttribute("aria-label") || "").trim();
        if (text) return text;
      }
    }
  } catch (_) {}

  return null; // Could not determine the file name
})();
