# APICE GROUP LTD — Website

Public website + admin dashboard. The admin manages **projects** (name, description, photos, videos) and the **photos of each service**; visitors see them on the website.

| Part | Folder | Hosted on |
|------|--------|-----------|
| Website + admin panel (static HTML/CSS/JS) | `public/` | Render **Static Site** |
| API (Node.js / Express) | `server.js`, `src/` | Render **Web Service** |
| Database | — | **Aiven** MySQL |
| Photos & videos | — | **Cloudinary** |

## Deploy

1. **Cloudinary** — copy *Cloud name*, *API key*, *API secret* from the dashboard.
2. **Aiven MySQL** — copy host, port, user, password, database name and the *CA certificate*.
3. **Render** — *New → Blueprint* and pick this repository (`render.yaml` creates both services).
   Fill the API's environment variables (see `.env.example`). Leave `CORS_ORIGINS` for step 4.
4. Copy the **site URL** (e.g. `https://apice-site.onrender.com`) into the API's `CORS_ORIGINS`.
5. Edit `public/config.js` and set `API_URL` to the **API URL** (e.g. `https://apice-api.onrender.com`), commit and push.
6. Create the admin account once, from the API service's **Shell** tab (or locally with the same variables):
   ```
   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' npm run setup-admin
   ```
7. Open `https://<your-site>/admin/` and sign in.

Tables are created automatically on first start, and the six original projects are loaded once so the admin can edit or delete them.

> Free Render web services sleep when idle. The first visit afterwards can take ~30–60 s; the website shows its built-in projects meanwhile and fills in the live data as soon as the API wakes.

## Admin

- **Projects → Add New Project**: name, category, description, photos and videos (JPG/PNG/WEBP/GIF up to 10 MB, MP4/MOV/WEBM up to 100 MB). A photo is used as the cover unless you pick another. Projects appear in the website's Projects section; clicking one opens its description, photos and videos.
- **Services**: pick a service, then manage its **1–4 images** (add, replace, delete, choose the main image). Every upload shows a preview before it is saved. The main image is shown large on the left of the service window (and on the service card) with the others beside it; the layout adapts to the number of images. The last image of a service cannot be deleted, only replaced. Service wording is not editable.
- **Site Images**: manage the home-page **hero slider** (up to 10 images that fade automatically; add, reorder, hide/show, replace, delete), the **About section image**, and the two **team photos**. Every upload shows a preview before it is saved. Replacing an About/team photo updates the same record (no duplicates), and deleting an uploaded picture brings back the website's original one. Photos are resized by Cloudinary for phones and computers.
- **Messages**: contact-form inbox.

## Local development

```
npm install
cp .env.example .env     # for local use only set: ADMIN_EMAIL, ADMIN_PASSWORD (leave DB_* empty)
npm run dev              # http://localhost:3000  (admin: /admin/)
npm test
```
Without `DB_HOST` the API uses a temporary in-memory database and stores uploads in `uploads/`. Set `NODE_ENV=production` only on the server.
