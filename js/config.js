(() => {
  const path = window.location.pathname || "";
  const match = path.match(/^(.*?)(?:\/(?:commander|cuisine|suivi)(?:\.html)?\/?|\/index\.html\/?|\/)?$/);
  let base = "";
  if (path.includes("/delpadre")) {
    base = "/delpadre";
  } else if (match && match[1] && match[1] !== "") {
    // sous-dossier éventuel hors racine
    base = match[1];
  }
  window.ODP_BASE = base.replace(/\/$/, "");
  window.odpUrl = (p) => `${window.ODP_BASE}${p.startsWith("/") ? p : `/${p}`}`;
})();
