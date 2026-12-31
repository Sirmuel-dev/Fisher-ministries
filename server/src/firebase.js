
import 'dotenv/config';

import {
  initializeApp,
  getApps,
  cert
} from 'firebase-admin/app';

import { getAuth } from 'firebase-admin/auth';

import {
  getFirestore,
  FieldValue
} from 'firebase-admin/firestore';

// Firebase Admin environment variables
const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;

const privateKey = process.env.FIREBASE_PRIVATE_KEY
  ?.replace(/^["']|["']$/g, '')
  .replace(/\\n/g, '\n')
  .trim();

if (!projectId || !clientEmail || !privateKey) {
  throw new Error(
    'Missing Firebase Admin credentials. Check FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.'
  );
}

// Initialise Firebase Admin
const firebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey
      }),
      projectId
    });

// Export Firebase services
export const auth = getAuth(firebaseApp);

export const db = getFirestore(firebaseApp);

export { FieldValue };

export default firebaseApp;
