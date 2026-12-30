
import "dotenv/config";
import admin from "firebase-admin";

const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
const privateKey = process.env.FIREBASE_PRIVATE_KEY
  ?.replace(/^["']|["']$/g, "")
  .replace(/\\n/g, "\n");

console.log("Firebase project ID:", projectId);
console.log("Firebase client email:", clientEmail);
console.log("Firebase private key loaded:", Boolean(privateKey));

if (!projectId || !clientEmail || !privateKey) {
  throw new Error("Firebase credentials are missing or incomplete.");
}

admin.initializeApp({
  credential: admin.credential.cert({
    projectId,
    clientEmail,
    privateKey,
  }),
});

export const auth = admin.auth();
export const db = admin.firestore();
export const FieldValue = admin.firestore.FieldValue;
