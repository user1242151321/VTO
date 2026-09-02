const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

const DEFAULT_RELEASE_POLICY = {
  latestVersion: "4.2.3",
  minimumVersion: "4.0.0",
  blockedVersions: [],
  updateMessage: "",
  updateUrl: "",
  updateObjectKey: "",
  updateFilename: ""
};

const UPDATE_TICKET_TTL_SECONDS = 180;

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch (_) {
    return {};
  }
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function randomChars(length) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

function generateLicenseKey() {
  return `VTO-${randomChars(4)}-${randomChars(4)}-${randomChars(4)}-${randomChars(4)}-${randomChars(4)}`;
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function nowIso() {
  return new Date().toISOString();
}

function expired(record) {
  if (!record.expiresAt) return false;
  const when = new Date(record.expiresAt).getTime();
  return Number.isFinite(when) && Date.now() > when;
}

function adminAuthorized(request, env) {
  const expected = `Bearer ${env.ADMIN_SECRET || ""}`;
  return Boolean(env.ADMIN_SECRET) &&
    request.headers.get("Authorization") === expected;
}

function parseVersion(version) {
  const parts = String(version || "0.0.0")
    .replace(/^v/i, "")
    .split(".")
    .slice(0, 3)
    .map(part => Number(String(part).match(/^\d+/)?.[0] || 0));

  while (parts.length < 3) parts.push(0);
  return parts;
}

function compareVersions(a, b) {
  const av = parseVersion(a);
  const bv = parseVersion(b);

  for (let i = 0; i < 3; i++) {
    if (av[i] > bv[i]) return 1;
    if (av[i] < bv[i]) return -1;
  }

  return 0;
}

function majorVersion(version) {
  return parseVersion(version)[0];
}

async function getReleasePolicy(env) {
  const raw = await env.LICENSES.get("config:release-policy");
  if (!raw) return { ...DEFAULT_RELEASE_POLICY };

  try {
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_RELEASE_POLICY,
      ...parsed,
      blockedVersions: Array.isArray(parsed.blockedVersions)
        ? parsed.blockedVersions
        : []
    };
  } catch (_) {
    return { ...DEFAULT_RELEASE_POLICY };
  }
}

async function setReleasePolicy(env, policy) {
  const clean = {
    latestVersion: String(policy.latestVersion || DEFAULT_RELEASE_POLICY.latestVersion).trim(),
    minimumVersion: String(policy.minimumVersion || DEFAULT_RELEASE_POLICY.minimumVersion).trim(),
    blockedVersions: Array.isArray(policy.blockedVersions)
      ? policy.blockedVersions.map(x => String(x).trim()).filter(Boolean)
      : [],
    updateMessage: String(policy.updateMessage || "").trim().slice(0, 500),
    updateUrl: String(policy.updateUrl || "").trim().slice(0, 1000),
    updateObjectKey: String(policy.updateObjectKey || "").trim().slice(0, 500),
    updateFilename: String(policy.updateFilename || "").trim().slice(0, 250)
  };

  await env.LICENSES.put("config:release-policy", JSON.stringify(clean));
  return clean;
}

function versionDecision(record, extensionVersion, policy) {
  const version = String(extensionVersion || "0.0.0");
  const currentMajor = majorVersion(version);
  const maxMajor = Number.isFinite(Number(record.maxMajorVersion))
    ? Number(record.maxMajorVersion)
    : 4; // backward compatibility for existing V4 licenses

  const blocked = policy.blockedVersions.includes(version);
  const belowMinimum = compareVersions(version, policy.minimumVersion) < 0;
  const updateAvailable = compareVersions(version, policy.latestVersion) < 0;

  if (blocked || belowMinimum) {
    return {
      ok: false,
      code: "update_required",
      message:
        policy.updateMessage ||
        `Version ${version} is no longer allowed. Update to ${policy.latestVersion}.`,
      updateRequired: true,
      updateAvailable: true,
      latestVersion: policy.latestVersion,
      minimumVersion: policy.minimumVersion,
      updateMessage: policy.updateMessage || "",
      updateUrl: policy.updateUrl || "",
      updateObjectKey: policy.updateObjectKey || "",
      updateDownloadReady: Boolean(policy.updateObjectKey),
      maxMajorVersion: maxMajor
    };
  }

  if (currentMajor > maxMajor) {
    return {
      ok: false,
      code: "version_not_allowed",
      message: `This license includes access through V${maxMajor}.`,
      updateRequired: false,
      updateAvailable,
      latestVersion: policy.latestVersion,
      minimumVersion: policy.minimumVersion,
      updateMessage: policy.updateMessage || "",
      updateUrl: policy.updateUrl || "",
      updateObjectKey: policy.updateObjectKey || "",
      updateDownloadReady: Boolean(policy.updateObjectKey),
      maxMajorVersion: maxMajor
    };
  }

  return {
    ok: true,
    updateRequired: false,
    updateAvailable,
    latestVersion: policy.latestVersion,
    minimumVersion: policy.minimumVersion,
    updateMessage: policy.updateMessage || "",
    updateUrl: policy.updateUrl || "",
    updateObjectKey: policy.updateObjectKey || "",
    updateDownloadReady: Boolean(policy.updateObjectKey),
    maxMajorVersion: maxMajor
  };
}

