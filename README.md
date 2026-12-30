# The Fisher Ministries Church Finance System

Full-stack React + Express application using Firebase Authentication and Cloud Firestore. PostgreSQL is not used.

## Requirements
- Node.js 20 or newer
- A Firebase project with Authentication (Email/Password) and Cloud Firestore enabled
- A Firebase service account for the Express server

## Setup
1. Copy `server/.env.example` to `server/.env` and add Firebase Admin service-account credentials.
2. Copy `client/.env.example` to `client/.env` and add the Firebase Web App configuration.
3. In Firebase Console, enable Authentication > Sign-in method > Email/Password.
4. Create a Firestore database. Start in production mode. The server uses Firebase Admin SDK and verifies all API requests.
5. In one terminal: `cd server && npm install && npm run dev`
6. In another terminal: `cd client && npm install && npm run dev`
7. Open `http://localhost:5173` and create the first administrator.

The first-admin endpoint is open only while no administrator document exists. Subsequent setup attempts are rejected. The server verifies Firebase ID tokens for protected API routes.

## Current features
- First administrator setup and Firebase email/password sign-in
- Express API authenticated with Firebase Admin SDK
- Firestore transaction storage
- Income and expense recording, listing and deletion
- Dashboard totals and 10% allocation calculation

The 10% allocation is currently calculated from all income totals for the dashboard; it is not automatically deducted from stored transactions. Confirm the church's financial policy before relying on it for accounting.

## Deployment
Deploy the Express server as a Node web service and the Vite client as a static site. Configure `CLIENT_ORIGIN` on the server with the deployed frontend origin, and set the four `VITE_FIREBASE_*` variables on the frontend build environment. Set the Firebase Admin credentials as protected server environment variables. Never commit `.env` files or service-account JSON keys.
