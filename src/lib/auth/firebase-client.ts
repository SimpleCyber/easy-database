"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from "firebase/auth";
import { getFirebaseClientConfig, isFirebaseClientConfigured } from "@/lib/env";
import type { OwnerUser } from "@/lib/auth/types";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) {
    return cachedApp;
  }
  if (getApps().length > 0) {
    cachedApp = getApp();
    return cachedApp;
  }
  const config = getFirebaseClientConfig();
  cachedApp = initializeApp(config);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  user: OwnerUser;
}> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  const credential = await signInWithPopup(auth, provider);
  const firebaseUser = credential.user;
  const idToken = await firebaseUser.getIdToken();

  return {
    idToken,
    user: {
      uid: firebaseUser.uid,
      email: (firebaseUser.email ?? "").trim().toLowerCase(),
      ...(firebaseUser.displayName ? { name: firebaseUser.displayName } : {}),
      ...(firebaseUser.photoURL ? { picture: firebaseUser.photoURL } : {}),
    },
  };
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseClientConfigured() && getApps().length === 0) {
    return;
  }
  try {
    const auth = getFirebaseAuth();
    await signOut(auth);
  } catch {
    // Ignore client sign-out errors if Firebase was not initialized in this browser session.
  }
}
