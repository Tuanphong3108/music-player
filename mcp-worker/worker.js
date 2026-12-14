/**
 * Media Player Android MCP Server (Cloudflare Worker + Durable Object WebSocket Hibernation)
 * Dành riêng cho Tuanphong3108/music-player (bản Android).
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
};

const TOOLS = [
  {
    name: "get_app_state",
    description: "Lấy trạng thái hiện tại của Media Player Android (bài đang phát, vị trí, thời lượng, shuffle, repeat, hẹn giờ tắt nhạc, trạng thái UI).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_library_tracks",
    description: "Tìm kiếm hoặc duyệt danh sách bài hát trong thư viện nhạc trên thiết bị (có thể lọc theo từ khóa, nghệ sĩ, album, phân trang).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa tìm theo tên bài hát, nghệ sĩ hoặc album (hỗ trợ tiếng Việt không dấu)." },
        artist: { type: "string", description: "Lọc theo tên nghệ sĩ." },
        album: { type: "string", description: "Lọc theo tên album." },
        offset: { type: "number", description: "Vị trí bắt đầu (mặc định 0)." },
        limit: { type: "number", description: "Số bài tối đa trả về (mặc định 50, tối đa 150)." },
      },
    },
  },
  {
    name: "get_track_metadata",
    description: "Đọc metadata chi tiết của một tệp nhạc (tiêu đề, nghệ sĩ, album, albumArtist, năm, thể loại, nhạc sĩ, ảnh bìa, và tuỳ chọn lời bài hát).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Tên bài hát / nghệ sĩ cần đọc metadata (bỏ trống để đọc bài đang phát)." },
        key: { type: "string", description: "Khóa nhận diện bài hát (key từ get_library_tracks)." },
        index: { type: "number", description: "Chỉ số bài trong thư viện." },
        includeLyrics: { type: "boolean", description: "Có trả về lời bài hát nhúng trong tệp hay không." },
      },
    },
  },
  {
    name: "play_track",
    description: "Phát một bài hát cụ thể, một playlist, hoặc danh sách bài đã thích trên Media Player Android. Nếu muốn phát bài đang nằm sẵn trong Queue mà không reset Queue, hãy đặt inQueue=true hoặc dùng play_queue_item.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Tên bài hát / nghệ sĩ muốn phát." },
        key: { type: "string", description: "Khóa bài hát (key)." },
        index: { type: "number", description: "Chỉ số bài trong hàng đợi hiện tại (hoặc thư viện)." },
        queueIndex: { type: "number", description: "Chỉ số bài trong hàng đợi (Queue) hiện tại — phát trực tiếp không reset Queue." },
        inQueue: { type: "boolean", description: "Đặt true để chỉ tìm và phát trong Queue hiện tại, không làm reset Queue." },
        playlistId: { type: "string", description: "ID playlist muốn phát." },
        playlistName: { type: "string", description: "Tên playlist muốn phát." },
        liked: { type: "boolean", description: "Đặt true để phát toàn bộ Bài hát đã thích." },
        shuffle: { type: "boolean", description: "Bật/tắt phát ngẫu nhiên trước khi phát." },
      },
    },
  },
  {
    name: "get_queue",
    description: "Xem danh sách hàng đợi (Queue) các bài hát đang chuẩn bị phát và vị trí bài hiện tại.",
    inputSchema: {
      type: "object",
      properties: {
        offset: { type: "number", description: "Vị trí bắt đầu (mặc định 0)." },
        limit: { type: "number", description: "Số bài tối đa trả về (mặc định 50, tối đa 150)." },
      },
    },
  },
  {
    name: "play_queue_item",
    description: "Bấm chọn phát một bài đang nằm trong hàng đợi (Queue) hiện tại theo vị trí index hoặc tên bài hát mà KHÔNG làm reset Queue.",
    inputSchema: {
      type: "object",
      properties: {
        index: { type: "number", description: "Chỉ số bài trong Queue hiện tại (từ get_queue)." },
        query: { type: "string", description: "Tên bài hát / nghệ sĩ cần chọn trong Queue hiện tại." },
        key: { type: "string", description: "Khóa bài hát trong Queue." },
      },
    },
  },
  {
    name: "reorder_queue",
    description: "Sắp xếp lại thứ tự bài hát trong hàng đợi (Queue) hiện tại bằng cách di chuyển một bài từ vị trí fromIndex sang toIndex.",
    inputSchema: {
      type: "object",
      properties: {
        fromIndex: { type: "number", description: "Vị trí hiện tại của bài trong Queue." },
        moveQuery: { type: "string", description: "Tên bài hát cần di chuyển (dùng nếu không truyền fromIndex)." },
        toIndex: { type: "number", description: "Vị trí đích mới trong Queue (bắt đầu từ 0)." },
      },
      required: ["toIndex"],
    },
  },
  {
    name: "remove_from_queue",
    description: "Loại bỏ một hoặc nhiều bài hát khỏi hàng đợi (Queue) hiện tại (chỉ bỏ khỏi Queue, tuyệt đối không xóa tệp trên máy).",
    inputSchema: {
      type: "object",
      properties: {
        index: { type: "number", description: "Chỉ số bài cần loại khỏi Queue." },
        indices: { type: "array", items: { type: "number" }, description: "Danh sách chỉ số bài cần loại khỏi Queue." },
        query: { type: "string", description: "Tên bài hát cần loại khỏi Queue." },
        key: { type: "string", description: "Khóa bài hát cần loại khỏi Queue." },
      },
    },
  },
  {
    name: "set_playback_modes",
    description: "Điều chỉnh chế độ phát ngẫu nhiên (shuffle), lặp lại (repeat), hoặc hẹn giờ tắt nhạc (sleep timer).",
    inputSchema: {
      type: "object",
      properties: {
        shuffle: { type: "boolean", description: "Bật (true) hoặc tắt (false) phát ngẫu nhiên." },
        repeat: {
          type: "string",
          enum: ["off", "all", "one"],
          description: "Chế độ lặp lại: off (tắt), all (lặp toàn bộ), one (lặp 1 bài).",
        },
        sleepMinutes: { type: "number", description: "Hẹn giờ tắt nhạc sau N phút." },
        sleepTracks: { type: "number", description: "Hẹn giờ tắt nhạc sau khi hết N bài." },
        cancelSleep: { type: "boolean", description: "Đặt true để hủy hẹn giờ tắt nhạc hiện tại." },
      },
    },
  },
  {
    name: "get_listening_stats",
    description: "Xem thống kê nghe nhạc (Listening Stats): tổng thời gian nghe, số lượt phát, bài hát và nghệ sĩ nghe nhiều nhất.",
    inputSchema: {
      type: "object",
      properties: {
        range: {
          type: "string",
          enum: ["7d", "30d", "all"],
          description: "Khoảng thời gian thống kê: 7d (7 ngày), 30d (30 ngày), all (toàn bộ).",
        },
      },
    },
  },
  {
    name: "list_playlists",
    description: "Liệt kê tất cả playlist hiện có trên Media Player Android (bao gồm cả playlist do AI tạo).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_playlist",
    description: "Tạo một playlist mới trên Media Player Android (tự động gắn nhãn do AI tạo giống AI PLAYLIST LAB).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Tên playlist mới." },
        queries: {
          type: "array",
          items: { type: "string" },
          description: "Danh sách tên bài hát hoặc từ khóa tìm kiếm để thêm vào playlist.",
        },
        keys: {
          type: "array",
          items: { type: "string" },
          description: "Danh sách key bài hát cụ thể (nếu đã biết từ get_library_tracks).",
        },
        autoPlay: { type: "boolean", description: "Phát ngay playlist sau khi tạo." },
      },
      required: ["name"],
    },
  },
  {
    name: "edit_playlist",
    description: "Chỉnh sửa playlist (đổi tên, thêm bài, loại bỏ bài khỏi playlist, sắp xếp lại thứ tự bài trong playlist hoặc xóa playlist — không bao giờ xóa tệp nhạc trên thiết bị).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID playlist cần sửa." },
        name: { type: "string", description: "Tên playlist hiện tại (dùng nếu không truyền id)." },
        newName: { type: "string", description: "Tên mới cho playlist." },
        addQueries: { type: "array", items: { type: "string" }, description: "Từ khóa các bài cần thêm." },
        addKeys: { type: "array", items: { type: "string" }, description: "Key các bài cần thêm." },
        removeQueries: { type: "array", items: { type: "string" }, description: "Từ khóa các bài cần loại bỏ khỏi playlist." },
        removeKeys: { type: "array", items: { type: "string" }, description: "Key các bài cần loại bỏ khỏi playlist." },
        removeIndices: { type: "array", items: { type: "number" }, description: "Chỉ số các bài cần loại bỏ khỏi playlist." },
        reorder: {
          type: "object",
          properties: {
            fromIndex: { type: "number", description: "Vị trí cũ trong playlist." },
            toIndex: { type: "number", description: "Vị trí mới trong playlist." },
          },
          required: ["fromIndex", "toIndex"],
          description: "Di chuyển 1 bài từ fromIndex sang toIndex trong playlist.",
        },
        orderedKeys: { type: "array", items: { type: "string" }, description: "Danh sách key theo thứ tự mới cho playlist." },
        delete: { type: "boolean", description: "Đặt true để xóa hẳn playlist này (chỉ xóa playlist, không xóa tệp nhạc)." },
      },
    },
  },
  {
    name: "get_liked_songs",
    description: "Xem danh sách các bài hát đã thích (Liked Songs).",
    inputSchema: {
      type: "object",
      properties: {
        offset: { type: "number", description: "Vị trí bắt đầu (mặc định 0)." },
        limit: { type: "number", description: "Số bài tối đa trả về (mặc định 50, tối đa 150)." },
      },
    },
  },
  {
    name: "toggle_like",
    description: "Thích hoặc bỏ thích một bài hát (mặc định là bài đang phát nếu không chỉ định).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Tên bài hát cần thích/bỏ thích." },
        key: { type: "string", description: "Key bài hát." },
        index: { type: "number", description: "Chỉ số bài trong thư viện." },
        liked: { type: "boolean", description: "Đặt true để thích, false để bỏ thích (bỏ trống để đảo trạng thái)." },
      },
    },
  },
  {
    name: "get_settings",
    description: "Đọc các cài đặt hiện tại của Media Player Android (giao diện, ngôn ngữ, gapless, crossfade, tốc độ, âm lượng, màu động, hiệu ứng, lời bài hát...).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_settings",
    description: "Cập nhật một số cài đặt của Media Player Android.",
    inputSchema: {
      type: "object",
      properties: {
        theme: { type: "string", enum: ["dark", "light", "system"], description: "Chế độ giao diện." },
        language: { type: "string", enum: ["vi", "en"], description: "Ngôn ngữ hiển thị." },
        gapless: { type: "boolean", description: "Phát liên tục không khoảng nghỉ (Gapless playback)." },
        crossfade: { type: "number", description: "Thời gian chuyển tiếp mượt giữa các bài (giây, 0-12)." },
        speed: { type: "number", description: "Tốc độ phát (0.25 - 4.0)." },
        volume: { type: "number", description: "Âm lượng (0.0 - 1.0)." },
        dynamicColor: { type: "boolean", description: "Đổi màu giao diện theo ảnh bìa bài hát." },
        reduceMotion: { type: "boolean", description: "Giảm chuyển động / hiệu ứng." },
        visualizer: { type: "boolean", description: "Bật/tắt sóng nhạc Visualizer." },
        autoLyrics: { type: "boolean", description: "Tự động mở lời bài hát." },
        normalizeVolume: { type: "boolean", description: "Cân bằng âm lượng giữa các bài." },
      },
    },
  },
  {
    name: "media_control",
    description: "Điều khiển phát nhạc nhanh trên Media Player Android (play, pause, toggle, next, prev, seek, shuffle, repeat).",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["play", "pause", "toggle", "next", "prev", "seek", "shuffle", "repeat"],
          description: "Hành động điều khiển phát nhạc.",
        },
        position_ms: {
          type: "number",
          description: "Vị trí tua tính bằng mili-giây (chỉ dùng khi action = seek).",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "list_ui_elements",
    description: "Liệt kê các nút, tab, ô nhập và phần tử UI đang hiển thị trên màn hình ứng dụng Android.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Số phần tử tối đa trả về (mặc định 60, tối đa 120).",
        },
      },
    },
  },
  {
    name: "tap_element",
    description: "Nhấn vào một phần tử UI đang hiển thị trên Media Player Android theo id, CSS selector hoặc text.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Thuộc tính id của phần tử." },
        selector: { type: "string", description: "CSS selector của phần tử." },
        text: { type: "string", description: "Nội dung text / aria-label của nút cần nhấn." },
      },
    },
  },
  {
    name: "input_text",
    description: "Nhập văn bản vào ô input/textarea đang hiển thị trên Media Player Android.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Thuộc tính id của ô nhập." },
        selector: { type: "string", description: "CSS selector của ô nhập." },
        text: { type: "string", description: "Label/placeholder gần đúng của ô nhập." },
        value: { type: "string", description: "Nội dung cần nhập." },
        submit: { type: "boolean", description: "Có gửi phím Enter sau khi nhập hay không." },
      },
      required: ["value"],
    },
  },
  {
    name: "scroll_view",
    description: "Cuộn danh sách hoặc trang đang mở trên Media Player Android.",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["up", "down"], description: "Hướng cuộn." },
        amount: { type: "number", description: "Khoảng cách cuộn (px), mặc định 420." },
        selector: { type: "string", description: "CSS selector vùng cuộn (tuỳ chọn)." },
      },
    },
  },
  {
    name: "navigate_back",
    description: "Thực hiện thao tác quay lại (Back) trong ứng dụng Media Player Android.",
    inputSchema: { type: "object", properties: {} },
  },
];

function jsonRes(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function randomToken(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Base64Url(str) {
  const data = new TextEncoder().encode(str);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(hash);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function parseBasicAuth(header) {
  if (!header || !header.startsWith("Basic ")) return null;
  try {
    const decoded = atob(header.slice(6).trim());
    const idx = decoded.indexOf(":");
    if (idx < 0) return null;
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return null;
  }
}

const APP_ICON_URL = "https://tuanphong3108.github.io/music-player/music_note.png";
const CONNECTOR_NAME = "Media Player Android";

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname;

    if (path === "/" || path === "/health") {
      return jsonRes({ ok: true, service: "media-player-mcp", name: CONNECTOR_NAME, icon: `${origin}/music_note.png` });
    }

    if (path === "/music_note.png" || path === "/favicon.ico" || path === "/apple-touch-icon.png") {
      try {
        const iconRes = await fetch(APP_ICON_URL);
        if (iconRes.ok) {
          return new Response(iconRes.body, {
            status: 200,
            headers: {
              "Content-Type": "image/png",
              "Cache-Control": "public, max-age=86400",
              ...CORS_HEADERS,
            },
          });
        }
      } catch {}
      return Response.redirect(APP_ICON_URL, 302);
    }

    if (path === "/.well-known/oauth-authorization-server") {
      return jsonRes({
        issuer: origin,
        client_name: CONNECTOR_NAME,
        service_name: CONNECTOR_NAME,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
        code_challenge_methods_supported: ["S256", "plain"],
        scopes_supported: ["media:read", "media:control"],
      });
    }

    if (
      path === "/.well-known/oauth-protected-resource" ||
      path === "/.well-known/oauth-protected-resource/mcp"
    ) {
      return jsonRes({
        resource: `${origin}/mcp`,
        resource_name: CONNECTOR_NAME,
        authorization_servers: [origin],
        bearer_methods_supported: ["header"],
        scopes_supported: ["media:read", "media:control"],
      });
    }

    // Định tuyến toàn bộ OAuth, WebSocket và MCP vào Durable Object singleton
    const id = env.BRIDGE.idFromName("global");
    const stub = env.BRIDGE.get(id);
    return stub.fetch(request);
  },
};

export class MediaPlayerBridgeDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.pending = new Map();
  }

  async getClients() {
    return (await this.state.storage.get("clients")) || {};
  }

  async getTokens() {
    return (await this.state.storage.get("tokens")) || {};
  }

  async getCodes() {
    return (await this.state.storage.get("codes")) || {};
  }

  async fetch(request) {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname;

    // 1. Đăng ký / đồng bộ Tên máy khách & Khoá OAuth từ Android app
    if (path === "/api/register" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const clientId = String(body.clientId || "").trim();
      const clientSecret = String(body.clientSecret || "").trim();
      if (!clientId || !clientSecret) {
        return jsonRes({ ok: false, error: "Missing clientId or clientSecret" }, 400);
      }
      const clients = await this.getClients();
      clients[clientId] = { clientSecret, updatedAt: Date.now() };
      await this.state.storage.put("clients", clients);
      return jsonRes({ ok: true, clientId });
    }

    // 2. Kết nối WebSocket nền từ Android app (MediaService -> GeminiMcpClient)
    if (path === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const clientId = String(url.searchParams.get("clientId") || "").trim();
      const secret = String(url.searchParams.get("secret") || "").trim();
      if (!clientId || !secret) {
        return new Response("Missing credentials", { status: 401 });
      }

      const clients = await this.getClients();
      if (clients[clientId] && clients[clientId].clientSecret !== secret) {
        return new Response("Invalid clientSecret", { status: 403 });
      }
      if (!clients[clientId]) {
        clients[clientId] = { clientSecret: secret, updatedAt: Date.now() };
        await this.state.storage.put("clients", clients);
      }

      // Đóng các kết nối cũ của cùng clientId để tránh trùng socket
      for (const ws of this.state.getWebSockets(clientId)) {
        try { ws.close(1000, "Replaced by new connection"); } catch {}
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server, [clientId]);
      return new Response(null, { status: 101, webSocket: client });
    }

    // 3. OAuth Authorize UI
    if (path === "/oauth/authorize") {
      const clientId = url.searchParams.get("client_id") || "";
      const redirectUri = url.searchParams.get("redirect_uri") || "";
      const state = url.searchParams.get("state") || "";
      const codeChallenge = url.searchParams.get("code_challenge") || "";
      const codeChallengeMethod = url.searchParams.get("code_challenge_method") || "";

      if (request.method === "GET") {
        const clients = await this.getClients();
        const isRegistered = !!(clientId && clients[clientId]);
        const warnHtml = isRegistered
          ? ""
          : `<div class="warn">Client ID này chưa được đồng bộ với máy chủ. Hãy mở app <b>Media Player Android → Cài đặt → Kết nối với Gemini</b> (và bật kết nối) trước khi bấm Liên kết.</div>`;
        const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${CONNECTOR_NAME} — Liên kết tài khoản</title>
<link rel="icon" type="image/png" href="${origin}/music_note.png"/>
<link rel="apple-touch-icon" href="${origin}/music_note.png"/>
<style>
  body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#111318;color:#e2e2e9;display:grid;place-items:center;min-height:100vh;padding:16px}
  .card{max-width:420px;width:100%;background:#1d2026;border:1px solid rgba(255,255,255,.1);border-radius:28px;padding:28px;box-sizing:border-box}
  .brand{display:flex;align-items:center;gap:12px;margin-bottom:14px}
  .brand img{width:40px;height:40px;border-radius:12px;object-fit:cover}
  .brand span{font-size:15px;font-weight:600;color:#e2e2e9}
  h1{font-size:20px;margin:0 0 8px}
  p{font-size:14px;color:#c4c6d0;line-height:1.5;margin:0 0 18px}
  .warn{background:rgba(255,180,171,.12);border:1px solid rgba(255,180,171,.35);color:#ffb4ab;border-radius:16px;padding:12px 14px;font-size:12.5px;line-height:1.45;margin-bottom:14px}
  .meta{background:#111318;border-radius:16px;padding:12px 14px;font-size:12px;color:#9ea2b0;margin-bottom:20px;word-break:break-all}
  button{width:100%;border:0;border-radius:999px;padding:14px 20px;font-size:15px;font-weight:600;cursor:pointer;background:#a8c7fa;color:#062e6f}
</style>
</head>
<body>
  <form class="card" method="POST" action="/oauth/authorize">
    <div class="brand">
      <img src="${origin}/music_note.png" alt="${CONNECTOR_NAME}"/>
      <span>${CONNECTOR_NAME}</span>
    </div>
    <h1>Liên kết tài khoản với Gemini?</h1>
    <p>Gemini sẽ có quyền đọc thư viện nhạc, phát nhạc, xem/sắp xếp hàng đợi, điều chỉnh chế độ phát/hẹn giờ, xem thống kê nghe nhạc, tạo/sửa playlist và chỉnh một số cài đặt ứng dụng.</p>
    ${warnHtml}
    <div class="meta"><b>Client ID:</b> ${clientId.replace(/[<>&"]/g, "")}</div>
    <input type="hidden" name="client_id" value="${clientId.replace(/"/g, "&quot;")}"/>
    <input type="hidden" name="redirect_uri" value="${redirectUri.replace(/"/g, "&quot;")}"/>
    <input type="hidden" name="state" value="${state.replace(/"/g, "&quot;")}"/>
    <input type="hidden" name="code_challenge" value="${codeChallenge.replace(/"/g, "&quot;")}"/>
    <input type="hidden" name="code_challenge_method" value="${codeChallengeMethod.replace(/"/g, "&quot;")}"/>
    <button type="submit">Liên kết & Cho phép kết nối</button>
  </form>
</body>
</html>`;
        return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }

      if (request.method === "POST") {
        const form = await request.formData();
        const cid = String(form.get("client_id") || "").trim();
        const rUri = String(form.get("redirect_uri") || "").trim();
        const st = String(form.get("state") || "");
        const cc = String(form.get("code_challenge") || "");
        const ccm = String(form.get("code_challenge_method") || "");

        const clients = await this.getClients();
        if (!clients[cid]) {
          return new Response("Unknown client_id. Hãy mở app Media Player Android -> Cài đặt -> Kết nối với Gemini trước rồi thử lại.", { status: 400 });
        }
        const code = randomToken(20);
        const codes = await this.getCodes();
        codes[code] = {
          clientId: cid,
          redirectUri: rUri,
          codeChallenge: cc,
          codeChallengeMethod: ccm,
          expiresAt: Date.now() + 5 * 60 * 1000,
        };
        await this.state.storage.put("codes", codes);

        const target = new URL(rUri);
        target.searchParams.set("code", code);
        if (st) target.searchParams.set("state", st);
        return Response.redirect(target.toString(), 302);
      }
    }

    // 4. OAuth Token Exchange
    if (path === "/oauth/token" && request.method === "POST") {
      const ct = request.headers.get("Content-Type") || "";
      let params;
      if (ct.includes("application/json")) {
        const j = await request.json().catch(() => ({}));
        params = new URLSearchParams(j);
      } else {
        params = new URLSearchParams(await request.text());
      }

      const basic = parseBasicAuth(request.headers.get("Authorization"));
      const clientId = String(params.get("client_id") || basic?.clientId || "").trim();
      const clientSecret = String(params.get("client_secret") || basic?.clientSecret || "").trim();
      const grantType = String(params.get("grant_type") || "");

      const clients = await this.getClients();
      if (!clientId || !clients[clientId] || clients[clientId].clientSecret !== clientSecret) {
        return jsonRes({ error: "invalid_client" }, 401);
      }

      const tokens = await this.getTokens();

      if (grantType === "authorization_code") {
        const code = String(params.get("code") || "");
        const codeVerifier = String(params.get("code_verifier") || "");
        const codes = await this.getCodes();
        const rec = codes[code];
        if (!rec || rec.clientId !== clientId || rec.expiresAt < Date.now()) {
          return jsonRes({ error: "invalid_grant" }, 400);
        }
        if (rec.codeChallenge) {
          const expected = rec.codeChallengeMethod === "S256"
            ? await sha256Base64Url(codeVerifier)
            : codeVerifier;
          if (expected !== rec.codeChallenge) {
            return jsonRes({ error: "invalid_grant", error_description: "PKCE mismatch" }, 400);
          }
        }
        delete codes[code];
        await this.state.storage.put("codes", codes);

        const accessToken = "mpa_" + randomToken(24);
        const refreshToken = "mpr_" + randomToken(24);
        tokens[accessToken] = { clientId, refreshToken, expiresAt: Date.now() + 30 * 24 * 3600 * 1000 };
        await this.state.storage.put("tokens", tokens);

        return jsonRes({
          access_token: accessToken,
          refresh_token: refreshToken,
          token_type: "Bearer",
          expires_in: 30 * 24 * 3600,
        });
      }

      if (grantType === "refresh_token") {
        const rt = String(params.get("refresh_token") || "");
        const found = Object.entries(tokens).find(([, v]) => v.refreshToken === rt && v.clientId === clientId);
        if (!found) return jsonRes({ error: "invalid_grant" }, 400);
        delete tokens[found[0]];
        const accessToken = "mpa_" + randomToken(24);
        const refreshToken = "mpr_" + randomToken(24);
        tokens[accessToken] = { clientId, refreshToken, expiresAt: Date.now() + 30 * 24 * 3600 * 1000 };
        await this.state.storage.put("tokens", tokens);
        return jsonRes({
          access_token: accessToken,
          refresh_token: refreshToken,
          token_type: "Bearer",
          expires_in: 30 * 24 * 3600,
        });
      }

      return jsonRes({ error: "unsupported_grant_type" }, 400);
    }

    // 5. MCP Endpoint (/mcp)
    if (path === "/mcp") {
      const auth = request.headers.get("Authorization") || "";
      const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const tokens = await this.getTokens();
      const tok = tokens[bearer];
      if (!bearer || !tok || tok.expiresAt < Date.now()) {
        return jsonRes(
          { error: "unauthorized" },
          401,
          { "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` }
        );
      }

      if (request.method !== "POST") {
        return jsonRes({ ok: true, server: CONNECTOR_NAME, name: CONNECTOR_NAME, icon: `${origin}/music_note.png` });
      }

      const rpc = await request.json().catch(() => null);
      if (!rpc || !rpc.method) {
        return jsonRes({ jsonrpc: "2.0", id: rpc?.id ?? null, error: { code: -32600, message: "Invalid Request" } }, 400);
      }

      const { id, method, params } = rpc;

      if (method === "initialize") {
        return jsonRes({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: {
              name: CONNECTOR_NAME,
              title: CONNECTOR_NAME,
              version: "1.1.0",
              icons: [
                {
                  src: `${origin}/music_note.png`,
                  mimeType: "image/png",
                },
              ],
            },
          },
        });
      }

      if (method === "notifications/initialized") {
        return new Response(null, { status: 202, headers: CORS_HEADERS });
      }

      if (method === "ping") {
        return jsonRes({ jsonrpc: "2.0", id, result: {} });
      }

      if (method === "tools/list") {
        return jsonRes({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      }

      if (method === "tools/call") {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        try {
          const data = await this.dispatchToAndroid(tok.clientId, toolName, toolArgs);
          return jsonRes({
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
            },
          });
        } catch (err) {
          return jsonRes({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: String(err?.message || err) }],
            },
          });
        }
      }

      return jsonRes({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }

    return jsonRes({ error: "Not found" }, 404);
  }

  async dispatchToAndroid(clientId, tool, args) {
    const sockets = this.state.getWebSockets(clientId);
    if (!sockets || sockets.length === 0) {
      throw new Error("Ứng dụng Media Player Android hiện đang ngoại tuyến. Hãy mở app và bật 'Kết nối với Gemini'.");
    }
    const ws = sockets[sockets.length - 1];
    const cmdId = randomToken(12);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(cmdId);
        reject(new Error("Hết thời gian chờ phản hồi từ ứng dụng Android (28s)."));
      }, 28000);

      this.pending.set(cmdId, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });

      ws.send(JSON.stringify({ type: "cmd", id: cmdId, tool, args }));
    });
  }

  async webSocketMessage(ws, message) {
    try {
      const msg = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      if (msg.type === "res" && msg.id && this.pending.has(msg.id)) {
        const waiter = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.ok) waiter.resolve(msg.data ?? { ok: true });
        else waiter.reject(new Error(msg.error || "Android command failed"));
      }
    } catch {
      // ignore malformed
    }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch {}
  }
}