async function saveRecord(env, keyHash, record) {
  await env.LICENSES.put(`license:${keyHash}`, JSON.stringify(record));
  await env.LICENSES.put(`id:${record.licenseId}`, keyHash);
}

async function getRecordByHash(env, keyHash) {
  const raw = await env.LICENSES.get(`license:${keyHash}`);
  return raw ? JSON.parse(raw) : null;
}

async function getRecordById(env, licenseId) {
  const keyHash = await env.LICENSES.get(`id:${licenseId}`);
  if (!keyHash) return { keyHash: null, record: null };

  return {
    keyHash,
    record: await getRecordByHash(env, keyHash)
  };
}

function publicRecord(record) {
  return {
    licenseId: record.licenseId,
    label: record.label || null,
    maskedKey: record.maskedKey,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt || null,
    maxDevices: record.maxDevices,
    activeDevices: Array.isArray(record.devices) ? record.devices.length : 0,
    revoked: Boolean(record.revoked),
    maxMajorVersion:
      Number.isFinite(Number(record.maxMajorVersion))
        ? Number(record.maxMajorVersion)
        : 4
  };
}

async function createLicense(request, env) {
  if (!adminAuthorized(request, env)) {
    return json({ error: "unauthorized", message: "Invalid admin secret." }, 401);
  }

  const body = await readJson(request);
  const maxDevices = Math.max(1, Math.min(25, Number(body.maxDevices) || 1));
  const days = Math.max(0, Number(body.days) || 0);
  const label = String(body.label || "").trim().slice(0, 120) || null;
  const maxMajorVersion = Math.max(
    4,
    Math.min(999, Number(body.maxMajorVersion) || 4)
  );

  let key, keyHash;
  do {
    key = generateLicenseKey();
    keyHash = await sha256(key);
  } while (await getRecordByHash(env, keyHash));

  const created = new Date();
  const expiresAt = days > 0
    ? new Date(created.getTime() + days * 86400000).toISOString()
    : null;

  const record = {
    licenseId: crypto.randomUUID(),
    label,
    maskedKey: `${key.slice(0, 8)}••••${key.slice(-4)}`,
    createdAt: created.toISOString(),
    expiresAt,
    maxDevices,
    maxMajorVersion,
    revoked: false,
    devices: []
  };

  await saveRecord(env, keyHash, record);

  // Full key is only returned on creation.
  return json({
    ok: true,
    key,
    ...publicRecord(record)
  });
}

async function activate(request, env) {
  const body = await readJson(request);
  const key = String(body.key || "").trim().toUpperCase();
  const deviceId = String(body.deviceId || "").trim();
  const extensionVersion = String(body.extensionVersion || "0.0.0");

  if (!key || !deviceId) {
    return json({ code: "bad_request", message: "Key and deviceId are required." }, 400);
  }

  const keyHash = await sha256(key);
  const record = await getRecordByHash(env, keyHash);

  if (!record) {
    return json({ code: "invalid_key", message: "Invalid license key." }, 403);
  }

  if (record.revoked) {
    return json({ code: "revoked", message: "This license has been revoked." }, 403);
  }

  if (expired(record)) {
    return json({ code: "expired", message: "This license has expired." }, 403);
  }

  const policy = await getReleasePolicy(env);
  const version = versionDecision(record, extensionVersion, policy);

  if (!version.ok) {
    return json(version, 403);
  }

  record.devices = Array.isArray(record.devices) ? record.devices : [];

  let device = record.devices.find(d => d.deviceId === deviceId);

  if (!device && record.devices.length >= record.maxDevices) {
    return json({
      code: "device_limit",
      message: `This license is limited to ${record.maxDevices} device(s).`
    }, 403);
  }

  const activationToken = randomToken();
  const tokenHash = await sha256(activationToken);

  if (device) {
    device.tokenHash = tokenHash;
    device.lastSeenAt = nowIso();
    device.extensionVersion = extensionVersion;
  } else {
    device = {
      deviceId,
      tokenHash,
      activatedAt: nowIso(),
      lastSeenAt: nowIso(),
      extensionVersion
    };
    record.devices.push(device);
  }

  await saveRecord(env, keyHash, record);

  return json({
    ok: true,
    licenseId: record.licenseId,
    activationToken,
    label: record.label || null,
    expiresAt: record.expiresAt || null,
    maxDevices: record.maxDevices,
    ...version
  });
}

