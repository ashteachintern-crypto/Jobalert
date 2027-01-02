import { randomBytes } from "node:crypto";
import { del, get, head, list, put } from "@vercel/blob";
import { metric } from "@vercel/functions";

const VALID_TYPES = new Set(["text", "email", "tel", "url", "textarea", "file"]);
const FIELD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const RESUME_PATH_PATTERN = /^resumes\/[A-Za-z0-9._-]{1,240}$/;
const APPLICATION_ID_PATTERN = /^[0-9]+-[0-9a-f]{8}$/;
const MAX_BODY_BYTES = 65536;
const SAFE_DOWNLOAD_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const INLINE_VIEW_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function isSafeResumePath(pathname) {
  return (
    typeof pathname === "string" &&
    RESUME_PATH_PATTERN.test(pathname) &&
    !pathname.includes("..")
  );
}

function sanitizeFilename(name) {
  const cleaned = String(name || "resume")
    .replace(/[\r\n"/\\<>:*?|]+/g, "_")
    .trim()
    .slice(0, 180);
  return cleaned || "resume";
}

async function normalizeApplicationPayload(input) {
  if (!input || typeof input !== "object") return null;

  const formTitle =
    typeof input.formTitle === "string" ? input.formTitle.slice(0, 120) : "";

  if (
    !Array.isArray(input.fields) ||
    input.fields.length === 0 ||
    input.fields.length > 30
  ) {
    return null;
  }

  const fields = [];
  const fieldIds = new Set();
  for (const field of input.fields) {
    if (
      !field ||
      typeof field !== "object" ||
      typeof field.id !== "string" ||
      !FIELD_ID_PATTERN.test(field.id) ||
      fieldIds.has(field.id) ||
      typeof field.label !== "string" ||
      field.label.length > 120 ||
      !VALID_TYPES.has(field.type)
    ) {
      return null;
    }
    fieldIds.add(field.id);
    fields.push({ id: field.id, label: field.label, type: field.type });
  }

  if (!input.values || typeof input.values !== "object" || Array.isArray(input.values)) {
    return null;
  }

  const values = {};
  for (const field of fields) {
    const rawValue = input.values[field.id];
    if (rawValue === undefined || rawValue === null || rawValue === "") continue;

    if (field.type === "file") {
      if (typeof rawValue === "string") {
        values[field.id] = rawValue.slice(0, 255);
      } else if (
        typeof rawValue === "object" &&
        typeof rawValue.name === "string" &&
        rawValue.name.length > 0 &&
        rawValue.name.length <= 255 &&
        isSafeResumePath(rawValue.pathname)
      ) {
        const meta = await head(rawValue.pathname).catch(() => null);
        if (!meta) return null;
        values[field.id] = {
          name: rawValue.name,
          pathname: meta.pathname,
          size: meta.size,
          contentType: meta.contentType,
        };
      } else {
        return null;
      }
      continue;
    }

    if (typeof rawValue !== "string" || rawValue.length > 5000) return null;
    values[field.id] = rawValue;
  }

  return { formTitle, fields, values };
}

async function listAllApplicationBlobs() {
  const blobs = [];
  let cursor;
  for (let page = 0; page < 5; page++) {
    const res = await list({ prefix: "applications/", limit: 1000, cursor });
    blobs.push(...res.blobs);
    if (!res.hasMore || !res.cursor) break;
    cursor = res.cursor;
  }
  blobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  return blobs;
}

async function handleResumeDownload(url) {
  const resumePath = url.searchParams.get("resume") || "";
  if (!isSafeResumePath(resumePath)) {
    metric("applications.resume", 1, { outcome: "invalid" });
    return json({ error: "Invalid resume path." }, 400);
  }

  const result = await get(resumePath, { access: "private" });
  if (!result || result.statusCode !== 200) {
    metric("applications.resume", 1, { outcome: "not_found" });
    return json({ error: "Resume not found." }, 404);
  }

  const rawType = (result.blob.contentType || "").split(";")[0].trim().toLowerCase();
  const contentType = SAFE_DOWNLOAD_TYPES.has(rawType)
    ? rawType
    : "application/octet-stream";
  const forceDownload = url.searchParams.get("download") === "1";
  const disposition =
    !forceDownload && INLINE_VIEW_TYPES.has(contentType) ? "inline" : "attachment";
  const filename = sanitizeFilename(
    url.searchParams.get("name") || resumePath.split("/").pop(),
  );

  metric("applications.resume", 1, { outcome: "success" });
  return new Response(result.stream, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function GET(request) {
  const startedAt = performance.now();
  const url = new URL(request.url);
  if (url.searchParams.has("resume")) {
    try {
      return await handleResumeDownload(url);
    } catch (error) {
      console.error("Failed to stream resume:", error);
      metric("applications.resume", 1, { outcome: "error" });
      return json({ error: "Could not download resume." }, 500);
    } finally {
      metric("applications.duration_ms", performance.now() - startedAt, { method: "GET_RESUME" });
    }
  }

  try {
    const requestedLimit = Number.parseInt(url.searchParams.get("limit") || "50", 10);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50;

    const allBlobs = await listAllApplicationBlobs();
    const slice = allBlobs.slice(0, limit);
    const applications = [];

    for (let i = 0; i < slice.length; i += 10) {
      const batch = slice.slice(i, i + 10);
      const records = await Promise.all(
        batch.map(async (blob) => {
          try {
            const res = await get(blob.pathname, { access: "private" });
            if (!res || res.statusCode !== 200) return null;
            return JSON.parse(await new Response(res.stream).text());
          } catch {
            return null;
          }
        }),
      );
      for (const record of records) {
        if (record) applications.push(record);
      }
    }

    applications.sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
    );

    metric("applications.listed", 1, { outcome: "success" });
    return json(
      { applications, total: allBlobs.length },
      200,
      { "Cache-Control": "no-store" },
    );
  } catch (error) {
    console.error("Failed to list applications:", error);
    metric("applications.listed", 1, { outcome: "error" });
    return json({ error: "Could not load applications." }, 500);
  } finally {
    metric("applications.duration_ms", performance.now() - startedAt, { method: "GET" });
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      metric("applications.submitted", 1, { outcome: "too_large" });
      return json({ error: "Submission is too large." }, 413);
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      metric("applications.submitted", 1, { outcome: "invalid" });
      return json({ error: "Invalid JSON payload." }, 400);
    }

    const normalized = await normalizeApplicationPayload(parsed);
    if (!normalized) {
      metric("applications.submitted", 1, { outcome: "invalid" });
      return json({ error: "Invalid application details." }, 400);
    }

    const submittedAt = new Date().toISOString();
    const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
    const record = {
      id,
      ...normalized,
      submittedAt,
    };

    await put(`applications/${id}.json`, JSON.stringify(record), {
      access: "private",
      contentType: "application/json; charset=utf-8",
      addRandomSuffix: false,
      allowOverwrite: false,
      cacheControlMaxAge: 31536000,
    });

    metric("applications.submitted", 1, { outcome: "created" });
    return json({ id, submittedAt }, 201);
  } catch (error) {
    console.error("Failed to save application:", error);
    metric("applications.submitted", 1, { outcome: "error" });
    return json({ error: "Could not submit application." }, 500);
  } finally {
    metric("applications.duration_ms", performance.now() - startedAt, { method: "POST" });
  }
}

export async function DELETE(request) {
  const startedAt = performance.now();
  try {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!APPLICATION_ID_PATTERN.test(id)) {
      metric("applications.deleted", 1, { outcome: "invalid" });
      return json({ error: "Invalid application ID." }, 400);
    }

    const appPath = `applications/${id}.json`;
    const toDelete = [appPath];
    const existing = await get(appPath, { access: "private" }).catch(() => null);
    if (existing?.statusCode === 200) {
      try {
        const record = JSON.parse(await new Response(existing.stream).text());
        for (const val of Object.values(record?.values || {})) {
          if (val && typeof val === "object" && isSafeResumePath(val.pathname)) {
            toDelete.push(val.pathname);
          }
        }
      } catch {
        // Still delete the application JSON blob even if its body could not be parsed.
      }
    }

    await del(toDelete);
    metric("applications.deleted", 1, { outcome: "success" });
    return json({ deleted: id }, 200);
  } catch (error) {
    console.error("Failed to delete application:", error);
    metric("applications.deleted", 1, { outcome: "error" });
    return json({ error: "Could not delete application." }, 500);
  } finally {
    metric("applications.duration_ms", performance.now() - startedAt, { method: "DELETE" });
  }
}
