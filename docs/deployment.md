# Deploying Just Play

Just Play is a Node.js 22 (`>= 22.12`) monorepo where the Express server (`npm start`) serves the API, Socket.IO realtime gateway, and the built Vite client (`client/dist`) when `NODE_ENV=production`.

---

## 1. Prerequisites (Database & Media)

### MongoDB Atlas (Replica Set Required)

Just Play uses MongoDB transactions for live ball-by-ball scoring, match creation, claims, and team joins, so a **replica set** connection string is required (MongoDB Atlas M0 free tier and dedicated clusters are replica sets by default).

1. Create a free M0 (or paid) cluster in [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Create a database user with read/write permissions (`readWriteAnyDatabase` or read/write on your chosen database).
3. Under **Network Access**, allow your hosting provider's outbound IPs (or `0.0.0.0/0` if dynamic IPs are used, protected by a strong DB password and TLS).
4. Copy the `mongodb+srv://...` SRV connection string and append a database name (for example, `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/justplay?retryWrites=true&w=majority`).

### Cloudinary (Images & Moment Videos)

In production, Moment video uploads and user/team avatars use Cloudinary rather than local disk.

1. Create an account in [Cloudinary](https://cloudinary.com/).
2. Go to **Settings → API Keys** (or the **Programmable Media Dashboard**) and copy your **Cloud Name**, **API Key**, and **API Secret** (or copy the single **API Environment variable** `cloudinary://...` string as `CLOUDINARY_URL`).
3. _(Optional)_ If you want a custom upload preset applied to uploaded assets, create one under **Settings → Upload → Upload presets** and set `CLOUDINARY_UPLOAD_PRESET`. Server uploads are already signed with your API key/secret, so a preset is not required.

---

## 2. Environment Variables

Configure these environment variables on your host before booting in production (`NODE_ENV=production` is required; `JWT_SECRET` must be at least 32 characters):

- `MONGODB_URI`: MongoDB Atlas replica set connection URI used for all database reads, writes, and transactions.
- `JWT_SECRET`: Secret key (at least 32 characters; generate with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`) used to sign access tokens.
- `TRUST_PROXY=1`: Tells Express to trust the reverse proxy `X-Forwarded-*` headers so IP rate limiting and cookies work accurately.
- `CLIENT_ORIGIN`: Exact `https://` origin of the web app allowed by CORS, CSRF origin checks, and Content Security Policy (for example, `https://justplay.onrender.com`).
- `PUBLIC_ORIGIN`: Public `https://` base URL used to construct share links, Open Graph image URLs, and email verification/reset links.
- `CLOUDINARY_CLOUD_NAME`: Cloudinary cloud name identifying your media storage account.
- `CLOUDINARY_API_KEY`: Cloudinary API key used by the server to upload, inspect, and clean up Moment videos and avatars.
- `CLOUDINARY_API_SECRET`: Cloudinary API secret used to authenticate signed server media requests and cleanups.
- `CLOUDINARY_URL`: Alternative single `cloudinary://<api_key>:<api_secret>@<cloud_name>` connection string (used as fallback if the 3 individual Cloudinary variables above are not set).
- `CLOUDINARY_UPLOAD_PRESET`: Optional name of a Cloudinary upload preset applied to uploaded media assets.
- `RESEND_API_KEY`: API key for [Resend](https://resend.com/) used to send password reset and recovery-email verification emails.
- `MAIL_FROM`: Verified sender header for outgoing transactional emails (for example, `Just Play <no-reply@yourdomain.com>`).
- `LEADERBOARD_MIN_OVERS`: Minimum scheduled overs per innings required for a completed match to count toward global leaderboards (defaults to `5`).
- `LEADERBOARD_MIN_REGISTERED_PER_SIDE`: Minimum registered players required on each team for a completed match to qualify for global leaderboards (defaults to `0`).

---

## 3. Deploy on Render

You can deploy either natively with Node or via the included `Dockerfile`.

### Option A: Render Web Service (Native Node Build)

1. Push your repository to GitHub and open **New → Web Service** in the [Render Dashboard](https://dashboard.render.com/).
2. Connect the repository and set:
   - **Environment**: `Node`
   - **Branch**: `main`
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/v1/health`
3. Add `NODE_ENV=production` and all environment variables listed in Section 2 under **Environment**.
4. Click **Create Web Service**. Once live, update `CLIENT_ORIGIN` and `PUBLIC_ORIGIN` to the assigned `https://<service>.onrender.com` URL (or your custom domain) and redeploy if needed.

### Option B: Render Web Service (Docker)

1. Choose **Environment: Docker** in Render (it automatically detects the root `Dockerfile`).
2. Set **Health Check Path** to `/api/v1/health`.
3. Add `NODE_ENV=production` (or rely on the image default) and all environment variables from Section 2.

---

## 4. Alternative: Deploy on Railway

1. Create a new project in [Railway](https://railway.app/) and select **Deploy from GitHub repo**.
2. Railway detects either the root `Dockerfile` or Railpack/Nixpacks Node 22:
   - If using **Docker** (recommended), Railway builds the multi-stage `Dockerfile` and runs `npm start` automatically.
   - If building natively without Docker, set **Build Command** to `npm ci && npm run build` and **Start Command** to `npm start`.
3. Under **Settings → Networking**, generate a public domain (or bind your custom domain) and set **Healthcheck Path** to `/api/v1/health`.
4. Under **Variables**, set `NODE_ENV=production` and every variable listed in Section 2, using your Railway `https://` domain for `CLIENT_ORIGIN` and `PUBLIC_ORIGIN`.

---

## 5. Post-Deploy Tasks (Run Once After First Deploy)

Open a one-off shell in Render (**Shell** tab) or run via the Railway CLI (`railway run ...`) against your production environment variables:

1. **Backfill player stats and visibility flags** (safe and idempotent if the database already contains matches):

   ```bash
   npm run backfill
   ```

2. **Promote your first admin account** (sign up normally in the app first, then run with your email address or `@username`):

   ```bash
   npm run makeAdmin -- you@example.com
   ```

   Admin users gain access to `/admin` (Moderation) from the navigation menu to review reported Moments, hide/unhide clips, dismiss reports, or delete content.