async function validate(request, env) {
  const body = await readJson(request);
  const licenseId = String(body.licenseId || "").trim();
  const deviceId = String(body.deviceId || "").trim();
  const token = String(body.activationToken || "").trim();
  const extensionVersion = String(body.extensionVersion || "0.0.0");

  if (!licenseId || !deviceId || !token) {
    return json({ code: "bad_request", message: "Missing license validation fields." }, 400);
  }

  const found = await getRecordById(env, licenseId);
  const record = found.record;

  if (!record) {
    return json({ code: "not_found", message: "License not found." }, 403);
  }

  if (record.revoked) {
    return json({ code: "revoked", message: "This license has been revoked." }, 403);
  }

  if (expired(record)) {
    return json({ code: "expired", message: "This license has expired." }, 403);
  }

  const device = (record.devices || []).find(d => d.deviceId === deviceId);
  if (!device) {
    return json({ code: "device_not_activated", message: "This device is not activated." }, 403);
  }

  const tokenHash = await sha256(token);
  if (tokenHash !== device.tokenHash) {
    return json({ code: "invalid_token", message: "Invalid activation token." }, 403);
  }

  const policy = await getReleasePolicy(env);
  const version = versionDecision(record, extensionVersion, policy);

  if (!version.ok) {
    return json(version, 403);
  }

  device.lastSeenAt = nowIso();
  device.extensionVersion = extensionVersion;
  await saveRecord(env, found.keyHash, record);

  return json({
    ok: true,
    valid: true,
    label: record.label || null,
    expiresAt: record.expiresAt || null,
    maxDevices: record.maxDevices,
    ...version
  });
}


async function authorizeUpdateDevice(body, env) {
  const licenseId = String(body.licenseId || "").trim();
  const deviceId = String(body.deviceId || "").trim();
  const token = String(body.activationToken || "").trim();

  if (!licenseId || !deviceId || !token) {
    return {
      ok: false,
      response: json({
        code: "bad_request",
        message: "Missing license update authorization fields."
      }, 400)
    };
  }

  const found = await getRecordById(env, licenseId);
  const record = found.record;

  if (!record) {
    return {
      ok: false,
      response: json({ code: "not_found", message: "License not found." }, 403)
    };
  }

  if (record.revoked) {
    return {
      ok: false,
      response: json({ code: "revoked", message: "This license has been revoked." }, 403)
    };
  }

  if (expired(record)) {
    return {
      ok: false,
      response: json({ code: "expired", message: "This license has expired." }, 403)
    };
  }

  const device = (record.devices || []).find(d => d.deviceId === deviceId);
  if (!device) {
    return {
      ok: false,
      response: json({
        code: "device_not_activated",
        message: "This device is not activated."
      }, 403)
    };
  }

  const tokenHash = await sha256(token);
  if (tokenHash !== device.tokenHash) {
    return {
      ok: false,
      response: json({ code: "invalid_token", message: "Invalid activation token." }, 403)
    };
  }

  return { ok: true, found, record, device };
}

function safeDownloadFilename(policy) {
  const configured = String(policy.updateFilename || "").trim();
  const fromObject = String(policy.updateObjectKey || "")
    .split("/")
    .pop()
    .trim();

  const name = configured || fromObject || "VTO_Watcher_Update.zip";
  return name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 180);
}

