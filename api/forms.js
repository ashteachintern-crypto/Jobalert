import { createHash, randomBytes } from "node:crypto";
import { get, put } from "@vercel/blob";
import { metric } from "@vercel/functions";

const VALID_TYPES = new Set(["text", "email", "tel", "url", "textarea", "file"]);
const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MAX_BODY_BYTES = 32768;
const SHORT_ID_PATTERN = /^[0-9A-Za-z]{4,16}$/;
const FIELD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function normalizeForm(input) {
  if (!input || typeof input !== "object") return null;
  if (typeof input.title !== "string" || input.title.length > 120) return null;
  if (typeof input.description !== "string" || input.description.length > 2000) return null;
  if (!Array.isArray(input.fields) || input.fields.length === 0 || input.fields.length > 30) {
    return null;
  }

  const seenIds = new Set();
  const fields = [];
  for (const field of input.fields) {
    if (
      !field ||
      typeof field !== "object" ||
      typeof field.id !== "string" ||
      !FIELD_ID_PATTERN.test(field.id) ||
      seenIds.has(field.id) ||
      typeof field.label !== "string" ||
      field.label.length > 120 ||
      !VALID_TYPES.has(field.type) ||
      typeof field.required !== "boolean" ||
      (field.placeholder !== undefined &&
        (typeof field.placeholder !== "string" || field.placeholder.length > 300)) ||
      (field.helpText !== undefined &&
        (typeof field.helpText !== "string" || field.helpText.length > 500)) ||
      (field.accept !== undefined &&
        (typeof field.accept !== "string" || field.accept.length > 200))
    ) {
      return null;
    }

    seenIds.add(field.id);
    const clean = {
      id: field.id,
      label: field.label,
      type: field.type,
      required: field.required,
    };
    if (field.placeholder) clean.placeholder = field.placeholder;
    if (field.helpText) clean.helpText = field.helpText;
    if (field.accept) clean.accept = field.accept;
    fields.push(clean);
  }

  return {
    title: input.title,
    description: input.description,
    fields,
  };
}

function toBase62(num, length) {
  let value = num;
  let out = "";
  for (let i = 0; i < length; i++) {
    out = BASE62[Number(value % 62n)] + out;
    value /= 62n;
  }
  return out;
}

function hashId(canonicalJson) {
  const digest = createHash("sha256").update(canonicalJson).digest();
  const num = (BigInt(digest.readUIntBE(0, 5)) & ((1n << 35n) - 1n));
  return toBase62(num, 6);
}

function randomId(length = 8) {
  const bytes = randomBytes(length);
  let out = "";
  for (const byte of bytes) out += BASE62[byte % 62];
  return out;
}

function blobPath(id) {
  return `forms/${id}.json`;
}

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!SHORT_ID_PATTERN.test(id)) {
      metric("forms.loaded", 1, { outcome: "invalid" });
      return json({ error: "Invalid form ID." }, 400);
    }

    const result = await get(blobPath(id), { access: "private" });
    if (!result || result.statusCode !== 200) {
      metric("forms.loaded", 1, { outcome: "not_found" });
      return json({ error: "Form not found." }, 404);
    }

    const text = await new Response(result.stream).text();
    const form = normalizeForm(JSON.parse(text));
    if (!form) {
      metric("forms.loaded", 1, { outcome: "invalid" });
      return json({ error: "Invalid form data." }, 404);
    }

    metric("forms.loaded", 1, { outcome: "success" });
    return json(form, 200, {
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  } catch (error) {
    console.error("Failed to load shared form:", error);
    metric("forms.loaded", 1, { outcome: "error" });
    return json({ error: "Could not load form." }, 500);
  } finally {
    metric("forms.duration_ms", performance.now() - startedAt, { method: "GET" });
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      metric("forms.saved", 1, { outcome: "too_large" });
      return json({ error: "Form is too large." }, 413);
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      metric("forms.saved", 1, { outcome: "invalid" });
      return json({ error: "Invalid JSON payload." }, 400);
    }

    const form = normalizeForm(parsed);
    if (!form) {
      metric("forms.saved", 1, { outcome: "invalid" });
      return json({ error: "Invalid form data." }, 400);
    }

    const canonicalJson = JSON.stringify(form);
    let id = hashId(canonicalJson);

    const existing = await get(blobPath(id), { access: "private" });
    if (existing?.statusCode === 200) {
      const existingText = await new Response(existing.stream).text();
      if (existingText === canonicalJson) {
        metric("forms.saved", 1, { outcome: "deduped" });
        return json({ id }, 200);
      }
      id = randomId(8);
    }

    try {
      await put(blobPath(id), canonicalJson, {
        access: "private",
        contentType: "application/json; charset=utf-8",
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: 31536000,
      });
    } catch (writeError) {
      const afterRace = await get(blobPath(id), { access: "private" }).catch(() => null);
      if (afterRace?.statusCode === 200) {
        const afterText = await new Response(afterRace.stream).text();
        if (afterText === canonicalJson) {
          metric("forms.saved", 1, { outcome: "deduped" });
          return json({ id }, 200);
        }
        id = randomId(8);
        await put(blobPath(id), canonicalJson, {
          access: "private",
          contentType: "application/json; charset=utf-8",
          addRandomSuffix: false,
          allowOverwrite: false,
          cacheControlMaxAge: 31536000,
        });
      } else {
        throw writeError;
      }
    }

    metric("forms.saved", 1, { outcome: "created" });
    return json({ id }, 201);
  } catch (error) {
    console.error("Failed to save shared form:", error);
    metric("forms.saved", 1, { outcome: "error" });
    return json({ error: "Could not save form link." }, 500);
  } finally {
    metric("forms.duration_ms", performance.now() - startedAt, { method: "POST" });
  }
}
