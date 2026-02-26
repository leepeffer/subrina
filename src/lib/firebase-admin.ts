import admin from "firebase-admin";

let app: admin.app.App | undefined;

function getApp(): admin.app.App {
  if (app) return app;

  const existing = admin.apps.filter(
    (firebaseApp): firebaseApp is admin.app.App => firebaseApp !== null
  );
  if (existing.length > 0) {
    app = existing[0];
    return app;
  }

  // On Cloud Run / Firebase App Hosting, default credentials work automatically
  // For local dev, use service account env vars
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    app = admin.initializeApp({
      credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
    });
  } else if (projectId) {
    // Deployed environment — use Application Default Credentials
    app = admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId,
    });
  } else {
    // Fallback — let ADC discover everything
    app = admin.initializeApp();
  }

  return app;
}

export function getAdminFirestore(): admin.firestore.Firestore {
  return admin.firestore(getApp());
}

export function getAdminAuth(): admin.auth.Auth {
  return admin.auth(getApp());
}
