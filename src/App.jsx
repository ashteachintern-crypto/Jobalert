import React, { useEffect, useState } from "react";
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

function encodeShareForm(form) {
  const bytes = new TextEncoder().encode(JSON.stringify(form));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function readSharedForm() {
  const match = window.location.hash.match(/^#form=([A-Za-z0-9_-]+)$/);
  if (!match) {
    return {
      isShared: window.location.hash.startsWith("#form="),
      form: null,
      error: window.location.hash.startsWith("#form=") ? "This form link is invalid or incomplete." : "",
    };
  }

  try {
    if (match[1].length > 12000) throw new Error("Form link is too large");
    const base64 = match[1].replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const form = JSON.parse(new TextDecoder().decode(bytes));
    const validTypes = new Set(fieldTypes.map(([type]) => type));
    const fieldIds = new Set();
    const valid =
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
      });

    if (!valid) throw new Error("Invalid form data");
    return { isShared: true, form, error: "" };
  } catch {
    return { isShared: true, form: null, error: "This form link is invalid or incomplete." };
  }
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `field-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

function ApplicationField({ field, value, onChange, error, shared }) {
  const isFile = field.type === "file";
  const isLong = field.type === "textarea";
  const hint = isFile
    ? `PDF or Word document, up to 10 MB.${shared ? " Only the file name is saved." : ""}`
    : field.helpText;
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
  const [saveError, setSaveError] = useState("");

  function resetAnswers(element) {
    element.reset();
    setValues({});
    setErrors({});
    setSubmitted(false);
    setSaveError("");
  }

  function clearAnswers(event) {
    if (Object.values(values).some(Boolean) && !window.confirm("Clear all answers and selected files?")) return;
    resetAnswers(event.currentTarget.form);
    window.scrollTo(0, 0);
  }

  function submitApplication(event) {
    event.preventDefault();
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

    const saved = onSubmit(
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, value instanceof File ? value.name : value]),
      ),
    );
    if (!saved) {
      setSaveError("Couldn’t save this response. Check your browser’s storage settings and try again.");
      return;
    }
    resetAnswers(event.currentTarget);
    setSubmitted(true);
    if (shared) window.scrollTo(0, 0);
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
      {submitted && <p className="success-message" role="status">Thanks for applying! Your details have been saved on this device.</p>}
      {saveError && <p className="error-message" role="alert">{saveError}</p>}
      <button className="button button-primary submit-button" type="submit">
        Submit your details <Icon name="arrow" size={17} />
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
            <div className="privacy-note"><Icon name="info" size={16} /> Your application stays on this device in this demo.</div>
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

function AdminPage({ form, setForm, applications, onApplicant }) {
  const isLocal = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(window.location.hostname);
  const [tab, setTab] = useState("builder");
  const [saved, setSaved] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareMessage, setShareMessage] = useState("");

  useEffect(() => {
    setShareUrl("");
    setShareMessage("");
  }, [form]);

  function generateShareLink() {
    if (form.fields.length > 30) {
      setShareUrl("");
      setShareMessage("A form can have up to 30 questions to fit safely in a share link.");
      return;
    }

    const url = new URL(window.location.href);
    url.search = "";
    url.hash = `form=${encodeShareForm(form)}`;
    if (url.href.length > 8000) {
      setShareUrl("");
      setShareMessage("This form makes a very long link. Reduce the number of fields or shorten their text.");
      return;
    }
    setShareUrl(url.href);
    setShareMessage("Link ready. Open the form to check it before sharing.");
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
        id: makeId(),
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
          <div className="admin-badge"><span className="admin-badge-dot" /> LOCAL DEMO</div>
        </section>
        <div className="admin-notice"><Icon name="info" size={17} /><span>This admin panel is for setting up the demo form. Changes and applications are saved in this browser only; this is not a secure, multi-user admin system.</span></div>
        <div className="admin-tabs" role="tablist" aria-label="Admin sections">
          <button type="button" role="tab" aria-selected={tab === "builder"} className={tab === "builder" ? "active" : ""} onClick={() => setTab("builder")}>Form builder</button>
          <button type="button" role="tab" aria-selected={tab === "applications"} className={tab === "applications" ? "active" : ""} onClick={() => setTab("applications")}>Applications <span className="tab-count">{applications.length}</span></button>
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
                  <button className="button button-dark" type="button" onClick={generateShareLink}>Generate link <Icon name="arrow" size={15} /></button>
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
                <p className="share-warning">This demo saves responses in each applicant’s browser. You won’t receive answers or files here.</p>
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
            <div className="admin-section-heading"><div><span className="section-kicker">INCOMING RESPONSES</span><h2>Applications</h2></div><span className="field-total">{applications.length} total</span></div>
            {!applications.length ? (
              <div className="empty-state"><span className="empty-icon"><Icon name="briefcase" size={25} /></span><h3>Your applications will show up here.</h3><p>Once someone submits your form on this device, you’ll find their details here.</p><button className="button button-dark" type="button" onClick={onApplicant}>View application form <Icon name="arrow" size={16} /></button></div>
            ) : (
              <div className="applications-list">
                {[...applications].reverse().map((application, index) => (
                  <article className="application-record" key={`${application.submittedAt}-${index}`}>
                    <div className="record-heading"><div><span className="record-number">APPLICATION {String(applications.length - index).padStart(3, "0")}</span><h3>{application.values["full-name"] || Object.values(application.values).find((value) => typeof value === "string" && value.trim()) || "Applicant"}</h3></div><time>{new Date(application.submittedAt).toLocaleString()}</time></div>
                    <dl>{form.fields.map((field) => {
                      const value = application.values[field.id];
                      return value ? <div key={field.id}><dt>{field.label}</dt><dd>{value}</dd></div> : null;
                    })}</dl>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
      <footer className="site-footer"><span>JobAlert Admin <span className="footer-dot">·</span> Local demo</span><span>Settings stay on this device.</span></footer>
    </>
  );
}

function Workspace({ applications, onSubmit }) {
  const [admin, setAdmin] = useState(false);
  const [form, setForm] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.form, null);
    return stored && Array.isArray(stored.fields) ? stored : defaultForm;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.form, JSON.stringify(form));
  }, [form]);

  return admin ? (
    <AdminPage form={form} setForm={setForm} applications={applications} onApplicant={() => setAdmin(false)} />
  ) : (
    <ApplicantPage form={form} onAdmin={() => setAdmin(true)} onSubmit={onSubmit} />
  );
}

export default function App() {
  const [sharedLink, setSharedLink] = useState(readSharedForm);
  const [applications, setApplications] = useState(() => {
    const stored = readStorage(STORAGE_KEYS.applications, []);
    return Array.isArray(stored) ? stored : [];
  });

  useEffect(() => {
    const onHashChange = () => setSharedLink(readSharedForm());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  function saveApplication(values) {
    const current = readStorage(STORAGE_KEYS.applications, applications);
    const next = [...(Array.isArray(current) ? current : []), { values, submittedAt: new Date().toISOString() }];
    try {
      localStorage.setItem(STORAGE_KEYS.applications, JSON.stringify(next));
      setApplications(next);
      return true;
    } catch {
      return false;
    }
  }

  if (sharedLink.isShared) {
    return (
      <SharedFormPage key={window.location.hash} form={sharedLink.form} error={sharedLink.error}>
        {sharedLink.form && <ApplicationForm form={sharedLink.form} onSubmit={saveApplication} shared />}
      </SharedFormPage>
    );
  }

  return <Workspace applications={applications} onSubmit={saveApplication} />;
}
