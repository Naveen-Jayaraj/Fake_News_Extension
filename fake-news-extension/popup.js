const API = "http://localhost:5000";
const DRAFT_LIMIT = 15000;
const DRAFT_STORAGE_KEY = "draftText";
const DRAFT_META_KEY = "draftMeta";

const state = {
  authMode: "login",
  article: {
    title: "",
    text: "",
    url: "",
    selectedText: ""
  },
  preferences: {
    preferSelection: true,
    autoSaveDraft: true,
    focusMode: false
  },
  draft: {
    text: "",
    updatedAt: "",
    wordCount: 0
  },
  lastResult: null,
  lastResultText: "",
  lastEvidenceLinks: [],
  lastGoogleLinks: []
};

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "then", "this", "that", "these", "those",
  "is", "are", "was", "were", "be", "been", "being", "with", "for", "from", "to", "of",
  "in", "on", "at", "by", "as", "it", "its", "they", "their", "he", "she", "his", "her",
  "you", "your", "we", "our", "i", "me", "my", "mine", "us", "them", "so", "not", "no",
  "yes", "can", "could", "would", "should", "may", "might", "will", "just", "about",
  "into", "over", "under", "than", "more", "most", "such", "also", "other", "what",
  "which", "when", "where", "who", "why", "how", "do", "does", "did", "done"
]);

const SENSATIONAL_WORDS = [
  "shocking", "unbelievable", "explosive", "exclusive", "secret", "banned", "breakthrough",
  "miracle", "chaos", "panic", "urgent", "warning", "must", "insane", "outrage", "scandal",
  "truth", "exposed", "reveal", "revealed", "breaking", "crisis", "hoax", "conspiracy",
  "fake", "fraud", "stunning", "jaw", "drop", "wild", "surprising", "massive", "bombshell",
  "alarming", "unthinkable", "nightmare"
];

const EVIDENCE_WORDS = [
  "according", "report", "reports", "study", "studies", "data", "dataset", "evidence",
  "source", "sources", "research", "survey", "statistics", "statistical", "analysis",
  "journal", "paper", "document", "documents", "official", "court", "transcript", "review",
  "peer", "reviewed", "agency", "published", "findings"
];

let draftSaveTimer = null;

document.addEventListener("DOMContentLoaded", () => {
  setAuthMode("login");
  loadPreferences();
  loadSavedDraftMeta();
  checkLoginState();

  document.getElementById("modeLoginBtn").onclick = () => setAuthMode("login");
  document.getElementById("modeRegisterBtn").onclick = () => setAuthMode("register");
  document.getElementById("authSubmitBtn").onclick = handleAuthSubmit;

  document.getElementById("scanBtn").onclick = scanArticle;
  document.getElementById("logoutBtn").onclick = logout;
  document.getElementById("refreshArticleBtn").onclick = () => loadArticleIntoEditor();
  document.getElementById("refreshHistoryBtn").onclick = loadHistory;
  document.getElementById("articleText").addEventListener("input", updateDraftMeta);
  document.getElementById("useSelectionBtn").onclick = () => loadArticleIntoEditor(true);
  document.getElementById("pasteBtn").onclick = pasteFromClipboard;
  document.getElementById("clearBtn").onclick = clearEditor;
  document.getElementById("copyReportBtn").onclick = copyReport;
  document.getElementById("openEvidenceBtn").onclick = openTopEvidence;
  document.getElementById("copyReportBtn").disabled = true;
  document.getElementById("openEvidenceBtn").disabled = true;
  document.getElementById("restoreDraftBtn").onclick = restoreDraft;
  document.getElementById("clearDraftBtn").onclick = clearSavedDraft;

  const preferToggle = document.getElementById("preferSelectionToggle");
  preferToggle.addEventListener("change", (event) => {
    state.preferences.preferSelection = event.target.checked;
    chrome.storage.local.set({preferSelection: state.preferences.preferSelection});
  });

  const autoSaveToggle = document.getElementById("autoSaveToggle");
  autoSaveToggle.addEventListener("change", (event) => {
    state.preferences.autoSaveDraft = event.target.checked;
    chrome.storage.local.set({autoSaveDraft: state.preferences.autoSaveDraft});
  });

  const focusToggle = document.getElementById("focusModeToggle");
  focusToggle.addEventListener("change", (event) => {
    state.preferences.focusMode = event.target.checked;
    chrome.storage.local.set({focusMode: state.preferences.focusMode});
    setFocusMode(state.preferences.focusMode);
  });
});

function setAuthMessage(message, tone = "neutral") {
  const msg = document.getElementById("authMessage");
  msg.innerText = message || "";
  if (message) {
    msg.dataset.tone = tone;
  } else {
    delete msg.dataset.tone;
  }
}

