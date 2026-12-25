import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

export const isFirebaseMode =
  import.meta.env.VITE_USE_FIREBASE === "true" &&
  Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let primaryApp: FirebaseApp | null = null;
let secondaryApp: FirebaseApp | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (primaryApp) return primaryApp;
  const existing = getApps().find((a) => a.name === "[DEFAULT]");
  primaryApp = existing || initializeApp(firebaseConfig);
  return primaryApp;
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

export function getFirestoreDb(): Firestore {
  return getFirestore(getFirebaseApp());
}

export function getFirebaseStorage(): FirebaseStorage {
  return getStorage(getFirebaseApp());
}

/**
 * Secondary Firebase App instance used by Super Admin when creating new admin accounts
 * so the Super Admin's own auth session is never replaced.
 */
export function getSecondaryAuth(): Auth {
  if (!secondaryApp) {
    const existing = getApps().find((a) => a.name === "admin-provisioner");
    secondaryApp = existing || initializeApp(firebaseConfig, "admin-provisioner");
  }
  return getAuth(secondaryApp);
}
