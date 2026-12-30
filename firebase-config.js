(() => {
  "use strict";

  // Public web configuration for Firebase project jesus-chat-c1ad4
  // (account: aniketw3699@gmail.com, Spark/free plan).
  // This is a client identifier, not a secret. Access is controlled by
  // Firebase Authentication, Firestore security rules, and authorized domains.
  const firebaseConfig = {
    apiKey: "AIzaSyDy88ukl5IXRca6Hx_w9tvBYDvwhzrOT2g",
    authDomain: "jesus-chat-c1ad4.firebaseapp.com",
    projectId: "jesus-chat-c1ad4",
    storageBucket: "jesus-chat-c1ad4.firebasestorage.app",
    messagingSenderId: "724528866652",
    appId: "1:724528866652:web:bdaa834839d60259c94d99"
  };

  window.ONEINTOONE_FIREBASE_CONFIG = Object.freeze(firebaseConfig);

  // The reserved /__/firebase/init.js URL initializes the app on Firebase
  // Hosting. On Vercel/Cloudflare/localhost it may not, so initialize here
  // when the compat SDK is present and no app exists yet. Deferred scripts
  // run in order, so this runs after the SDK and init.js.
  try {
    if (typeof firebase !== "undefined" && firebase.initializeApp) {
      if (!firebase.apps || firebase.apps.length === 0) {
        firebase.initializeApp(firebaseConfig);
      }
    }
  } catch (_) {
    // Auth UI already reports a loading/unavailable state if Firebase is absent.
  }
})();