function loadPreferences() {
  chrome.storage.local.get(["preferSelection", "autoSaveDraft", "focusMode"], (res) => {
    if (typeof res.preferSelection === "boolean") {
      state.preferences.preferSelection = res.preferSelection;
    }
    if (typeof res.autoSaveDraft === "boolean") {
      state.preferences.autoSaveDraft = res.autoSaveDraft;
    }
    if (typeof res.focusMode === "boolean") {
      state.preferences.focusMode = res.focusMode;
    }

    const preferToggle = document.getElementById("preferSelectionToggle");
    if (preferToggle) {
      preferToggle.checked = state.preferences.preferSelection;
    }
    const autoSaveToggle = document.getElementById("autoSaveToggle");
    if (autoSaveToggle) {
      autoSaveToggle.checked = state.preferences.autoSaveDraft;
    }
    const focusToggle = document.getElementById("focusModeToggle");
    if (focusToggle) {
      focusToggle.checked = state.preferences.focusMode;
    }
    setFocusMode(state.preferences.focusMode);
  });
}

function setFocusMode(enabled) {
  document.body.classList.toggle("focus-mode", Boolean(enabled));
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isLogin = mode === "login";

  document.getElementById("modeLoginBtn").classList.toggle("active", isLogin);
  document.getElementById("modeRegisterBtn").classList.toggle("active", !isLogin);
  document.getElementById("authTitle").innerText = isLogin ? "Welcome back" : "Create your account";
  document.getElementById("authSub").innerText = isLogin
    ? "Sign in to analyze articles and save your history."
    : "Sign up once to start scanning claims.";
  document.getElementById("authSubmitBtn").innerText = isLogin ? "Sign In" : "Create Account";
  setAuthMessage("");
}

async function handleAuthSubmit() {
  if (state.authMode === "register") {
    await register();
    return;
  }
  await login();
}

function setResultHint(message) {
  const hint = document.getElementById("resultHint");
  if (hint) {
    hint.innerText = message || "";
  }
}

function scoreToPercent(score) {
  if (typeof score !== "number" || Number.isNaN(score)) {
    return 0;
  }
  return Math.max(0, Math.min(100, (score / 10) * 100));
}

function setMeterValue(id, score) {
  const meter = document.getElementById(id);
  if (!meter) {
    return;
  }
  meter.style.width = `${scoreToPercent(score)}%`;
}

function formatScore(score) {
  return typeof score === "number" && !Number.isNaN(score) ? score.toFixed(2) : "-";
}

function setResult(status, reason, score, meta = {}) {
  const scoreText = document.getElementById("scoreText");
  const statusText = document.getElementById("statusText");
  const reasonText = document.getElementById("reasonText");
  const resultBox = document.getElementById("resultBox");

  const numericScore = typeof score === "number" && !Number.isNaN(score);
  scoreText.innerText = numericScore ? formatScore(score) : "-";

  const tone = meta.tone
    || (numericScore ? (score >= 7 ? "good" : score >= 5 ? "warn" : "bad") : "neutral");
  const toneColor = {
    good: "#10b981",
    warn: "#f59e0b",
    bad: "#ef4444",
    neutral: "#f97316"
  };

  resultBox.style.setProperty("--score-pct", scoreToPercent(score));
  resultBox.style.setProperty("--score-color", toneColor[tone] || "#f97316");

  statusText.innerText = `Status: ${status}`;
  statusText.classList.remove("good", "bad", "warn");
  if (tone === "good") {
    statusText.classList.add("good");
  } else if (tone === "bad") {
    statusText.classList.add("bad");
  } else if (tone === "warn") {
    statusText.classList.add("warn");
  }

  reasonText.innerText = `Reason: ${reason}`;

  const scrapeScore = meta.scrapingScore;
  const googleScore = meta.googleScore;

  if (meta.resetMetrics && !meta.fromScan) {
    state.lastResult = null;
    state.lastResultText = "";
    state.lastEvidenceLinks = [];
    state.lastGoogleLinks = [];
    renderEvidenceLinks([]);
  }

  if (meta.resetMetrics) {
    setMeterValue("scrapeMeter", 0);
    setMeterValue("googleMeter", 0);
    document.getElementById("scrapeValue").innerText = "-";
    document.getElementById("googleValue").innerText = "-";
    document.getElementById("evidenceChip").innerText = "Evidence: -";
    document.getElementById("claimChip").innerText = "Claims: -";
    document.getElementById("reviewChip").innerText = "Reviews: -";
  } else {
    setMeterValue("scrapeMeter", scrapeScore);
    setMeterValue("googleMeter", googleScore);
    document.getElementById("scrapeValue").innerText = formatScore(scrapeScore) + "/10";
    document.getElementById("googleValue").innerText = formatScore(googleScore) + "/10";
    document.getElementById("evidenceChip").innerText = `Evidence: ${meta.evidenceCount ?? "-"}`;
    document.getElementById("claimChip").innerText = `Claims: ${meta.claimsCount ?? "-"}`;
    document.getElementById("reviewChip").innerText = `Reviews: ${meta.reviewCount ?? "-"}`;
  }

  setResultHint(meta.hint || "");

  if (meta.fromScan) {
    const editor = document.getElementById("articleText");
    state.lastResult = {
      status,
      reason,
      score,
      scrapingScore: scrapeScore,
      googleScore,
      evidenceCount: meta.evidenceCount,
      claimsCount: meta.claimsCount,
      reviewCount: meta.reviewCount,
      scannedAt: new Date().toISOString()
    };
    state.lastResultText = editor ? editor.value.trim() : "";
  }

  const editor = document.getElementById("articleText");
  if (editor) {
    refreshInsightPanel(editor.value.trim());
  }

  const copyBtn = document.getElementById("copyReportBtn");
  if (copyBtn) {
    copyBtn.disabled = !state.lastResult;
  }
  const openBtn = document.getElementById("openEvidenceBtn");
  if (openBtn) {
    openBtn.disabled = !((state.lastEvidenceLinks && state.lastEvidenceLinks.length)
      || (state.lastGoogleLinks && state.lastGoogleLinks.length));
  }
}

