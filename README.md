# JobAlert

A responsive React job-alert landing page and application form, with a browser-based form builder for administrators.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Select **Admin panel** to customize the introduction and form fields and reorder questions.

## Share a form

1. Choose **Generate link** in the admin panel. Select **Open form** to preview the exact page applicants will see.
2. Use **Copy link** or **Share** to send the link. A localhost link works only on your computer. To share with others, publish JobAlert and generate the link on the published site.

Each `#form=` link opens a standalone, mobile-friendly form without the landing page or admin controls. The link contains a snapshot of the questions. Generate a new link after editing the form. Existing links keep their original questions and opening one leaves the visitor’s own form settings intact.

## Demo storage

Form settings and application responses are stored in the current browser's local storage. Responses stay in the applicant’s browser and only the selected filename is recorded. Publishing the site makes the form accessible, but applicants’ answers and files won’t reach the form owner. Connect a secure backend, file storage and admin authentication before collecting real applications.
