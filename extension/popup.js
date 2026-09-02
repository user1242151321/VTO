const messageEl = document.getElementById("message");
const activateBox = document.getElementById("activateBox");
const activeBox = document.getElementById("activeBox");
const keyInput = document.getElementById("licenseKey");
const activateBtn = document.getElementById("activateBtn");
const deactivateBtn = document.getElementById("deactivateBtn");
const openBtn = document.getElementById("openBtn");
const expiresEl = document.getElementById("expires");
const labelEl = document.getElementById("licenseLabel");
const deviceEl = document.getElementById("device");
const versionAccessEl = document.getElementById("versionAccess");
const currentVersionEl = document.getElementById("currentVersion");

const updateBox = document.getElementById("updateBox");
const updateHeading = document.getElementById("updateHeading");
const updateText = document.getElementById("updateText");
const updateBtn = document.getElementById("updateBtn");
const noUpdateUrl = document.getElementById("noUpdateUrl");
const copyStepsBtn = document.getElementById("copyStepsBtn");

let currentUpdateReady = false;

currentVersionEl.textContent = chrome.runtime.getManifest().version;

const UPDATE_STEPS = [
  "VTO Watcher manual update:",
  "1. Download the update ZIP.",
  "2. Extract it.",
  "3. Copy the files from the new extension folder over your existing VTO extension folder.",
  "4. Open chrome://extensions.",
  "5. Press Reload on VTO Watcher.",
  "6. Open the extension and confirm the new version is shown."
].join("\n");

function setMessage(text, good = false) {
  messageEl.textContent = text;
  messageEl.style.background = good ? "#065f46" : "#374151";
}

function formatExpiry(value) {
  if (!value) return "No expiration";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function showUpdate(status) {
  const required =
    Boolean(status?.updateRequired) ||
    status?.reason === "update_required";

  const available =
    required ||
    Boolean(status?.updateAvailable);

  if (!available) {
    updateBox.classList.add("hidden");
    updateBox.classList.remove("required");
    currentUpdateReady = false;
    return;
  }

  updateBox.classList.remove("hidden");
  updateBox.classList.toggle("required", required);

  updateHeading.textContent =
    required ? "⚠ UPDATE REQUIRED" : "⬆ UPDATE AVAILABLE";

  const parts = [];

  if (status.latestVersion) {
    parts.push(`Latest: v${status.latestVersion}.`);
  }

  if (status.updateMessage) {
    parts.push(status.updateMessage);
  } else {
    parts.push(
      required
        ? "This version has been disabled by the owner."
        : "A newer VTO Watcher version is available."
    );
  }

  updateText.textContent = parts.join(" ");

  currentUpdateReady = Boolean(status.updateDownloadReady);

  updateBtn.classList.remove("hidden");
  noUpdateUrl.classList.toggle("hidden", currentUpdateReady);

  if (!currentUpdateReady) {
    noUpdateUrl.textContent =
      "The owner has not attached an update ZIP in private R2 yet.";
  }
}

async function refreshStatus(force = true) {
  const status = await chrome.runtime.sendMessage({
    type: "licenseStatus",
    force
  });

  showUpdate(status);

  if (status.valid) {
    activateBox.classList.add("hidden");
    activeBox.classList.remove("hidden");

    setMessage(
      status.offlineGrace
        ? "LICENSE ACTIVE — temporary offline grace"
        : "LICENSE ACTIVE",
      true
    );

    expiresEl.textContent = formatExpiry(status.expiresAt);
    labelEl.textContent = status.label || "Active";
    deviceEl.textContent = (status.deviceId || "").slice(0, 8) || "—";

    const maxMajor = Number(status.maxMajorVersion || 4);
    versionAccessEl.textContent =
      maxMajor >= 99 ? "All future" : `Through V${maxMajor}`;
  } else {
    activeBox.classList.add("hidden");
    activateBox.classList.remove("hidden");

    if (status.reason === "setup_required") {
      setMessage("OWNER SETUP REQUIRED: configure license_config.js with your Worker URL.");
    } else if (status.reason === "expired") {
      setMessage("LICENSE EXPIRED");
    } else if (status.reason === "update_required") {
      setMessage(status.message || "UPDATE REQUIRED");
    } else if (status.reason === "version_not_allowed") {
      setMessage(status.message || "THIS LICENSE DOES NOT INCLUDE THIS VERSION");
    } else {
      setMessage(status.message || "LICENSE REQUIRED");
    }
  }
}

activateBtn.addEventListener("click", async () => {
  const key = keyInput.value.trim();

  if (!key) {
    setMessage("Enter a license key.");
    return;
  }

  activateBtn.disabled = true;
  setMessage("Activating…");

  const result = await chrome.runtime.sendMessage({
    type: "activateLicense",
    key
  });

  activateBtn.disabled = false;
  showUpdate(result);

  if (!result.ok || !result.valid) {
    setMessage(result.message || "Activation failed.");
    return;
  }

  keyInput.value = "";
  await refreshStatus(false);
});

keyInput.addEventListener("keydown", event => {
  if (event.key === "Enter") activateBtn.click();
});

deactivateBtn.addEventListener("click", async () => {
  deactivateBtn.disabled = true;
  setMessage("Deactivating…");
  await chrome.runtime.sendMessage({ type: "deactivateLicense" });
  deactivateBtn.disabled = false;
  await refreshStatus(false);
});

openBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://atoz.amazon.work/" });
});

updateBtn.addEventListener("click", async () => {
  updateBtn.disabled = true;
  const originalText = updateBtn.textContent;
  updateBtn.textContent = "Preparing secure download…";

  try {
    const result = await chrome.runtime.sendMessage({
      type: "downloadProtectedUpdate"
    });

    if (!result?.ok) {
      setMessage(result?.message || "Could not download update.");
      return;
    }

    updateBtn.textContent = "✅ DOWNLOAD STARTED";
    setTimeout(() => {
      updateBtn.textContent = originalText;
    }, 1800);
  } finally {
    updateBtn.disabled = false;
  }
});

copyStepsBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(UPDATE_STEPS);
    copyStepsBtn.textContent = "✅ STEPS COPIED";
    setTimeout(() => {
      copyStepsBtn.textContent = "📋 Copy update steps";
    }, 1500);
  } catch (_) {
    copyStepsBtn.textContent = "Could not copy";
  }
});

refreshStatus(true).catch(err => {
  setMessage(`License check failed: ${err.message || err}`);
});