function updateDraftMeta() {
  const value = document.getElementById("articleText").value.trim();
  const hasSelectedText = Boolean(state.article.selectedText && state.article.selectedText.trim());
  const hasArticleText = Boolean(state.article.text && state.article.text.trim());
  const source = hasSelectedText ? "Selection available" : hasArticleText ? "Using page text" : "Manual draft";
  const words = extractWords(value).length;
  const minutes = words ? Math.max(1, Math.round(words / 220)) : 0;
  const readout = minutes ? `${minutes} min read` : "Draft ready";
  const meta = document.getElementById("draftMeta");
  if (meta) {
    meta.innerText = `${source} | ${words} words | ${readout}`;
  }

  updateDraftProgress(value.length, words);
  refreshInsightPanel(value);
  scheduleDraftSave(value);
}

function updateDraftProgress(chars, words) {
  const progress = Math.min(100, (chars / DRAFT_LIMIT) * 100);
  const bar = document.getElementById("draftProgress");
  if (bar) {
    bar.style.width = `${progress}%`;
  }
  const text = document.getElementById("draftProgressText");
  if (text) {
    text.innerText = `${chars}/${DRAFT_LIMIT} characters | ${words} words`;
  }
}

function scheduleDraftSave(text) {
  if (!state.preferences.autoSaveDraft) {
    return;
  }
  if (!text || !text.trim()) {
    return;
  }
  if (draftSaveTimer) {
    clearTimeout(draftSaveTimer);
  }
  draftSaveTimer = setTimeout(() => {
    saveDraft(text);
  }, 600);
}

function saveDraft(text) {
  if (typeof text !== "string") {
    return;
  }
  const words = extractWords(text);
  const payload = {
    updatedAt: new Date().toISOString(),
    wordCount: words.length,
    source: state.article.title || state.article.url || "Manual draft"
  };

  state.draft.text = text;
  state.draft.updatedAt = payload.updatedAt;
  state.draft.wordCount = payload.wordCount;
  chrome.storage.local.set({
    [DRAFT_STORAGE_KEY]: text,
    [DRAFT_META_KEY]: payload
  });
  updateDraftStatus();
}

function loadSavedDraftMeta() {
  chrome.storage.local.get([DRAFT_STORAGE_KEY, DRAFT_META_KEY], (res) => {
    if (typeof res[DRAFT_STORAGE_KEY] === "string") {
      state.draft.text = res[DRAFT_STORAGE_KEY];
    }
    if (res[DRAFT_META_KEY]) {
      state.draft.updatedAt = res[DRAFT_META_KEY].updatedAt || "";
      state.draft.wordCount = res[DRAFT_META_KEY].wordCount || 0;
    }
    updateDraftStatus();
  });
}

function updateDraftStatus() {
  const status = document.getElementById("draftStatus");
  if (!status) {
    return;
  }
  if (!state.draft.updatedAt) {
    status.innerText = "No saved draft";
    return;
  }
  status.innerText = `Saved ${formatHistoryTime(state.draft.updatedAt)}`;
}

