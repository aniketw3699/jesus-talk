export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/__/auth/")) {
      const target = "https://jesus-chat-c1ad4.firebaseapp.com" + url.pathname + url.search;
      return fetch(target, { method: request.method, headers: request.headers, body: ["GET","HEAD"].includes(request.method) ? undefined : request.body, redirect: "manual" });
    }
    return env.ASSETS.fetch(request);
  }
};
