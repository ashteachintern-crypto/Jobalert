import React, { useCallback, useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import SharedForm, { SharedFormPage } from "./SharedForm.jsx";

const STORAGE_KEYS = {
  form: "jobalert-form-config",
  applications: "jobalert-applications",
};

const defaultFields = [
  {
    id: "full-name",
    label: "Full name",
    type: "text",
    required: true,
    placeholder: "e.g. Alex Morgan",
  },
  {
    id: "phone",
    label: "Contact number",
    type: "tel",
    required: true,
    placeholder: "+1 (555) 000-0000",
  },
  {
    id: "email",
    label: "Email address",
    type: "email",
    required: true,
    placeholder: "you@example.com",
  },
  {
    id: "portfolio",
    label: "Portfolio / GitHub link",
    type: "url",
    required: false,
    placeholder: "https://",
    helpText: "Share your GitHub repository, portfolio, Google Drive link, or another accessible project link.",
  },
  {
    id: "about",
    label: "A little about you",
    type: "textarea",
    required: false,
    placeholder: "Tell us what kind of opportunity you are looking for...",
  },
  {
    id: "resume",
    label: "Upload your resume",
    type: "file",
    required: true,
    accept: ".pdf,.doc,.docx",
  },
];

const defaultForm = {
  title: "Job Alert – Your Daily Career Update!",
  description:
    "We share daily job vacancies and career opportunities to help you find your next opportunity.",
  fields: defaultFields,
};

const fieldTypes = [
  ["text", "Short answer"],
  ["email", "Email"],
  ["tel", "Phone number"],
  ["url", "Website / link"],
  ["textarea", "Long answer"],
  ["file", "File upload"],
];

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

const DEFAULT_FILE_ACCEPT = ".pdf,.doc,.docx";
const MAX_SHARE_RAW_BYTES = 32768;

function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function sameText(a, b) {
  return (a || "") === (b || "");
}

function isSameField(a, b) {
  return (
    a.id === b.id &&
    a.label === b.label &&
    a.type === b.type &&
    a.required === b.required &&
    sameText(a.placeholder, b.placeholder) &&
    sameText(a.helpText, b.helpText) &&
    sameText(a.accept, b.accept)
  );
}

function isDefaultFields(fields) {
  return (
    fields.length === defaultFields.length &&
    fields.every((field, index) => isSameField(field, defaultFields[index]))
  );
}

function isValidSharedForm(form) {
  const validTypes = new Set(fieldTypes.map(([type]) => type));
  const fieldIds = new Set();
  return Boolean(
    form &&
      typeof form.title === "string" &&
      form.title.length <= 120 &&
      typeof form.description === "string" &&
      form.description.length <= 2000 &&
      Array.isArray(form.fields) &&
      form.fields.length > 0 &&
      form.fields.length <= 30 &&
      form.fields.every((field) => {
        if (
          !field ||
          typeof field.id !== "string" ||
          !/^[A-Za-z0-9_-]{1,80}$/.test(field.id) ||
          fieldIds.has(field.id) ||
          typeof field.label !== "string" ||
          field.label.length > 120 ||
          (field.placeholder !== undefined &&
            (typeof field.placeholder !== "string" || field.placeholder.length > 300)) ||
          (field.helpText !== undefined &&
            (typeof field.helpText !== "string" || field.helpText.length > 500)) ||
          (field.accept !== undefined &&
            (typeof field.accept !== "string" || field.accept.length > 200)) ||
          !validTypes.has(field.type) ||
          typeof field.required !== "boolean"
        ) {
          return false;
        }
        fieldIds.add(field.id);
        return true;
      }),
  );
}

function packShareForm(form) {
  const encoder = new TextEncoder();
  const out = [];
  const pushVar = (value) => {
    let n = value;
    while (n >= 128) {
      out.push((n & 0x7f) | 0x80);
      n >>>= 7;
    }
    out.push(n);
  };
  const pushStr = (value) => {
    const bytes = encoder.encode(value || "");
    pushVar(bytes.length);
    for (const byte of bytes) out.push(byte);
  };

  const title = typeof form.title === "string" ? form.title : "";
  const description = typeof form.description === "string" ? form.description : "";
  const customTitle = title !== defaultForm.title;
  const customDesc = description !== defaultForm.description;
  const customFields = !isDefaultFields(form.fields);
  out.push((customTitle ? 1 : 0) | (customDesc ? 2 : 0) | (customFields ? 4 : 0));

  if (customTitle) pushStr(title);
  if (customDesc) pushStr(description);
  if (customFields) {
    pushVar(form.fields.length);
    for (const field of form.fields) {
      const baseIndex = defaultFields.findIndex((item) => item.id === field.id);
      if (baseIndex !== -1) {
        const base = defaultFields[baseIndex];
        const reqDiff = field.required !== base.required;
        const typeDiff = field.type !== base.type;
        const labelDiff = field.label !== base.label;
        const placeholderDiff = !sameText(field.placeholder, base.placeholder);
        const helpTextDiff = !sameText(field.helpText, base.helpText);
        const acceptDiff = !sameText(field.accept, base.accept);
        const mask =
          (reqDiff ? 1 : 0) |
          (typeDiff ? 2 : 0) |
          (labelDiff ? 4 : 0) |
          (placeholderDiff ? 8 : 0) |
          (helpTextDiff ? 16 : 0) |
          (acceptDiff ? 32 : 0);
        if (mask === 0) {
          out.push(0x80 | baseIndex);
        } else {
          out.push(0xc0 | baseIndex, mask);
          if (typeDiff) {
            const typeIndex = fieldTypes.findIndex(([type]) => type === field.type);
            if (typeIndex < 0) throw new Error("Invalid field type");
            out.push(typeIndex);
          }
          if (labelDiff) pushStr(field.label);
          if (placeholderDiff) pushStr(field.placeholder);
          if (helpTextDiff) pushStr(field.helpText);
          if (acceptDiff) pushStr(field.accept);
        }
        continue;
      }

      const typeIndex = fieldTypes.findIndex(([type]) => type === field.type);
      if (typeIndex < 0) throw new Error("Invalid field type");
      const hasPlaceholder = Boolean(field.placeholder);
      const hasHelpText = Boolean(field.helpText);
      const hasCustomAccept =
        field.type === "file"
          ? Boolean(field.accept && field.accept !== DEFAULT_FILE_ACCEPT)
          : Boolean(field.accept);
      out.push(
        (field.required ? 1 : 0) |
          (typeIndex << 1) |
          (hasPlaceholder ? 16 : 0) |
          (hasHelpText ? 32 : 0) |
          (hasCustomAccept ? 64 : 0),
      );
      pushStr(field.id);
      pushStr(field.label);
      if (hasPlaceholder) pushStr(field.placeholder);
      if (hasHelpText) pushStr(field.helpText);
      if (hasCustomAccept) pushStr(field.accept);
    }
  }
  return new Uint8Array(out);
}

function unpackShareForm(bytes) {
  if (!bytes.length || bytes.length > MAX_SHARE_RAW_BYTES) {
    throw new Error("Invalid form payload");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let offset = 0;

  const readByte = () => {
    if (offset >= bytes.length) throw new Error("Unexpected end of form data");
    return bytes[offset++];
  };
  const readVar = () => {
    let value = 0;
    let shift = 0;
    while (true) {
      const byte = readByte();
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value;
      shift += 7;
      if (shift > 21) throw new Error("Invalid length");
    }
  };
  const readStr = () => {
    const length = readVar();
    if (length > MAX_SHARE_RAW_BYTES || offset + length > bytes.length) {
      throw new Error("Invalid string length");
    }
    const text = decoder.decode(bytes.subarray(offset, offset + length));
    offset += length;
    return text;
  };

  const flags = readByte();
  if (flags & ~0x07) throw new Error("Unsupported form flags");

  const title = flags & 1 ? readStr() : defaultForm.title;
  const description = flags & 2 ? readStr() : defaultForm.description;
  let fields;
  if (flags & 4) {
    const count = readVar();
    if (count < 1 || count > 30) throw new Error("Invalid field count");
    fields = [];
    for (let i = 0; i < count; i++) {
      const tag = readByte();
      if (tag & 0x80) {
        const baseIndex = tag & 0x3f;
        const base = defaultFields[baseIndex];
        if (!base) throw new Error("Unknown default field");
        const next = { ...base };
        if (tag & 0x40) {
          const mask = readByte();
          if (mask & ~0x3f) throw new Error("Unsupported field diff");
          if (mask & 1) next.required = !base.required;
          if (mask & 2) {
            const typeEntry = fieldTypes[readByte()];
            if (!typeEntry) throw new Error("Invalid field type");
            next.type = typeEntry[0];
          }
          if (mask & 4) next.label = readStr();
          if (mask & 8) {
            const placeholder = readStr();
            if (placeholder) next.placeholder = placeholder;
            else delete next.placeholder;
          }
          if (mask & 16) {
            const helpText = readStr();
            if (helpText) next.helpText = helpText;
            else delete next.helpText;
          }
          if (mask & 32) {
            const accept = readStr();
            if (accept) next.accept = accept;
            else delete next.accept;
          }
        }
        fields.push(next);
        continue;
      }

      const required = Boolean(tag & 1);
      const typeEntry = fieldTypes[(tag >> 1) & 7];
      if (!typeEntry) throw new Error("Invalid field type");
      const type = typeEntry[0];
      const id = readStr();
      const label = readStr();
      const field = { id, label, type, required };
      if (tag & 16) field.placeholder = readStr();
      if (tag & 32) field.helpText = readStr();
      if (tag & 64) field.accept = readStr();
      else if (type === "file") field.accept = DEFAULT_FILE_ACCEPT;
      fields.push(field);
    }
  } else {
    fields = defaultFields.map((field) => ({ ...field }));
  }

  if (offset !== bytes.length) throw new Error("Trailing form data");
  const form = { title, description, fields };
  if (!isValidSharedForm(form)) throw new Error("Invalid form data");
  return form;
}

async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflateRaw(bytes, maxBytes = MAX_SHARE_RAW_BYTES) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Form link is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function isDefaultForm(form) {
  return (
    form.title === defaultForm.title &&
    form.description === defaultForm.description &&
    isDefaultFields(form.fields)
  );
}

async function encodeShareForm(form) {
  if (isDefaultForm(form)) {
    return "f";
  }

  const rawBytes = packShareForm(form);
  const raw = `r${toBase64Url(rawBytes)}`;
  if (typeof CompressionStream === "function") {
    try {
      const compressed = `z${toBase64Url(await deflateRaw(rawBytes))}`;
      if (compressed.length < raw.length) return `f=${compressed}`;
    } catch {
      // Fall back to uncompressed compact binary when deflate-raw isn't usable.
    }
  }
  return `f=${raw}`;
}

function readSharedFormSync() {
  const { pathname, hash } = window.location;
  const invalid = {
    isShared: true,
    loading: false,
    remoteId: "",
    compressed: "",
    form: null,
    error: "This form link is invalid or incomplete.",
  };

  if (pathname === "/f" || pathname === "/f/") {
    return { isShared: true, loading: false, remoteId: "", compressed: "", form: defaultForm, error: "" };
  }

  const pathMatch = pathname.match(/^\/f\/([0-9A-Za-z]{4,16})\/?$/);
  if (pathMatch) {
    return { isShared: true, loading: true, remoteId: pathMatch[1], compressed: "", form: null, error: "" };
  }

  if (pathname.startsWith("/f/")) {
    return invalid;
  }

  if (hash === "#f") {
    return { isShared: true, loading: false, remoteId: "", compressed: "", form: defaultForm, error: "" };
  }

  const compactMatch = hash.match(/^#f=([rz])([A-Za-z0-9_-]+)$/);
  if (compactMatch) {
    const [, mode, payload] = compactMatch;
    if (payload.length > 12000) return invalid;
    if (mode === "z") {
      return { isShared: true, loading: true, remoteId: "", compressed: payload, form: null, error: "" };
    }
    try {
      return {
        isShared: true,
        loading: false,
        remoteId: "",
        compressed: "",
        form: unpackShareForm(fromBase64Url(payload)),
        error: "",
      };
    } catch {
      return invalid;
    }
  }

  const legacyMatch = hash.match(/^#form=([A-Za-z0-9_-]+)$/);
  if (legacyMatch) {
    try {
      if (legacyMatch[1].length > 12000) throw new Error("Form link is too large");
      const form = JSON.parse(new TextDecoder().decode(fromBase64Url(legacyMatch[1])));
      if (!isValidSharedForm(form)) throw new Error("Invalid form data");
      return { isShared: true, loading: false, remoteId: "", compressed: "", form, error: "" };
    } catch {
      return invalid;
    }
  }

  if (hash.startsWith("#f=") || hash.startsWith("#form=")) {
    return invalid;
  }

  return { isShared: false, loading: false, remoteId: "", compressed: "", form: null, error: "" };
}

function makeId(existingIds = new Set()) {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyz";
  for (;;) {
    let id = "q";
    if (globalThis.crypto?.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(4));
      for (const byte of bytes) id += chars[byte % chars.length];
    } else {
      id += Math.random().toString(36).slice(2, 6).padEnd(4, "0");
    }
    if (!existingIds.has(id)) return id;
  }
}

function Icon({ name, size = 18 }) {
  const shared = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  if (name === "arrow") {
    return <svg {...shared}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
  }
  if (name === "briefcase") {
    return <svg {...shared}><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></svg>;
  }
  if (name === "upload") {
    return <svg {...shared}><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4" /></svg>;
  }
  if (name === "spark") {
    return <svg {...shared}><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3ZM19 15l1 2.5 2 1-2 1-1 2.5-1-2.5-2-1 2-1 1-2.5Z" /></svg>;
  }
  return <svg {...shared}><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg>;
}

function Header({ admin, onToggle, onHome }) {
  return (
    <header className="topbar">
      <button className="brand" type="button" onClick={onHome} aria-label="JobAlert home">
        <img src="/jobalert-logo.jpeg" alt="" />
        <span className="brand-copy">
          <strong>JobAlert</strong>
          <small>LATEST JOB OPPORTUNITIES</small>
        </span>
      </button>
      <nav className="topbar-actions" aria-label="Main navigation">
        {!admin && <a className="nav-link" href="#how-it-works">How it works</a>}
        <button className={`button ${admin ? "button-light" : "button-dark"}`} type="button" onClick={onToggle}>
          {admin ? "Applicant view" : "Admin panel"}
          <Icon name="arrow" size={16} />
        </button>
      </nav>
    </header>
  );
}

function sanitizeResumeFilename(name) {
  const cleaned = (name || "resume")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(-120);
  return cleaned || "resume";
}

function isLocalhost() {
  return ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(window.location.hostname);
}

function ApplicationField({ field, value, onChange, error, shared }) {
  const isFile = field.type === "file";
  const isLong = field.type === "textarea";
  const hint = isFile ? "PDF or Word document, up to 10 MB." : field.helpText;
  const controlProps = {
    id: field.id,
    name: field.id,
    required: field.required,
    "aria-invalid": Boolean(error),
    "aria-describedby": [hint && `${field.id}-hint`, error && `${field.id}-error`].filter(Boolean).join(" ") || undefined,
  };
  const textProps = {
    ...controlProps,
    value: value ?? "",
    onChange: (event) => onChange(event.target.value),
    placeholder: field.placeholder || "Your answer",
  };
  const className = shared ? "shared-question" : `form-field ${isLong || isFile ? "form-field-wide" : ""}`;
  return (
    <div className={`${className} ${error ? "has-error" : ""}`}>
      <label htmlFor={field.id}>
        {field.label.trim() || "Untitled question"}
        {field.required && <span className="required-mark"> *</span>}
      </label>
      {hint && <p className="field-hint" id={`${field.id}-hint`}>{hint}</p>}
      {isFile ? (
        <div className={shared ? "shared-file" : undefined}>
          <label className="upload-control" htmlFor={field.id}>
            <input
              {...controlProps}
              type="file"
              accept={field.accept || ".pdf,.doc,.docx"}
              onChange={(event) => onChange(event.target.files?.[0] ?? null)}
            />
            <span className="upload-icon"><Icon name="upload" /></span>
            {shared ? <span>{value?.name || "Add file"}</span> : (
              <>
                <span className="upload-copy">
                  <strong>{value?.name || "Choose a file"}</strong>
                  <small>{value ? "Ready to attach" : "Browse your device · PDF or DOCX"}</small>
                </span>
                <span className="upload-action">Browse</span>
              </>
            )}
          </label>
          {shared && value && (
            <button type="button" aria-label={`Remove ${value.name}`} onClick={() => {
              const input = document.getElementById(field.id);
              input.value = "";
              onChange(null);
              input.focus();
            }}>×</button>
          )}
        </div>
      ) : isLong ? (
        <textarea {...textProps} rows={shared ? 1 : 4} />
      ) : (
        <input {...textProps} type={field.type} />
      )}
      {error && <p className="error-message" role="alert" id={`${field.id}-error`}>{error}</p>}
    </div>
  );
}

function ApplicationForm({ form, onSubmit, shared = false }) {
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState("");

  function resetAnswers(element) {
    element?.reset();
    setValues({});
    setErrors({});
    setSubmitted(false);
    setSaveError("");
  }

  function clearAnswers(event) {
    if (submitting) return;
    if (Object.values(values).some(Boolean) && !window.confirm("Clear all answers and selected files?")) return;
    resetAnswers(event.currentTarget.form);
    window.scrollTo(0, 0);
  }

  async function submitApplication(event) {
    event.preventDefault();
    if (submitting) return;
    setSubmitted(false);
    setSaveError("");
    const nextErrors = {};
    for (const field of form.fields) {
      const value = values[field.id];
      if (field.required && (!value || (typeof value === "string" && !value.trim()))) {
        nextErrors[field.id] = "This question is required.";
      } else if (field.type === "file" && value && value.size > 10 * 1024 * 1024) {
        nextErrors[field.id] = "Please choose a file smaller than 10 MB.";
      } else if (field.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        nextErrors[field.id] = "Enter a valid email address.";
      } else if (field.type === "url" && value) {
        try {
          new URL(value);
        } catch {
          nextErrors[field.id] = "Enter a complete link beginning with https://";
        }
      }
    }

    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      document.getElementById(Object.keys(nextErrors)[0])?.focus();
      return;
    }

    const formElement = event.currentTarget;
    setSubmitting(true);
    try {
      await onSubmit(form, values);
      resetAnswers(formElement);
      setSubmitted(true);
      if (shared) window.scrollTo(0, 0);
    } catch (error) {
      setSaveError(
        error?.message || "Couldn’t submit this response right now. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const questions = form.fields.map((field) => (
    <ApplicationField
      key={field.id}
      field={field}
      shared={shared}
      value={values[field.id]}
      error={errors[field.id]}
      onChange={(value) => {
        setValues((current) => ({ ...current, [field.id]: value }));
        setErrors((current) => ({ ...current, [field.id]: "" }));
      }}
    />
  ));

  if (shared) {
    return (
      <SharedForm
        form={form}
        onSubmit={submitApplication}
        onClear={clearAnswers}
        submitted={submitted}
        submitting={submitting}
        onRestart={() => setSubmitted(false)}
        saveError={saveError}
      >
        {questions}
      </SharedForm>
    );
  }

  return (
    <form className="application-card" onSubmit={submitApplication} noValidate>
      <div className="form-card-heading">
        <span className="form-step">APPLICATION FORM <span>·</span> 01</span>
        <h2>Tell us about yourself</h2>
        <p>Fields marked <span className="required-mark">*</span> are required.</p>
      </div>
      <div className="form-fields">{questions}</div>
      {submitted && <p className="success-message" role="status">Thanks for applying! Your application has been submitted.</p>}
      {saveError && <p className="error-message" role="alert">{saveError}</p>}
      <button className="button button-primary submit-button" type="submit" disabled={submitting}>
        {submitting ? "Submitting..." : <>Submit your details <Icon name="arrow" size={17} /></>}
      </button>
      <p className="form-footnote">By submitting, you agree to be contacted about relevant career opportunities.</p>
    </form>
  );
}

function ApplicantPage({ form, onAdmin, onSubmit }) {
  return (
    <>
      <Header admin={false} onToggle={onAdmin} onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> YOUR CAREER, MOVING FORWARD</div>
            <h1>{form.title}</h1>
            <p>{form.description}</p>
            <a className="button button-dark hero-cta" href="#application">
              Get started <Icon name="arrow" size={17} />
            </a>
            <div className="hero-note"><Icon name="spark" size={16} /> New opportunities, delivered daily.</div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="art-glow" />
            <div className="art-card art-card-back"><span className="art-check">✓</span><span className="art-line" /><span className="art-line short" /></div>
            <div className="art-card art-card-front">
              <span className="art-card-icon"><Icon name="briefcase" size={24} /></span>
              <span className="art-label">YOUR NEXT CHAPTER</span>
              <strong>Opportunity<br />is calling.</strong>
              <span className="art-pill"><span /> Open doors ahead</span>
            </div>
            <div className="art-star">✳</div>
          </div>
        </section>

        <section className="application-layout" id="application">
          <aside className="application-aside">
            <span className="section-kicker">LET’S GET TO KNOW YOU</span>
            <h2>One small step.<br />A world of possibility.</h2>
            <p>Fill in your details and our team can keep you in mind for roles that fit your experience and ambitions.</p>
            <div className="aside-note">
              <span className="aside-note-icon"><Icon name="briefcase" size={19} /></span>
              <div><strong>Recruiters &amp; Companies</strong><span>For job promotions and vacancy postings, feel free to contact us directly via DM.</span></div>
            </div>
            <div className="privacy-note"><Icon name="info" size={16} /> Your application and resume are saved securely for the JobAlert team.</div>
          </aside>
          <ApplicationForm form={form} onSubmit={onSubmit} />
        </section>

        <section className="how-section" id="how-it-works">
          <div>
            <span className="section-kicker">A CLEARER WAY FORWARD</span>
            <h2>Good things start with a hello.</h2>
          </div>
          <div className="steps-grid">
            <article className="step-card"><span>01</span><h3>Share your details</h3><p>Tell us a little about your experience and the work you love.</p></article>
            <article className="step-card"><span>02</span><h3>Stay in the loop</h3><p>We share daily job vacancies and career opportunities.</p></article>
            <article className="step-card"><span>03</span><h3>Find your next move</h3><p>Discover an opportunity that feels right for your next chapter.</p></article>
          </div>
        </section>
      </main>
      <footer className="site-footer"><span>JobAlert <span className="footer-dot">·</span> Latest job opportunities</span><span>Made for your next big move.</span></footer>
    </>
  );
}

function FieldEditor({ field, index, total, onChange, onDelete, onMove }) {
  return (
    <article className="editor-field">
      <div className="editor-field-top">
        <span className="field-index">FIELD {String(index + 1).padStart(2, "0")}</span>
        <div className="field-actions">
          <button type="button" aria-label="Move field up" disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
          <button type="button" aria-label="Move field down" disabled={index === total - 1} onClick={() => onMove(1)}>↓</button>
          <button className="delete-action" type="button" disabled={total === 1} onClick={onDelete}>Remove</button>
        </div>
      </div>
      <div className="editor-grid">
        <label className="admin-label">Field label
          <input maxLength={120} value={field.label} onChange={(event) => onChange({ label: event.target.value })} />
        </label>
        <label className="admin-label">Response type
          <select value={field.type} onChange={(event) => onChange({ type: event.target.value })}>
            {fieldTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {field.type !== "file" && (
        <label className="admin-label placeholder-label">Placeholder
          <input maxLength={300} value={field.placeholder || ""} onChange={(event) => onChange({ placeholder: event.target.value })} placeholder="Help applicants answer..." />
        </label>
      )}
      <label className="required-toggle">
        <input type="checkbox" checked={field.required} onChange={(event) => onChange({ required: event.target.checked })} />
        <span className="toggle-track" />
        <span>Required field</span>
      </label>
    </article>
  );
}

function AdminPage({
  form,
  setForm,
  applications,
  applicationsLoading,
  applicationsError,
  onRefreshApplications,
  onDeleteApplication,
  onApplicant,
}) {
  const isLocal = isLocalhost();
  const [tab, setTab] = useState("builder");
  const [saved, setSaved] = useState(false);
  const [creatingShare, setCreatingShare] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const shareRequestRef = useRef(0);

  useEffect(() => {
    onRefreshApplications();
  }, [onRefreshApplications]);

  useEffect(() => {
    shareRequestRef.current += 1;
    setCreatingShare(false);
    setShareUrl("");
    setShareMessage("");
  }, [form]);

  async function generateShareLink() {
    if (form.fields.length > 30) {
      setShareUrl("");
      setShareMessage("A form can have up to 30 questions to fit safely in a share link.");
      return;
    }

    const requestId = ++shareRequestRef.current;
    if (isDefaultForm(form)) {
      setCreatingShare(false);
      setShareUrl(`${window.location.origin}/f`);
      setShareMessage("Link ready. Open the form to check it before sharing.");
      return;
    }

    setCreatingShare(true);
    setShareMessage("");
    try {
      const response = await fetch("/api/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (response.ok) {
        const data = await response.json();
        if (requestId !== shareRequestRef.current) return;
        if (typeof data?.id === "string" && /^[0-9A-Za-z]{4,16}$/.test(data.id)) {
          setShareUrl(`${window.location.origin}/f/${data.id}`);
          setShareMessage("Link ready. Open the form to check it before sharing.");
          return;
        }
      }
    } catch {
      // Fall back to compact client-only share link if API is unavailable.
    } finally {
      if (requestId === shareRequestRef.current) {
        setCreatingShare(false);
      }
    }

    try {
      const hash = await encodeShareForm(form);
      if (requestId !== shareRequestRef.current) return;

      const url = new URL("/", window.location.origin);
      url.hash = hash;
      if (url.href.length > 8000) {
        setShareUrl("");
        setShareMessage("This form makes a very long link. Reduce the number of fields or shorten their text.");
        return;
      }
      setShareUrl(url.href);
      setShareMessage("Link ready. Open the form to check it before sharing.");
    } catch {
      if (requestId !== shareRequestRef.current) return;
      setShareUrl("");
      setShareMessage("Couldn’t create a link for this form.");
    }
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareMessage("Link copied.");
    } catch {
      setShareMessage("Couldn’t copy automatically. Select the link above and copy it.");
    }
  }

  async function shareLink() {
    try {
      if (navigator.share) {
        await navigator.share({ title: form.title, text: form.description, url: shareUrl });
        setShareMessage("Share sheet opened.");
      } else {
        await copyShareLink();
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        setShareMessage("Sharing isn’t available here. Copy the link above instead.");
      }
    }
  }

  function updateField(id, changes) {
    setForm((current) => ({
      ...current,
      fields: current.fields.map((field) => field.id === id ? { ...field, ...changes } : field),
    }));
    setSaved(false);
  }

  function moveField(index, direction) {
    setForm((current) => {
      const fields = [...current.fields];
      const target = index + direction;
      [fields[index], fields[target]] = [fields[target], fields[index]];
      return { ...current, fields };
    });
    setSaved(false);
  }

  function addField() {
    if (form.fields.length >= 30) {
      setShareMessage("A form can have up to 30 questions.");
      return;
    }

    setForm((current) => ({
      ...current,
      fields: [...current.fields, {
        id: makeId(new Set(current.fields.map((field) => field.id))),
        label: "New question",
        type: "text",
        required: false,
        placeholder: "Your answer",
      }],
    }));
    setSaved(false);
  }

  return (
    <>
      <Header admin onToggle={onApplicant} onHome={onApplicant} />
      <main className="admin-main">
        <section className="admin-welcome">
          <div><span className="section-kicker">WORKSPACE / ADMIN</span><h1>Make it your form.</h1><p>Shape the application around the opportunities you want to share.</p></div>
          <div className="admin-badge"><span className="admin-badge-dot" /> VERCEL STORAGE</div>
        </section>
        <div className="admin-notice"><Icon name="info" size={17} /><span>Short links, submitted applications, and resumes are stored in Vercel Blob. Anyone who opens Admin panel can view incoming applications.</span></div>
        <div className="admin-tabs" role="tablist" aria-label="Admin sections">
          <button type="button" role="tab" aria-selected={tab === "builder"} className={tab === "builder" ? "active" : ""} onClick={() => setTab("builder")}>Form builder</button>
          <button type="button" role="tab" aria-selected={tab === "applications"} className={tab === "applications" ? "active" : ""} onClick={() => { setTab("applications"); onRefreshApplications(); }}>Applications <span className="tab-count">{applications.length}</span></button>
        </div>

        {tab === "builder" ? (
          <div className="builder-layout">
            <section className="builder-main">
              <div className="admin-section-heading"><div><span className="section-kicker">FORM CONTENT</span><h2>Set the introduction</h2></div><span className="edit-chip">EDITABLE</span></div>
              <label className="admin-label">Headline
                <input value={form.title} onChange={(event) => { setForm((current) => ({ ...current, title: event.target.value })); setSaved(false); }} maxLength={100} />
              </label>
              <label className="admin-label">Description
                <textarea rows="3" maxLength={2000} value={form.description} onChange={(event) => { setForm((current) => ({ ...current, description: event.target.value })); setSaved(false); }} />
              </label>

              <div className="admin-section-heading field-section-heading"><div><span className="section-kicker">APPLICANT QUESTIONS</span><h2>Build your form</h2></div><span className="field-total">{form.fields.length} fields</span></div>
              <div className="editor-fields">
                {form.fields.map((field, index) => (
                  <FieldEditor
                    key={field.id}
                    field={field}
                    index={index}
                    total={form.fields.length}
                    onChange={(changes) => updateField(field.id, changes)}
                    onDelete={() => { setForm((current) => ({ ...current, fields: current.fields.filter((item) => item.id !== field.id) })); setSaved(false); }}
                    onMove={(direction) => moveField(index, direction)}
                  />
                ))}
              </div>
              <button className="add-field-button" type="button" disabled={form.fields.length >= 30} onClick={addField}><span>+</span> Add a question</button>
              <div className="builder-footer">
                <span>{saved ? <span className="saved-state">✓ Saved in this browser</span> : "Your edits save locally in this browser."}</span>
                <button className="button button-primary" type="button" onClick={() => { setSaved(true); onApplicant(); }}>Save &amp; view form <Icon name="arrow" size={16} /></button>
              </div>
              <section className="share-panel" aria-label="Share your form">
                <div className="share-panel-heading">
                  <div><span className="section-kicker">READY TO SHARE?</span><h3>Direct form link</h3></div>
                  <button className="button button-dark" type="button" disabled={creatingShare} onClick={generateShareLink}>
                    {creatingShare ? "Creating link..." : <>Generate link <Icon name="arrow" size={15} /></>}
                  </button>
                </div>
                <p className="share-description">
                  {isLocal
                    ? "This preview link works only on this computer. To share with others, generate a link on your published site."
                    : "Applicants open the form directly. Generate a new link after changing the questions."}
                </p>
                {shareUrl && (
                  <div className="share-link-actions">
                    <input aria-label="Generated form link" readOnly value={shareUrl} onFocus={(event) => event.target.select()} />
                    <a className="button button-light" href={shareUrl} target="_blank" rel="noopener noreferrer">Open form <span aria-hidden="true">↗</span></a>
                    <button className="button button-light" type="button" onClick={copyShareLink}>Copy link</button>
                    <button className="button button-light" type="button" onClick={shareLink}>Share</button>
                  </div>
                )}
                {shareMessage && <p className="share-status" role="status">{shareMessage}</p>}
                <p className="share-warning">Applicants’ submitted answers and resumes will appear in the Applications tab.</p>
              </section>
            </section>
            <aside className="builder-side">
              <div className="preview-heading"><span className="section-kicker">QUICK PREVIEW</span><button type="button" onClick={onApplicant}>Open page <Icon name="arrow" size={14} /></button></div>
              <div className="preview-card">
                <img src="/jobalert-logo.jpeg" alt="" />
                <span className="preview-kicker">JOBALERT APPLICATION</span>
                <h3>{form.title || "Your headline"}</h3>
                <p>{form.description || "Your introduction will appear here."}</p>
                <div className="preview-divider" />
                {form.fields.slice(0, 5).map((field) => <div className="preview-field" key={field.id}><span>{field.label || "Untitled field"}{field.required && <b> *</b>}</span><i>{field.type === "file" ? "Choose a file" : field.placeholder || "Your answer"}</i></div>)}
                {form.fields.length > 5 && <span className="preview-more">+ {form.fields.length - 5} more fields</span>}
              </div>
              <p className="preview-tip"><Icon name="info" size={15} /> Drag isn't needed — use the arrows on a field to reorder it.</p>
            </aside>
          </div>
        ) : (
          <section className="applications-panel">
            <div className="admin-section-heading">
              <div><span className="section-kicker">INCOMING RESPONSES</span><h2>Applications</h2></div>
              <div className="applications-toolbar">
                <span className="field-total">{applications.length} total</span>
                <button className="button button-light" type="button" disabled={applicationsLoading} onClick={onRefreshApplications}>
                  {applicationsLoading ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            {applicationsError && <p className="error-message" role="alert">{applicationsError}</p>}
            {applicationsLoading && !applications.length ? (
              <div className="empty-state"><h3>Loading applications...</h3><p>Fetching submitted responses from Vercel.</p></div>
            ) : !applications.length ? (
              <div className="empty-state"><span className="empty-icon"><Icon name="briefcase" size={25} /></span><h3>Your applications will show up here.</h3><p>Once someone submits your form or shared link, their details and resume will appear here.</p><button className="button button-dark" type="button" onClick={onApplicant}>View application form <Icon name="arrow" size={16} /></button></div>
            ) : (
              <div className="applications-list">
                {applications.map((application, index) => {
                  const fieldsToShow = application.fields?.length ? application.fields : form.fields;
                  const applicantName =
                    application.values?.["full-name"] ||
                    fieldsToShow
                      .map((field) => application.values?.[field.id])
                      .find((value) => typeof value === "string" && value.trim()) ||
                    "Applicant";
                  return (
                    <article className="application-record" key={application.id || `${application.submittedAt}-${index}`}>
                      <div className="record-heading">
                        <div>
                          <div className="record-meta">
                            <span className="record-number">APPLICATION {String(applications.length - index).padStart(3, "0")}</span>
                            {application.formTitle && <span className="record-form-tag">{application.formTitle}</span>}
                          </div>
                          <h3>{applicantName}</h3>
                        </div>
                        <div className="record-heading-actions">
                          <time>{new Date(application.submittedAt).toLocaleString()}</time>
                          <button
                            className="record-delete"
                            type="button"
                            disabled={deletingId === (application.id || application.submittedAt)}
                            onClick={async () => {
                              const key = application.id || application.submittedAt;
                              setDeletingId(key);
                              try {
                                await onDeleteApplication(application);
                              } finally {
                                setDeletingId("");
                              }
                            }}
                          >
                            {deletingId === (application.id || application.submittedAt) ? "Removing..." : "Remove"}
                          </button>
                        </div>
                      </div>
                      <dl>{fieldsToShow.map((field) => {
                        const value = application.values?.[field.id];
                        if (!value) return null;
                        if (typeof value === "object" && value.pathname) {
                          const baseHref = `/api/applications?resume=${encodeURIComponent(value.pathname)}&name=${encodeURIComponent(value.name || "resume")}`;
                          return (
                            <div key={field.id}>
                              <dt>{field.label}</dt>
                              <dd className="record-file">
                                <span className="record-file-name">{value.name || "Uploaded file"}</span>
                                <span className="record-file-actions">
                                  <a className="record-file-action" href={baseHref} target="_blank" rel="noopener noreferrer">View</a>
                                  <a className="record-file-action" href={`${baseHref}&download=1`}>Download</a>
                                </span>
                              </dd>
                            </div>
                          );
                        }
                        const isHttpUrl = field.type === "url" && typeof value === "string" && /^https?:\/\//i.test(value);
                        return (
                          <div key={field.id}>
                            <dt>{field.label}</dt>
                            <dd>{isHttpUrl ? <a className="record-link" href={value} target="_blank" rel="noopener noreferrer">{value}</a> : String(value)}</dd>
                          </div>
                        );
                      })}</dl>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
      <footer className="site-footer"><span>JobAlert Admin <span className="footer-dot">·</span> Vercel storage</span><span>Form drafts stay in this browser; submissions save to Vercel.</span></footer>
    </>
  );
}

function Workspace({
  applications,
  applicationsLoading,
  applicationsError,
  onRefreshApplications,
  onDeleteApplication,
  onSubmit,
}) {
  const [admin, setAdmin] = useState(false);
  const [form, setForm] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.form, null);
    return stored && Array.isArray(stored.fields) ? stored : defaultForm;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.form, JSON.stringify(form));
  }, [form]);

  return admin ? (
    <AdminPage
      form={form}
      setForm={setForm}
      applications={applications}
      applicationsLoading={applicationsLoading}
      applicationsError={applicationsError}
      onRefreshApplications={onRefreshApplications}
      onDeleteApplication={onDeleteApplication}
      onApplicant={() => setAdmin(false)}
    />
  ) : (
    <ApplicantPage form={form} onAdmin={() => setAdmin(true)} onSubmit={onSubmit} />
  );
}

export default function App() {
  const [sharedLink, setSharedLink] = useState(readSharedFormSync);
  const [applications, setApplications] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.applications, []);
    return Array.isArray(stored) ? [...stored].reverse() : [];
  });
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsError, setApplicationsError] = useState("");

  useEffect(() => {
    const onLocationChange = () => setSharedLink(readSharedFormSync());
    window.addEventListener("hashchange", onLocationChange);
    window.addEventListener("popstate", onLocationChange);
    return () => {
      window.removeEventListener("hashchange", onLocationChange);
      window.removeEventListener("popstate", onLocationChange);
    };
  }, []);

  useEffect(() => {
    if (!sharedLink.remoteId) return undefined;
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/forms?id=${encodeURIComponent(sharedLink.remoteId)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Form not found");
        const form = await response.json();
        if (!isValidSharedForm(form)) throw new Error("Invalid form data");
        if (!cancelled) {
          setSharedLink({ isShared: true, loading: false, remoteId: "", compressed: "", form, error: "" });
        }
      } catch (error) {
        if (!cancelled && error?.name !== "AbortError") {
          setSharedLink({
            isShared: true,
            loading: false,
            remoteId: "",
            compressed: "",
            form: null,
            error: "This form link is invalid or incomplete.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sharedLink.remoteId]);

  useEffect(() => {
    if (!sharedLink.compressed) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (typeof DecompressionStream !== "function") {
          throw new Error("Compressed form links require DecompressionStream");
        }
        const bytes = await inflateRaw(fromBase64Url(sharedLink.compressed));
        const form = unpackShareForm(bytes);
        if (!cancelled) {
          setSharedLink({ isShared: true, loading: false, remoteId: "", compressed: "", form, error: "" });
        }
      } catch {
        if (!cancelled) {
          setSharedLink({
            isShared: true,
            loading: false,
            remoteId: "",
            compressed: "",
            form: null,
            error: "This form link is invalid or incomplete.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sharedLink.compressed]);

  const refreshApplications = useCallback(async () => {
    setApplicationsLoading(true);
    setApplicationsError("");
    try {
      const response = await fetch("/api/applications");
      if (!response.ok) {
        if (isLocalhost() && response.status === 404) {
          const stored = readStorage(STORAGE_KEYS.applications, []);
          setApplications(Array.isArray(stored) ? [...stored].reverse() : []);
          return;
        }
        throw new Error("Could not load applications from Vercel.");
      }
      const data = await response.json();
      if (!Array.isArray(data?.applications)) {
        throw new Error("Unexpected response while loading applications.");
      }
      setApplications(data.applications);
    } catch (error) {
      if (isLocalhost()) {
        const stored = readStorage(STORAGE_KEYS.applications, []);
        setApplications(Array.isArray(stored) ? [...stored].reverse() : []);
      } else {
        setApplicationsError(error?.message || "Could not load applications.");
      }
    } finally {
      setApplicationsLoading(false);
    }
  }, []);

  async function saveApplication(targetForm, rawValues) {
    const preparedValues = {};
    const fieldMeta = targetForm.fields.map(({ id, label, type }) => ({ id, label, type }));

    try {
      for (const field of targetForm.fields) {
        const raw = rawValues[field.id];
        if (!raw) continue;
        if (raw instanceof File) {
          const pathname = `resumes/${Date.now()}-${sanitizeResumeFilename(raw.name)}`;
          const blob = await upload(pathname, raw, {
            access: "private",
            handleUploadUrl: "/api/upload",
            contentType: raw.type || undefined,
          });
          preparedValues[field.id] = {
            name: raw.name,
            pathname: blob.pathname,
            size: raw.size,
            contentType: raw.type || blob.contentType,
          };
        } else {
          preparedValues[field.id] = raw;
        }
      }

      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formTitle: targetForm.title,
          fields: fieldMeta,
          values: preparedValues,
        }),
      });
      if (!response.ok) {
        if (isLocalhost() && response.status === 404) {
          throw Object.assign(new Error("Local fallback"), { isLocalMissingApi: true });
        }
        const errData = await response.json().catch(() => null);
        throw new Error(errData?.error || "Could not save your application.");
      }
      const saved = await response.json();
      setApplications((current) => [
        {
          id: saved.id,
          formTitle: targetForm.title,
          fields: fieldMeta,
          values: preparedValues,
          submittedAt: saved.submittedAt || new Date().toISOString(),
        },
        ...current,
      ]);
      return;
    } catch (error) {
      if (isLocalhost() && (error?.isLocalMissingApi || error?.message?.includes("Failed to retrieve"))) {
        const fallbackValues = Object.fromEntries(
          Object.entries(rawValues).map(([key, value]) => [key, value instanceof File ? value.name : value]),
        );
        const record = {
          formTitle: targetForm.title,
          fields: fieldMeta,
          values: fallbackValues,
          submittedAt: new Date().toISOString(),
        };
        const current = readStorage(STORAGE_KEYS.applications, []);
        const next = [...(Array.isArray(current) ? current : []), record];
        localStorage.setItem(STORAGE_KEYS.applications, JSON.stringify(next));
        setApplications([...next].reverse());
        return;
      }
      throw error;
    }
  }

  async function deleteApplication(application) {
    setApplicationsError("");
    if (application.id) {
      try {
        const response = await fetch(`/api/applications?id=${encodeURIComponent(application.id)}`, {
          method: "DELETE",
        });
        if (!response.ok) {
          if (isLocalhost() && response.status === 404) {
            throw Object.assign(new Error("Local fallback"), { isLocalMissingApi: true });
          }
          throw new Error("Could not remove application.");
        }
        setApplications((current) => current.filter((item) => item.id !== application.id));
        return;
      } catch (error) {
        if (!isLocalhost() || !error?.isLocalMissingApi) {
          setApplicationsError(error?.message || "Could not remove application.");
          return;
        }
      }
    }
    const stored = readStorage(STORAGE_KEYS.applications, []);
    const remaining = (Array.isArray(stored) ? stored : []).filter(
      (item) => item.submittedAt !== application.submittedAt,
    );
    localStorage.setItem(STORAGE_KEYS.applications, JSON.stringify(remaining));
    setApplications((current) =>
      current.filter((item) => item.submittedAt !== application.submittedAt),
    );
  }

  if (sharedLink.isShared) {
    if (sharedLink.loading) {
      return <main className="shared-page" aria-busy="true"><div className="shared-sheet" /></main>;
    }
    const routeKey = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    return (
      <SharedFormPage key={routeKey} form={sharedLink.form} error={sharedLink.error}>
        {sharedLink.form && <ApplicationForm form={sharedLink.form} onSubmit={saveApplication} shared />}
      </SharedFormPage>
    );
  }

  return (
    <Workspace
      applications={applications}
      applicationsLoading={applicationsLoading}
      applicationsError={applicationsError}
      onRefreshApplications={refreshApplications}
      onDeleteApplication={deleteApplication}
      onSubmit={saveApplication}
    />
  );
}