function restoreDraft() {
  if (!state.draft.text) {
    setResultHint("No saved draft to restore.");
    return;
  }
  const editor = document.getElementById("articleText");
  editor.value = state.draft.text;
  updateDraftMeta();
  setResult("Draft restored", "Saved draft loaded into editor.", null, {resetMetrics: true});
}

function clearSavedDraft() {
  chrome.storage.local.remove([DRAFT_STORAGE_KEY, DRAFT_META_KEY], () => {
    state.draft.text = "";
    state.draft.updatedAt = "";
    state.draft.wordCount = 0;
    updateDraftStatus();
    setResultHint("Saved draft cleared.");
  });
}

function refreshInsightPanel(text) {
  let signals = computeLocalSignals(text || "");
  signals = applyScanOverrides(signals, text || "");
  updateSignalLab(signals);
  renderSummary(signals);
  renderKeywords(signals);
  renderTips(signals);
}

function computeLocalSignals(text) {
  const words = extractWords(text);
  const wordCount = words.length;
  const sentenceCount = Math.max(1, splitSentences(text).length);
  const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0);
  const readabilityRaw = wordCount
    ? 206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (syllables / wordCount)
    : 0;
  const readabilityScore = clamp(readabilityRaw, 0, 100) / 10;

  const sensationalCount = countMatches(words, SENSATIONAL_WORDS);
  const evidenceWordCount = countMatches(words, EVIDENCE_WORDS);
  const numericCues = (text.match(/\b\d{4}\b/g) || []).length;

  const sensationalScore = clamp((sensationalCount / Math.max(1, wordCount)) * 400, 0, 10);
  const evidenceScore = clamp(((evidenceWordCount + numericCues) / Math.max(1, wordCount)) * 350, 0, 10);

  const readabilityLabel = readabilityScore >= 7 ? "Easy" : readabilityScore >= 4.5 ? "Moderate" : "Dense";
  const sensationalLabel = sensationalScore >= 7 ? "Hot" : sensationalScore >= 4 ? "Elevated" : "Calm";
  const evidenceLabel = evidenceScore >= 7 ? "Strong" : evidenceScore >= 4 ? "Some" : "Thin";

  const avgSentence = wordCount ? Math.round(wordCount / sentenceCount) : 0;
  const readabilityNote = wordCount ? `Avg ${avgSentence} words per sentence` : "Add text to score";
  const sensationalNote = wordCount ? `${sensationalCount} trigger words spotted` : "Add text to score";
  const evidenceNote = wordCount ? `${evidenceWordCount + numericCues} evidence cues found` : "Add text to score";

  const keywords = extractKeywords(words);
  const summary = generateSummary(text, keywords);

  return {
    wordCount,
    sentenceCount,
    readabilityScore,
    sensationalScore,
    evidenceScore,
    readabilityLabel,
    sensationalLabel,
    evidenceLabel,
    readabilityNote,
    sensationalNote,
    evidenceNote,
    keywords,
    summary
  };
}

function applyScanOverrides(signals, text) {
  if (!state.lastResult || !state.lastResultText || !text) {
    return signals;
  }
  if (text !== state.lastResultText) {
    return signals;
  }

  const evidenceCount = Number(state.lastResult.evidenceCount || 0);
  const reviewCount = Number(state.lastResult.reviewCount || 0);
  const evidenceScore = clamp((evidenceCount + reviewCount) * 1.6, 0, 10);

  if (evidenceCount || reviewCount) {
    signals.evidenceScore = Math.max(signals.evidenceScore, evidenceScore);
    signals.evidenceLabel = evidenceScore >= 7 ? "Strong" : evidenceScore >= 4 ? "Some" : "Thin";
    signals.evidenceNote = `Scan found ${evidenceCount} evidence links and ${reviewCount} reviews`;
  }

  if (typeof state.lastResult.score === "number") {
    signals.scanScore = state.lastResult.score;
  }

  return signals;
}

function updateSignalLab(signals) {
  setMetric("readability", signals.readabilityScore, signals.readabilityLabel, signals.readabilityNote, false);
  setMetric("sensational", signals.sensationalScore, signals.sensationalLabel, signals.sensationalNote, true);
  setMetric("evidence", signals.evidenceScore, signals.evidenceLabel, signals.evidenceNote, false);
  updateSignalBadge(signals);
}

function setMetric(prefix, score, label, note, invertTone) {
  const meter = document.getElementById(`${prefix}Meter`);
  const labelEl = document.getElementById(`${prefix}Label`);
  const noteEl = document.getElementById(`${prefix}Note`);
  const tile = document.getElementById(`${prefix}Tile`);

  if (meter) {
    meter.style.width = `${clamp(score, 0, 10) * 10}%`;
  }
  if (labelEl) {
    labelEl.innerText = label || "-";
  }
  if (noteEl) {
    noteEl.innerText = note || "-";
  }
  if (tile) {
    tile.classList.remove("tone-good", "tone-warn", "tone-bad");
    tile.classList.add(`tone-${toneFromScore(score, invertTone)}`);
  }
}

