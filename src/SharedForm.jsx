import React, { useEffect } from "react";
import "./shared-form.css";

function formTitle(form) {
  return form.title.trim() || "Application form";
}

const recruiterNote = "Recruiters & Companies: For job promotions and vacancy postings, feel free to contact us directly via DM.";

export function SharedFormPage({ form, error, children }) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${form ? formTitle(form) : "Form unavailable"} – JobAlert`;
    window.scrollTo(0, 0);
    return () => { document.title = previousTitle; };
  }, [form]);

  return (
    <main className="shared-page">
      <div className="shared-sheet">
        {error ? (
          <section className="shared-intro" role="alert">
            <h1>Form unavailable</h1>
            <p>{error} Ask the sender for the full link.</p>
          </section>
        ) : children}
        <footer className="shared-footer">
          {form && <p>Never submit passwords through this form.</p>}
          <strong>JobAlert</strong>
        </footer>
      </div>
    </main>
  );
}

export default function SharedForm({ form, children, submitted, submitting = false, onSubmit, onClear, onRestart, saveError }) {
  if (submitted) {
    return (
      <section className="shared-intro" role="status">
        <h1>{formTitle(form)}</h1>
        <p>Thanks for applying! Your application and resume have been submitted.</p>
        <button type="button" className="shared-restart" onClick={onRestart}>Submit another response</button>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <header className="shared-intro">
        <h1>{formTitle(form)}</h1>
        {form.description && <p>{form.description}</p>}
        {!form.description?.includes(recruiterNote) && <p>{recruiterNote}</p>}
        {form.fields.some((field) => field.required) && (
          <div className="shared-required">* Indicates required question</div>
        )}
      </header>
      {children}
      {saveError && <p className="error-message" role="alert">{saveError}</p>}
      <div className="shared-actions">
        <button type="submit" disabled={submitting}>{submitting ? "Submitting..." : "Submit"}</button>
        <div className="shared-progress"><span />Page 1 of 1</div>
        <button type="button" disabled={submitting} onClick={onClear}>Clear form</button>
      </div>
    </form>
  );
}