async function createUpdateTicket(request, env) {
  const body = await readJson(request);
  const auth = await authorizeUpdateDevice(body, env);
  if (!auth.ok) return auth.response;

  const policy = await getReleasePolicy(env);

  if (!policy.updateObjectKey) {
    return json({
      code: "update_not_configured",
      message: "The owner has not attached an update package yet."
    }, 404);
  }

  if (!env.UPDATES) {
    return json({
      code: "r2_not_bound",
      message: "The private update bucket is not connected to the Worker."
    }, 500);
  }

  // A V4-only key can download V4.x, but not a future V5 package.
  const maxMajor = Number.isFinite(Number(auth.record.maxMajorVersion))
    ? Number(auth.record.maxMajorVersion)
    : 4;

  if (majorVersion(policy.latestVersion) > maxMajor) {
    return json({
      code: "version_not_allowed",
      message: `This license includes access through V${maxMajor}.`
    }, 403);
  }

  // Confirm the private object exists before issuing a ticket.
  const object = await env.UPDATES.head(policy.updateObjectKey);
  if (!object) {
    return json({
      code: "update_package_missing",
      message: `Update package not found in R2: ${policy.updateObjectKey}`
    }, 404);
  }

  const ticket = randomToken();
  const ticketHash = await sha256(ticket);
  const filename = safeDownloadFilename(policy);

  await env.LICENSES.put(
    `download-ticket:${ticketHash}`,
    JSON.stringify({
      licenseId: auth.record.licenseId,
      objectKey: policy.updateObjectKey,
      filename,
      latestVersion: policy.latestVersion,
      createdAt: nowIso()
    }),
    { expirationTtl: UPDATE_TICKET_TTL_SECONDS }
  );

  const url = new URL(request.url);
  const downloadUrl =
    `${url.origin}/download-update?ticket=${encodeURIComponent(ticket)}`;

  return json({
    ok: true,
    latestVersion: policy.latestVersion,
    filename,
    expiresInSeconds: UPDATE_TICKET_TTL_SECONDS,
    downloadUrl
  });
}