function updateSignalBadge(signals) {
  const badge = document.getElementById("signalBadge");
  if (!badge) {
    return;
  }
  badge.classList.remove("tone-good", "tone-warn", "tone-bad");
  if (typeof signals.scanScore === "number") {
    if (signals.scanScore >= 7) {
      badge.innerText = "High Cred";
      badge.classList.add("tone-good");
      return;
    }
    if (signals.scanScore >= 5) {
      badge.innerText = "Mixed Signal";
      badge.classList.add("tone-warn");
      return;
    }
    badge.innerText = "Low Cred";
    badge.classList.add("tone-bad");
    return;
  }
  if (!signals.wordCount) {
    badge.innerText = "Draft Ready";
    badge.classList.add("tone-warn");
    return;
  }
  if (signals.sensationalScore >= 7 && signals.evidenceScore <= 4) {
    badge.innerText = "High Alert";
    badge.classList.add("tone-bad");
    return;
  }
  if (signals.evidenceScore >= 7 && signals.sensationalScore <= 3) {
    badge.innerText = "Evidence-rich";
    badge.classList.add("tone-good");
    return;
  }
  if (signals.sensationalScore >= 6) {
    badge.innerText = "Heated";
    badge.classList.add("tone-warn");
    return;
  }
  badge.innerText = "Balanced";
  badge.classList.add("tone-good");
}

function renderSummary(signals) {
  const summary = document.getElementById("summaryText");
  if (!summary) {
    return;
  }
  if (!signals.wordCount) {
    summary.innerText = "Load text to generate a snapshot.";
    return;
  }
  summary.innerText = signals.summary || "Snapshot ready. Add more text to enrich the summary.";
}

function renderKeywords(signals) {
  const container = document.getElementById("keywordChips");
  if (!container) {
    return;
  }
  container.innerHTML = "";
  if (!signals.keywords.length) {
    const empty = document.createElement("span");
    empty.className = "meta";
    empty.innerText = "No keywords yet.";
    container.appendChild(empty);
    return;
  }
  signals.keywords.forEach((word) => {
    const chip = document.createElement("span");
    chip.className = "chip keyword-chip";
    chip.innerText = word;
    container.appendChild(chip);
  });
}

function renderTips(signals) {
  const list = document.getElementById("tipList");
  if (!list) {
    return;
  }
  const tips = buildTips(signals);
  list.innerHTML = "";

  if (!tips.length) {
    const card = document.createElement("div");
    card.className = "tip-card";
    card.innerText = "Add text to see context-aware tips.";
    list.appendChild(card);
    return;
  }

  tips.forEach((tip) => {
    const card = document.createElement("div");
    card.className = "tip-card";
    const strong = document.createElement("strong");
    strong.innerText = `${tip.title}: `;
    card.appendChild(strong);
    card.appendChild(document.createTextNode(tip.body));
    list.appendChild(card);
  });
}

function buildTips(signals) {
  const tips = [];
  if (!signals.wordCount) {
    return tips;
  }
  if (signals.wordCount < 80) {
    tips.push({title: "Short text", body: "Add context or a longer excerpt for stronger signals."});
  }
  if (signals.wordCount > 900) {
    tips.push({title: "Long text", body: "Try scanning a smaller paragraph for faster results."});
  }
  if (signals.sensationalScore >= 6) {
    tips.push({title: "Heated language", body: "Check if multiple sources confirm the claim."});
  }
  if (signals.evidenceScore <= 3) {
    tips.push({title: "Thin evidence", body: "Look for original studies, reports, or official sources."});
  }
  if (signals.readabilityScore <= 4) {
    tips.push({title: "Dense wording", body: "Break the claim into smaller parts before scanning."});
  }
  if (state.lastResult && typeof state.lastResult.score === "number") {
    if (state.lastResult.score < 5) {
      tips.push({title: "Low credibility", body: "Cross-check with fact-checkers or official statements."});
    } else if (state.lastResult.score >= 7) {
      tips.push({title: "Strong signal", body: "Save evidence links for quick sharing."});
    }
  }
  return tips.slice(0, 4);
}

function extractWords(text) {
  if (!text) {
    return [];
  }
  return (text.toLowerCase().match(/[a-z0-9']+/g) || []);
}

function extractKeywords(words) {
  const counts = {};
  words.forEach((word) => {
    if (word.length < 4 || STOP_WORDS.has(word)) {
      return;
    }
    counts[word] = (counts[word] || 0) + 1;
  });
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word]) => word);
}

