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

1. **Database:** create a MongoDB Atlas cluster and copy its connection string.
2. **Backend (HTTPS):** on Render, choose *New → Blueprint* and point it at this repo; `render.yaml` builds `backend/Dockerfile`. Set `MONGO_URL`, `OWNER_PASSWORD`, and `KITCHEN_PASSWORD`. MongoDB is required because the production blueprint disables the in-memory fallback. The API is served at `https://quickdine-api.onrender.com`.
3. **Frontend:** on Vercel, deploy this repo. The root `vercel.json` builds `frontend/` and proxies `/api/*` requests to the Render backend, so production uses same-origin requests and does not need `VITE_API_URL` or production CORS configuration. If Render assigns a different service hostname, update the rewrite destination in `vercel.json`.

## Staff pages

- `/kitchen.html`: kitchen password; moves orders pending → preparing → ready → served.
- `/owner.html`: owner password; sees every table, cancels orders, marks tables paid.
- `/qrcodes.html`: printable QR codes for each table.
