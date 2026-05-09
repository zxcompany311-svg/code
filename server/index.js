import cors from "cors";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "data");
const uploadsDir = path.join(__dirname, "uploads");
const distDir = path.join(__dirname, "..", "dist");
const songsFile = path.join(dataDir, "songs.json");
const port = Number(process.env.PORT || 3001);
const adminUser = process.env.ADMIN_USER || "admin";
const isProduction = process.env.NODE_ENV === "production";
const adminPassword = process.env.ADMIN_PASSWORD || (isProduction ? "" : "family123");
const adminTokens = new Set();

const app = express();

await mkdir(dataDir, { recursive: true });
await mkdir(uploadsDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (_request, file, callback) => {
      const ext = path.extname(file.originalname || ".mp3");
      callback(null, `${Date.now()}-${Math.random().toString(16).slice(2)}${ext}`);
    },
  }),
  limits: {
    fileSize: 30 * 1024 * 1024,
  },
});

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(uploadsDir));

async function readSongs() {
  try {
    const raw = await readFile(songsFile, "utf8");
    const songs = JSON.parse(raw);
    return Array.isArray(songs) ? songs : [];
  } catch {
    await writeFile(songsFile, "[]\n", "utf8");
    return [];
  }
}

async function writeSongs(songs) {
  await writeFile(songsFile, `${JSON.stringify(songs, null, 2)}\n`, "utf8");
}

function cleanText(value, fallback = "") {
  return String(value || fallback).trim();
}

function normalizeNotes(value) {
  return cleanText(value)
    .replace(/[，,]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

function makeMelodySong(body) {
  const title = cleanText(body.title);
  const notes = normalizeNotes(body.notes);
  if (!title || !notes) return null;

  return {
    id: `server-melody-${Date.now()}`,
    kind: "melody",
    title,
    artist: cleanText(body.artist, "家庭歌本"),
    notes,
    fullNotes: normalizeNotes(body.fullNotes) || undefined,
    category: body.category || "家庭歌本",
    difficulty: body.difficulty || (notes.split(" ").length <= 5 ? "hard" : "normal"),
    source: cleanText(body.source, body.sourceUrl ? "后台录入，有来源链接" : "后台录入"),
    sourceUrl: cleanText(body.sourceUrl) || undefined,
    sourceStatus: body.sourceStatus || "待校准",
    createdAt: new Date().toISOString(),
  };
}

function requireAdmin(request, response, next) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !adminTokens.has(token)) {
    response.status(401).json({ error: "需要登录后台" });
    return;
  }
  next();
}

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});

app.post("/api/admin/login", (request, response) => {
  if (cleanText(request.body.username) !== adminUser || cleanText(request.body.password) !== adminPassword) {
    response.status(401).json({ error: "账号或密码不正确" });
    return;
  }
  const token = crypto.randomUUID();
  adminTokens.add(token);
  response.json({ token, username: adminUser });
});

app.post("/api/admin/logout", requireAdmin, (request, response) => {
  const token = request.headers.authorization.slice(7);
  adminTokens.delete(token);
  response.json({ ok: true });
});

app.get("/api/songs", async (_request, response) => {
  response.json(await readSongs());
});

app.post("/api/melody-songs", requireAdmin, async (request, response) => {
  const song = makeMelodySong(request.body);
  if (!song) {
    response.status(400).json({ error: "歌名和简谱不能为空" });
    return;
  }
  const songs = await readSongs();
  const nextSongs = [song, ...songs];
  await writeSongs(nextSongs);
  response.status(201).json(song);
});

app.post("/api/audio-songs", requireAdmin, upload.single("audio"), async (request, response) => {
  const title = cleanText(request.body.title);
  if (!title || !request.file) {
    response.status(400).json({ error: "歌名和音频文件不能为空" });
    return;
  }

  const song = {
    id: `server-audio-${Date.now()}`,
    kind: "audio",
    title,
    artist: cleanText(request.body.artist, "MP3 片段"),
    fileName: request.file.originalname,
    objectUrl: `/uploads/${request.file.filename}`,
    startAt: Math.max(0, Number(request.body.startAt) || 0),
    duration: Math.min(20, Math.max(2, Number(request.body.duration) || 5)),
    category: "MP3",
    source: "后台上传",
    createdAt: new Date().toISOString(),
  };

  const songs = await readSongs();
  const nextSongs = [song, ...songs];
  await writeSongs(nextSongs);
  response.status(201).json(song);
});

app.delete("/api/songs/:id", requireAdmin, async (request, response) => {
  const songs = await readSongs();
  const nextSongs = songs.filter((song) => song.id !== request.params.id);
  await writeSongs(nextSongs);
  response.json({ ok: true });
});

app.use(express.static(distDir));

app.get(/.*/, (_request, response) => {
  response.sendFile(path.join(distDir, "index.html"));
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Five Note Guess API running at http://127.0.0.1:${port}`);
  if (!adminPassword) {
    console.warn("ADMIN_PASSWORD is required in production before admin login can work.");
    return;
  }
  console.log(`Admin login user: ${adminUser}`);
});