function generateSummary(text, keywords) {
  const sentences = splitSentences(text);
  if (!sentences.length) {
    return "";
  }
  if (sentences.length <= 2) {
    return sentences.join(" ");
  }

  const keywordSet = new Set(keywords);
  const scored = sentences.map((sentence, index) => {
    const words = extractWords(sentence);
    const hits = words.reduce((sum, word) => sum + (keywordSet.has(word) ? 2 : 0), 0);
    const lengthBonus = Math.min(3, sentence.length / 120);
    return {sentence, index, score: hits + lengthBonus};
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 2).sort((a, b) => a.index - b.index);
  return top.map((item) => item.sentence).join(" ");
}

function splitSentences(text) {
  if (!text) {
    return [];
  }
  return text
    .split(/[.!?]+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function countSyllables(word) {
  let value = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!value) {
    return 0;
  }
  if (value.length <= 3) {
    return 1;
  }
  value = value.replace(/e$/i, "");
  const matches = value.match(/[aeiouy]+/g);
  return matches ? matches.length : 1;
}

function countMatches(words, matches) {
  if (!words.length) {
    return 0;
  }
  const set = new Set(matches);
  return words.reduce((sum, word) => sum + (set.has(word) ? 1 : 0), 0);
}

function toneFromScore(score, invert) {
  const normalized = invert ? 10 - score : score;
  if (normalized >= 7) {
    return "good";
  }
  if (normalized >= 4) {
    return "warn";
  }
  return "bad";
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function safeShortUrl(url) {
  if (!url) {
    return "";
  }
  return url.length > 84 ? `${url.substring(0, 84)}...` : url;
}

function shortDomain(url) {
  if (!url) {
    return "";
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (err) {
    return "";
  }
}

function renderEvidenceLinks(links) {
  const list = document.getElementById("evidenceLinks");
  if (!list) {
    return;
  }

  list.innerHTML = "";

  if (!Array.isArray(links) || links.length === 0) {
    const empty = document.createElement("li");
    empty.className = "list-empty";
    empty.innerText = "Run a scan to collect supporting sources.";
    list.appendChild(empty);
    return;
  }

  links.forEach((link) => {
    const item = document.createElement("li");
    item.className = "evidence-item";

    const host = shortDomain(link);
    if (host) {
      const hostBadge = document.createElement("span");
      hostBadge.className = "evidence-host";
      hostBadge.innerText = host;
      item.appendChild(hostBadge);
    }

    const anchor = document.createElement("a");
    anchor.className = "evidence-link";
    anchor.href = link;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";
    anchor.innerText = safeShortText(link, 82);
    item.appendChild(anchor);

    list.appendChild(item);
  });
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) {
      setResult("Clipboard empty", "Copy some text and try again.", null, {resetMetrics: true});
      return;
    }
    document.getElementById("articleText").value = text;
    updateDraftMeta();
    setResult("Clipboard pasted", "Text is ready for analysis.", null, {resetMetrics: true});
  } catch (err) {
    setResult("Clipboard blocked", "Browser blocked clipboard access.", null, {resetMetrics: true});
  }
}

function clearEditor() {
  document.getElementById("articleText").value = "";
  updateDraftMeta();
  setResult("Draft cleared", "Paste or load text to begin.", null, {resetMetrics: true});
}

function buildReportText() {
  if (!state.lastResult) {
    return "";
  }
  const lines = [
    "Credibility Scanner Report",
    `Status: ${state.lastResult.status}`,
    `Score: ${formatScore(state.lastResult.score)}/10`,
    `Scraping: ${formatScore(state.lastResult.scrapingScore)}/10`,
    `Google: ${formatScore(state.lastResult.googleScore)}/10`,
    `Reason: ${state.lastResult.reason}`,
    state.article.title ? `Title: ${state.article.title}` : null,
    state.article.url ? `URL: ${state.article.url}` : null
  ].filter(Boolean);

  const links = [...(state.lastEvidenceLinks || []), ...(state.lastGoogleLinks || [])].slice(0, 5);
  if (links.length > 0) {
    lines.push("Evidence:");
    links.forEach((link) => lines.push(`- ${link}`));
  }
  return lines.join("\n");
}

async function copyReport() {
  if (!state.lastResult) {
    setResultHint("Run a scan to enable report copy.");
    return;
  }
  try {
    await navigator.clipboard.writeText(buildReportText());
    setResultHint("Report copied to clipboard.");
  } catch (err) {
    setResultHint("Clipboard blocked. Copy manually instead.");
  }
}

function openTopEvidence() {
  const link = (state.lastEvidenceLinks && state.lastEvidenceLinks[0])
    || (state.lastGoogleLinks && state.lastGoogleLinks[0]);
  if (!link) {
    setResultHint("No evidence links yet.");
    return;
  }
  chrome.tabs.create({url: link});
}

function checkLoginState() {
  chrome.storage.local.get(["token"], async (res) => {
    if (res.token) {
      showMain();
      await Promise.all([loadArticleIntoEditor(), loadHistory()]);
      return;
    }
    showAuth();
  });
}

function showMain() {
  document.getElementById("authSection").classList.add("hidden");
  document.getElementById("mainSection").classList.remove("hidden");
}

function showAuth() {
  document.getElementById("mainSection").classList.add("hidden");
  document.getElementById("authSection").classList.remove("hidden");
  setAuthMode("login");
  state.lastResult = null;
  state.lastResultText = "";
  state.lastEvidenceLinks = [];
  state.lastGoogleLinks = [];
}

function forceLogoutWithMessage(message) {
  chrome.storage.local.remove("token");
  showAuth();
  setAuthMessage(message || "Session expired. Please login again.", "error");
}

async function login() {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;

  if (!email || !password) {
    setAuthMessage("Email and password are required.", "error");
    return;
  }

  const res = await fetch(API + "/login", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email, password})
  });
  const data = await res.json();

  if (!res.ok || !data.token) {
    setAuthMessage(data.msg || "Invalid credentials.", "error");
    return;
  }

  chrome.storage.local.set({token: data.token});
  setAuthMessage("");
  showMain();
  await Promise.all([loadArticleIntoEditor(true), loadHistory()]);
}

