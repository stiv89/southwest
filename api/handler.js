import { handleSimulationApi } from "../server/http-handler.mjs";

export default async function handler(req, res) {
  const forwarded = req.headers["x-forwarded-uri"] || req.headers["x-invoke-path"] || req.headers["x-vercel-original-url"];
  if (forwarded && !String(req.url || "").includes("/api/simulation") && !String(req.url || "").includes("/api/weather")) {
    req.url = String(forwarded);
  }
  const handled = await handleSimulationApi(req, res);
  if (!handled) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "not_found", url: req.url || "" }));
  }
}