async function downloadUpdate(request, env) {
  if (!env.UPDATES) {
    return json({
      code: "r2_not_bound",
      message: "The private update bucket is not connected to the Worker."
    }, 500);
  }

  const url = new URL(request.url);
  const ticket = String(url.searchParams.get("ticket") || "").trim();

  if (!ticket) {
    return json({ code: "missing_ticket", message: "Download ticket required." }, 400);
  }

  const ticketHash = await sha256(ticket);
  const ticketKey = `download-ticket:${ticketHash}`;
  const raw = await env.LICENSES.get(ticketKey);

  if (!raw) {
    return json({
      code: "invalid_or_expired_ticket",
      message: "This download link is invalid or expired."
    }, 403);
  }

  let ticketData;
  try {
    ticketData = JSON.parse(raw);
  } catch (_) {
    await env.LICENSES.delete(ticketKey);
    return json({ code: "invalid_ticket", message: "Invalid download ticket." }, 403);
  }

  // Consume before streaming, making this a short-lived one-use link.
  await env.LICENSES.delete(ticketKey);

  const object = await env.UPDATES.get(ticketData.objectKey);
  if (!object) {
    return json({
      code: "update_package_missing",
      message: "The update package is no longer available."
    }, 404);
  }

  const filename = String(ticketData.filename || "VTO_Watcher_Update.zip")
    .replace(/["\r\n]/g, "_");

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", headers.get("Content-Type") || "application/zip");
  headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  headers.set("Cache-Control", "private, no-store, max-age=0");
  headers.set("X-Content-Type-Options", "nosniff");
  if (object.size != null) headers.set("Content-Length", String(object.size));

  return new Response(object.body, {
    status: 200,
    headers
  });
}

async function deactivate(request, env) {
  const body = await readJson(request);
  const licenseId = String(body.licenseId || "").trim();
  const deviceId = String(body.deviceId || "").trim();
  const token = String(body.activationToken || "").trim();

  const found = await getRecordById(env, licenseId);
  const record = found.record;

  if (!record) return json({ ok: true });

  const device = (record.devices || []).find(d => d.deviceId === deviceId);
  if (!device) return json({ ok: true });

  const tokenHash = await sha256(token);
  if (tokenHash !== device.tokenHash) {
    return json({ code: "invalid_token", message: "Invalid activation token." }, 403);
  }

  record.devices = record.devices.filter(d => d.deviceId !== deviceId);
  await saveRecord(env, found.keyHash, record);

  return json({ ok: true });
}

async function findAdminRecord(body, env) {
  if (body.licenseId) {
    return getRecordById(env, String(body.licenseId));
  }

  if (body.key) {
    const keyHash = await sha256(String(body.key).trim().toUpperCase());
    return { keyHash, record: await getRecordByHash(env, keyHash) };
  }

  return { keyHash: null, record: null };
}

async function requireAdmin(request, env) {
  if (!adminAuthorized(request, env)) {
    return json({ error: "unauthorized", message: "Invalid admin secret." }, 401);
  }
  return null;
}

async function revokeLicense(request, env, revoked) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const body = await readJson(request);
  const found = await findAdminRecord(body, env);

  if (!found.record) {
    return json({ code: "not_found", message: "License not found." }, 404);
  }

  found.record.revoked = revoked;
  await saveRecord(env, found.keyHash, found.record);

  return json({ ok: true, ...publicRecord(found.record) });
}

async function resetDevices(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const body = await readJson(request);
  const found = await findAdminRecord(body, env);

  if (!found.record) {
    return json({ code: "not_found", message: "License not found." }, 404);
  }

  found.record.devices = [];
  await saveRecord(env, found.keyHash, found.record);

  return json({ ok: true, ...publicRecord(found.record) });
}

async function extendLicense(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const body = await readJson(request);
  const found = await findAdminRecord(body, env);

  if (!found.record) {
    return json({ code: "not_found", message: "License not found." }, 404);
  }

  if (body.lifetime === true) {
    found.record.expiresAt = null;
  } else {
    const days = Math.max(1, Number(body.days) || 30);
    const currentExpiry = found.record.expiresAt
      ? new Date(found.record.expiresAt).getTime()
      : 0;
    const base = Math.max(Date.now(), Number.isFinite(currentExpiry) ? currentExpiry : 0);
    found.record.expiresAt = new Date(base + days * 86400000).toISOString();
  }

  await saveRecord(env, found.keyHash, found.record);
  return json({ ok: true, ...publicRecord(found.record) });
}

async function setVersionAccess(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const body = await readJson(request);
  const found = await findAdminRecord(body, env);

  if (!found.record) {
    return json({ code: "not_found", message: "License not found." }, 404);
  }

  found.record.maxMajorVersion = Math.max(
    4,
    Math.min(999, Number(body.maxMajorVersion) || 4)
  );

  await saveRecord(env, found.keyHash, found.record);
  return json({ ok: true, ...publicRecord(found.record) });
}

async function listLicenses(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const listed = await env.LICENSES.list({ prefix: "license:", limit: 1000 });
  const results = [];

  for (const item of listed.keys) {
    const raw = await env.LICENSES.get(item.name);
    if (!raw) continue;
    try {
      results.push(publicRecord(JSON.parse(raw)));
    } catch (_) {}
  }

  results.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return json({ ok: true, licenses: results });
}

async function adminGetReleasePolicy(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  return json({
    ok: true,
    policy: await getReleasePolicy(env)
  });
}

async function adminSetReleasePolicy(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const body = await readJson(request);
  const policy = await setReleasePolicy(env, body);

  return json({ ok: true, policy });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (request.method === "POST" && path === "/activate") {
        return activate(request, env);
      }

      if (request.method === "POST" && path === "/validate") {
        return validate(request, env);
      }

      if (request.method === "POST" && path === "/deactivate") {
        return deactivate(request, env);
      }

      if (request.method === "POST" && path === "/update-ticket") {
        return createUpdateTicket(request, env);
      }

      if (request.method === "GET" && path === "/download-update") {
        return downloadUpdate(request, env);
      }

      if (request.method === "POST" && path === "/admin/create") {
        return createLicense(request, env);
      }

      if (request.method === "POST" && path === "/admin/revoke") {
        return revokeLicense(request, env, true);
      }

      if (request.method === "POST" && path === "/admin/unrevoke") {
        return revokeLicense(request, env, false);
      }

      if (request.method === "POST" && path === "/admin/reset-devices") {
        return resetDevices(request, env);
      }

      if (request.method === "POST" && path === "/admin/extend") {
        return extendLicense(request, env);
      }

      if (request.method === "POST" && path === "/admin/set-version-access") {
        return setVersionAccess(request, env);
      }

      if (request.method === "GET" && path === "/admin/list") {
        return listLicenses(request, env);
      }

      if (request.method === "GET" && path === "/admin/release-policy") {
        return adminGetReleasePolicy(request, env);
      }

      if (request.method === "POST" && path === "/admin/release-policy") {
        return adminSetReleasePolicy(request, env);
      }

      if (request.method === "GET" && path === "/health") {
        return json({
          ok: true,
          service: "VTO License Server",
          serverVersion: "2.1-r2-updates"
        });
      }

      return json({ error: "not_found" }, 404);
    } catch (err) {
      console.error(err);
      return json({
        error: "internal_error",
        message: "Unexpected server error."
      }, 500);
    }
  }
};