async function register() {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;

  if (!email || !password) {
    setAuthMessage("Email and password are required for registration.", "error");
    return;
  }

  const res = await fetch(API + "/register", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email, password})
  });
  const data = await res.json();

  if (!res.ok) {
    setAuthMessage(data.msg || "Could not register.", "error");
    return;
  }

  setAuthMode("login");
  setAuthMessage("Account created. Please sign in.", "success");
}

function logout() {
  chrome.storage.local.remove("token");
  state.lastResult = null;
  state.lastResultText = "";
  state.lastEvidenceLinks = [];
  state.lastGoogleLinks = [];
  location.reload();
}

function getActiveTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
      if (!tabs || !tabs[0]) {
        reject(new Error("No active tab found."));
        return;
      }
      resolve(tabs[0]);
    });
  });
}

function getArticleFromContentScript() {
  return new Promise(async (resolve, reject) => {
    try {
      const tab = await getActiveTab();
      chrome.tabs.sendMessage(tab.id, {action: "getArticle"}, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error("Cannot access this page. Open an article tab first."));
          return;
        }
        resolve(response || {});
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function loadArticleIntoEditor(preferSelection) {
  try {
    const response = await getArticleFromContentScript();
    state.article = {
      title: response.title || "",
      text: response.text || "",
      url: response.url || "",
      selectedText: response.selectedText || ""
    };

    document.getElementById("pageTitle").innerText = state.article.title || "Untitled page";
    document.getElementById("pageUrl").innerText = safeShortUrl(state.article.url);

    const editor = document.getElementById("articleText");
    const selected = state.article.selectedText.trim();
    const fullText = state.article.text.trim();
    const prefer = typeof preferSelection === "boolean"
      ? preferSelection
      : state.preferences.preferSelection;

    if (prefer && selected) {
      editor.value = selected;
      setResult("Selection loaded", "Highlighted text copied into editor.", null, {
        resetMetrics: true,
        hint: "Selection is ready to scan."
      });
    } else if (fullText) {
      editor.value = fullText;
      if (prefer) {
        setResult("No highlight found", "Loaded full page text instead.", null, {
          resetMetrics: true,
          hint: "Full article loaded."
        });
      }
    } else {
      editor.value = "";
      setResult("No text found", "This page has no extractable article text.", null, {
        resetMetrics: true
      });
    }
  } catch (err) {
    setResult("Source error", err.message, null, {resetMetrics: true});
  } finally {
    updateDraftMeta();
  }
}

async function getToken() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["token"], (res) => {
      resolve(res.token || "");
    });
  });
}

