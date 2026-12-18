import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const PROJECT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_ROOT = path.join(PROJECT_ROOT, "public");
const PORT = Number(process.env.PORT || 3000);
const API_BASE = (process.env.SYNCPAY_API_BASE_URL || "https://api.syncpayments.com.br/api/partner/v1").replace(/\/$/, "");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

let accessToken = "";
let tokenExpiresAt = 0;
const limits = new Map();

function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(body));
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function rateAllowed(req, key, max, windowMs) {
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
    .toString().split(",")[0].trim();
  const now = Date.now();
  const cacheKey = `${key}:${ip}`;
  const entry = limits.get(cacheKey);
  if (!entry || now >= entry.until) {
    limits.set(cacheKey, { count: 1, until: now + windowMs });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count += 1;
  return true;
}

async function readJson(req, maxBytes = 2048) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > maxBytes) throw new Error("Corpo da requisição muito grande.");
  }
  return JSON.parse(raw || "{}");
}

async function getAccessToken(force = false) {
  const clientId = process.env.SYNCPAY_CLIENT_ID;
  const clientSecret = process.env.SYNCPAY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("As credenciais SyncPay não estão configuradas no servidor.");
  }
  if (!force && accessToken && Date.now() < tokenExpiresAt - 60_000) return accessToken;

  const response = await fetch(`${API_BASE}/auth-token`, {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    console.error("SyncPay auth failed", response.status, data.message || data.error || "");
    throw new Error("A autenticação SyncPay falhou. Confira as credenciais e a autorização do IP do servidor.");
  }
  accessToken = data.access_token;
  tokenExpiresAt = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000;
  return accessToken;
}

async function syncpayRequest(endpoint, options = {}) {
  let token = await getAccessToken();
  let response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      "Accept": "application/json",
      "Authorization": `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });

  if (response.status === 401) {
    token = await getAccessToken(true);
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        "Accept": "application/json",
        "Authorization": `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers
      }
    });
  }
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

async function createPix(req, res) {
  if (!isAllowedOrigin(req)) return json(res, 403, { message: "Origem da solicitação não autorizada." });
  if (!rateAllowed(req, "create", 8, 60_000)) {
    return json(res, 429, { message: "Aguarde um instante antes de tentar gerar outro Pix." });
  }

  let payload;
  try {
    payload = await readJson(req);
  } catch {
    return json(res, 400, { message: "Não foi possível ler o valor selecionado." });
  }

  const amount = Math.round(Number(payload.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 1 || amount > 2000) {
    return json(res, 400, { message: "O valor deve estar entre R$ 1,00 e R$ 2.000,00." });
  }

  try {
    // Mesmo formato do backend de referência: somente amount e description.
    // Nenhum nome, CPF, e-mail ou telefone do pagador é solicitado ou enviado.
    const { response, data } = await syncpayRequest("/cash-in", {
      method: "POST",
      body: JSON.stringify({
        amount,
        description: "Contribuição Campanha Solidária Fabrício"
      })
    });

    if (!response.ok || !data.pix_code || !data.identifier) {
      console.error("SyncPay cash-in failed", response.status, data.message || data.errors || data.error || "");
      const message = response.status === 422
        ? "Não foi possível gerar o Pix agora. Tente novamente em instantes."
        : "A SyncPay não conseguiu gerar o Pix agora. Confira as credenciais e tente novamente.";
      return json(res, response.status === 422 ? 422 : 502, { message });
    }

    const qrCodeDataUrl = await QRCode.toDataURL(data.pix_code, {
      errorCorrectionLevel: "M", margin: 2, width: 256
    });
    return json(res, 200, {
      pixCode: data.pix_code,
      qrCodeDataUrl,
      identifier: data.identifier
    });
  } catch (error) {
    console.error("Pix generation failed", error.message);
    return json(res, 502, {
      message: "Não foi possível conectar à SyncPay. Tente novamente em instantes."
    });
  }
}

async function paymentStatus(req, res, url) {
  if (!isAllowedOrigin(req)) return json(res, 403, { message: "Origem da solicitação não autorizada." });
  if (!rateAllowed(req, "status", 30, 60_000)) {
    return json(res, 429, { message: "Muitas consultas de status. Aguarde um instante." });
  }

  const identifier = url.searchParams.get("identifier") || "";
  if (!/^[0-9a-f-]{36}$/i.test(identifier)) {
    return json(res, 400, { message: "Identificador de cobrança inválido." });
  }

  try {
    const { response, data } = await syncpayRequest(`/transaction/${encodeURIComponent(identifier)}`);
    if (!response.ok) {
      return json(res, response.status === 404 ? 404 : 502, {
        message: "Não foi possível consultar este pagamento."
      });
    }
    const status = data?.data?.status || data?.status;
    if (!["pending", "completed", "failed", "refunded", "med"].includes(status)) {
      return json(res, 502, { message: "A SyncPay devolveu um status não reconhecido." });
    }
    return json(res, 200, { status });
  } catch (error) {
    console.error("Payment status lookup failed", error.message);
    return json(res, 502, { message: "Não foi possível consultar o status na SyncPay." });
  }
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return json(res, 400, { message: "Endereço inválido." });
  }
  if (pathname === "/") pathname = "/index.html";

  const filename = path.resolve(PUBLIC_ROOT, `.${pathname}`);
  if (!filename.startsWith(PUBLIC_ROOT + path.sep)) {
    return json(res, 404, { message: "Arquivo não encontrado." });
  }

  try {
    const content = await fs.readFile(filename);
    const type = MIME[path.extname(filename).toLowerCase()];
    if (!type) return json(res, 404, { message: "Arquivo não encontrado." });
    res.writeHead(200, {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": type.startsWith("text/html") ? "no-cache" : "public, max-age=3600"
    });
    res.end(content);
  } catch {
    json(res, 404, { message: "Arquivo não encontrado." });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (req.method === "POST" && url.pathname === "/api/create-pix") return createPix(req, res);
  if (req.method === "GET" && url.pathname === "/api/payment-status") return paymentStatus(req, res, url);
  if (req.method !== "GET" && req.method !== "HEAD") {
    return json(res, 405, { message: "Método não permitido." });
  }
  if (req.method === "HEAD") return res.writeHead(405).end();
  return serveStatic(req, res, url);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Campanha Solidária Fabrício disponível na porta ${PORT}`);
});
