import { getKmciWeather, getRegionalWeather } from "./weather-kmci.mjs";
import {
  acceptOffer,
  approveGateChange,
  claimHotel,
  completeStationTask,
  ensureDefaultSession,
  resetClassroomSession,
  joinSession,
  offerNewFlight,
  passengerByToken,
  publishPassengerDemo,
  readSession,
  recordWeatherNote,
  rejectGateChange,
  simulateInboundDelay,
  subscribeSse,
  updateAlertDesk,
  updatePassengerMessages,
  updateTaskDesk,
} from "./simulation-store.mjs";

function readBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
  return true;
}

export async function handleSimulationApi(req, res, context = {}) {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/simulation") && !url.pathname.startsWith("/api/weather")) return false;

  try {
    if (url.pathname === "/api/weather/region" && req.method === "GET") {
      try {
        return sendJson(res, 200, await getRegionalWeather({ refresh: url.searchParams.get("refresh") === "1" }));
      } catch (error) {
        return sendJson(res, 503, { error: error instanceof Error ? error.message : "weather_unavailable" });
      }
    }
    if (url.pathname === "/api/weather/kmci" && req.method === "GET") {
      try {
        return sendJson(res, 200, await getKmciWeather());
      } catch (error) {
        return sendJson(res, 503, { error: error instanceof Error ? error.message : "weather_unavailable" });
      }
    }
    if (url.pathname === "/api/simulation/session" && req.method === "GET") {
      return sendJson(res, 200, ensureDefaultSession());
    }
    if (url.pathname === "/api/simulation/reset" && req.method === "POST") {
      return sendJson(res, 200, resetClassroomSession());
    }
    if (url.pathname === "/api/simulation/lan-origin" && req.method === "GET") {
      context.ensureTunnel?.();
      return sendJson(res, 200, {
        origin: context.lanOrigin?.() ?? null,
        public: Boolean(context.lanPublic?.()),
      });
    }
    if (url.pathname === "/api/simulation/state" && req.method === "GET") {
      const sessionId = url.searchParams.get("sessionId");
      const state = sessionId ? readSession(sessionId) : ensureDefaultSession();
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/events" && req.method === "GET") {
      const sessionId = url.searchParams.get("sessionId");
      if (!sessionId) return sendJson(res, 400, { error: "session_required" });
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      if (process.env.VERCEL) {
        const state = readSession(sessionId);
        if (state) res.write(`data: ${JSON.stringify(state)}\n\n`);
        res.end();
        return true;
      }
      const unsubscribe = subscribeSse(sessionId, res);
      req.on("close", unsubscribe);
      return true;
    }
    if (url.pathname === "/api/simulation/join" && req.method === "POST") {
      const body = await readBody(req);
      const result = joinSession(body.sessionId, body.token ?? null);
      if (result.error) return sendJson(res, 409, result);
      return sendJson(res, 200, result);
    }
    if (url.pathname === "/api/simulation/passenger" && req.method === "GET") {
      const passenger = passengerByToken(url.searchParams.get("sessionId"), url.searchParams.get("token"));
      if (!passenger) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, { passenger });
    }
    if (url.pathname === "/api/simulation/delay" && req.method === "POST") {
      const body = await readBody(req);
      const state = simulateInboundDelay(body.sessionId);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/passenger-demo" && req.method === "POST") {
      const body = await readBody(req);
      const state = publishPassengerDemo(body.sessionId, body.action);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/claim-hotel" && req.method === "POST") {
      const body = await readBody(req);
      const result = claimHotel(body.sessionId, body.token);
      if (result.error && !result.state) return sendJson(res, 400, result);
      return sendJson(res, 200, result);
    }
    if (url.pathname === "/api/simulation/approve-gate" && req.method === "POST") {
      const body = await readBody(req);
      const state = approveGateChange(body.sessionId);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/reject-gate" && req.method === "POST") {
      const body = await readBody(req);
      const state = rejectGateChange(body.sessionId);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/offer" && req.method === "POST") {
      const body = await readBody(req);
      const state = offerNewFlight(body.sessionId, body.passengerId);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/accept-offer" && req.method === "POST") {
      const body = await readBody(req);
      const result = acceptOffer(body.sessionId, body.token);
      if (result.error && !result.state) return sendJson(res, 400, result);
      return sendJson(res, 200, result);
    }
    if (url.pathname === "/api/simulation/passenger-message" && req.method === "POST") {
      const body = await readBody(req);
      const state = updatePassengerMessages(body.sessionId, body);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/task-desk" && req.method === "POST") {
      const body = await readBody(req);
      const state = updateTaskDesk(body.sessionId, body);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/alert-desk" && req.method === "POST") {
      const body = await readBody(req);
      const state = updateAlertDesk(body.sessionId, body);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/weather-note" && req.method === "POST") {
      const body = await readBody(req);
      const state = recordWeatherNote(body.sessionId, body);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    if (url.pathname === "/api/simulation/complete-task" && req.method === "POST") {
      const body = await readBody(req);
      const state = completeStationTask(body.sessionId, body.taskId);
      if (!state) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, state);
    }
    return sendJson(res, 404, { error: "unknown_route" });
  } catch (error) {
    return sendJson(res, 500, { error: error instanceof Error ? error.message : "server_error" });
  }
}