async function scanArticle() {
  const scanBtn = document.getElementById("scanBtn");
  const text = document.getElementById("articleText").value.trim();

  if (!state.article.title && !state.article.url) {
    await loadArticleIntoEditor();
  }

  if (!text) {
    setResult("Missing text", "Select text on page or type text in editor before scan.", null, {
      resetMetrics: true
    });
    return;
  }

  const token = await getToken();
  if (!token) {
    setResult("Session expired", "Please login again.", null, {resetMetrics: true});
    return;
  }

  const payload = {
    title: state.article.title,
    url: state.article.url,
    text: text
  };

  scanBtn.disabled = true;
  scanBtn.innerText = "Analyzing...";

  try {
    const res = await fetch(API + "/check-news", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.status === 401) {
      forceLogoutWithMessage(data.msg || "Token expired or invalid. Please login again.");
      return;
    }
    if (!res.ok) {
      throw new Error(data.msg || "Scan failed");
    }

    state.lastEvidenceLinks = Array.isArray(data.evidence_links) ? data.evidence_links : [];
    state.lastGoogleLinks = Array.isArray(data.google_factcheck_links) ? data.google_factcheck_links : [];
    setResult(data.label, data.reason, data.score, {
      fromScan: true,
      scrapingScore: data.scraping_score,
      googleScore: data.google_factcheck_score,
      evidenceCount: data.evidence_count,
      claimsCount: data.google_claims_count,
      reviewCount: data.google_review_count,
      hint: `Scan complete • ${new Date().toLocaleTimeString()}`
    });
    renderEvidenceLinks([...state.lastEvidenceLinks, ...state.lastGoogleLinks].slice(0, 5));
    await loadHistory();
  } catch (err) {
    setResult("Scan failed", err.message, null, {resetMetrics: true});
  } finally {
    scanBtn.disabled = false;
    scanBtn.innerText = "Analyze Text";
  }
}

function safeShortText(text, maxLen = 110) {
  if (!text) {
    return "";
  }
  return text.length > maxLen ? `${text.substring(0, maxLen)}...` : text;
}

function formatHistoryTime(raw) {
  if (!raw) {
    return "";
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }
  return parsed.toLocaleString();
}

function renderHistory(items) {
  const root = document.getElementById("historyList");
  root.innerHTML = "";

  if (!Array.isArray(items) || items.length === 0) {
    root.innerHTML = `<p class="history-empty">No previous scans yet.</p>`;
    return;
  }

  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "history-item";
    card.dataset.tone = toneFromScore(typeof item.score === "number" ? item.score : 0, false);

    const top = document.createElement("div");
    top.className = "history-top";

    const title = document.createElement("p");
    title.className = "history-title";
    title.innerText = safeShortText(item.title || "Untitled claim", 120);

    const status = document.createElement("span");
    status.className = "history-status";
    status.innerText = item.label || "Unknown";

    top.appendChild(title);
    top.appendChild(status);

    const chips = document.createElement("div");
    chips.className = "history-chip-row";

    [
      `Final ${typeof item.score === "number" ? item.score.toFixed(2) : "-"}/10`,
      `Scrape ${typeof item.scraping_score === "number" ? item.scraping_score.toFixed(2) : "-"}/10`,
      `Google ${typeof item.google_factcheck_score === "number" ? item.google_factcheck_score.toFixed(2) : "-"}/10`,
      formatHistoryTime(item.time)
    ].forEach((text) => {
      const chip = document.createElement("span");
      chip.className = "history-chip";
      chip.innerText = text;
      chips.appendChild(chip);
    });

    const reason = document.createElement("p");
    reason.className = "history-reason";
    reason.innerText = item.reason || "No report available.";

    card.appendChild(top);
    card.appendChild(chips);
    card.appendChild(reason);

    const combinedLinks = [
      ...(Array.isArray(item.evidence_links) ? item.evidence_links : []),
      ...(Array.isArray(item.google_factcheck_links) ? item.google_factcheck_links : [])
    ].slice(0, 3);

    if (combinedLinks.length > 0) {
      const row = document.createElement("div");
      row.className = "history-link-row";
      combinedLinks.forEach((link) => {
        const a = document.createElement("a");
        a.className = "history-link-chip";
        a.href = link;
        a.target = "_blank";
        a.rel = "noreferrer";
        a.innerText = shortDomain(link) || safeShortText(link, 44);
        row.appendChild(a);
      });
      card.appendChild(row);
    }

    root.appendChild(card);
  });
}

async function loadHistory() {
  const token = await getToken();
  const root = document.getElementById("historyList");
  if (!token) {
    root.innerHTML = `<p class="history-empty">Login to load history.</p>`;
    return;
  }

  try {
    const res = await fetch(API + "/history", {
      method: "GET",
      headers: {"Authorization": "Bearer " + token}
    });
    const data = await res.json();

    if (res.status === 401) {
      forceLogoutWithMessage(data.msg || "Session expired. Please login again.");
      return;
    }
    if (!res.ok) {
      throw new Error(data.msg || "Could not load history");
    }
    renderHistory(data);
  } catch (err) {
    root.innerHTML = `<p class="history-empty">History load failed: ${err.message}</p>`;
  }
}
