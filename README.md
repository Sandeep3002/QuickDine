# QuickDine

QR-code table ordering: diners scan a table QR, order from the menu and ask for the bill; the kitchen and owner dashboards update live.

## Project Structure

- `frontend/`: Vite multi-page site (plain JavaScript). All data comes from the backend via `src/api.js`.
- `backend/`: FastAPI + MongoDB API.

## Local development

```powershell
# Backend (http://localhost:8000)
cd backend
pip install -r requirements.txt
copy .env.example .env      # then set OWNER_PASSWORD / KITCHEN_PASSWORD
uvicorn app.main:app --reload --port 8000

# Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

Without MongoDB the backend uses an in-memory store (data is lost on restart). Run the tests with `python -m pytest tests` from `backend/`.

To test on a phone over Wi-Fi, set `VITE_SITE_URL=http://<your-PC-LAN-IP>:5173` in `frontend/.env.local`. Vite proxies `/api/*` to the backend, so no extra CORS origin is needed.

## Deploying

The whole app (frontend and API) deploys as one Vercel project.

1. **Database:** create a MongoDB Atlas cluster, allow network access from `0.0.0.0/0`, and copy its `mongodb+srv://` connection string.
2. **Vercel:** import this repo with Root Directory `./` and preset *Other*. The root `vercel.json` builds `frontend/` and routes `/api/*` to the FastAPI app in `api/index.py`.
3. **Environment variables:** set `MONGO_URL`, `ALLOW_MEMORY_DB=false`, `AUTH_SECRET`, `OWNER_PASSWORD`, `KITCHEN_PASSWORD`, and `ENABLE_DOCS=false`, then redeploy.

## Staff pages

- `/kitchen.html`: kitchen password; moves orders pending → preparing → ready → served.
- `/owner.html`: owner password; sees every table, cancels orders, marks tables paid.
- `/qrcodes.html`: printable QR codes for each table.
