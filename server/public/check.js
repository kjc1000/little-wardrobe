const say = (t) => { document.getElementById("s").textContent = t; };
fetch("api/status").then((r) => r.json()).then(
  (s) => say(
    s.error === "no-database" ? "Not ready yet: the database isn't connected. Add a D1 binding named DB, then redeploy."
    : s.error ? "Not ready yet: the database gave an error. Check the binding named DB."
    : !s.setupCode ? "Nearly ready: add a secret named SETUP_CODE with at least 12 characters, then redeploy."
    : "Ready. You can turn on sharing in the app."),
  () => say("Not ready yet: the sharing service isn't running. Check that the root directory is set to server."),
);
