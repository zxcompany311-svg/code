import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import * as Tone from "tone";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Library,
  ListMusic,
  LockKeyhole,
  LogIn,
  LogOut,
  Music2,
  Plus,
  PartyPopper,
  PlayCircle,
  RefreshCw,
  Save,
  SkipForward,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from "lucide-react";
import { gangqinpuSources, seedSongs, storageKey } from "./data";
import type { AnswerState, AudioSong, GameRound, MelodySong, Song, SongCategory } from "./types";

const degrees = ["1", "2", "3", "4", "5", "6", "7"];
const gameModes: Array<"全部" | SongCategory> = ["全部", "华语流行", "儿歌", "经典"];
const challengeStep = 5;
const defaultBeatSeconds = 0.34;
const defaultGapSeconds = 0.055;
const feedbackStorageKey = "five-note-guess-feedback";
const adminTokenStorageKey = "five-note-guess-admin-token";
const hintNoteLimits = [3, 5, Number.POSITIVE_INFINITY];
const degreeToMidi: Record<string, number> = {
  "1": 60,
  "2": 62,
  "3": 64,
  "4": 65,
  "5": 67,
  "6": 69,
  "7": 71,
};
const pianoSampleBaseUrl = "https://tonejs.github.io/audio/salamander/";
const pianoSampleUrls = {
  A0: "A0.mp3",
  C1: "C1.mp3",
  "D#1": "Ds1.mp3",
  "F#1": "Fs1.mp3",
  A1: "A1.mp3",
  C2: "C2.mp3",
  "D#2": "Ds2.mp3",
  "F#2": "Fs2.mp3",
  A2: "A2.mp3",
  C3: "C3.mp3",
  "D#3": "Ds3.mp3",
  "F#3": "Fs3.mp3",
  A3: "A3.mp3",
  C4: "C4.mp3",
  "D#4": "Ds4.mp3",
  "F#4": "Fs4.mp3",
  A4: "A4.mp3",
  C5: "C5.mp3",
  "D#5": "Ds5.mp3",
  "F#5": "Fs5.mp3",
  A5: "A5.mp3",
  C6: "C6.mp3",
  "D#6": "Ds6.mp3",
  "F#6": "Fs6.mp3",
  A6: "A6.mp3",
  C7: "C7.mp3",
  "D#7": "Ds7.mp3",
  "F#7": "Fs7.mp3",
  A7: "A7.mp3",
  C8: "C8.mp3",
};
let pianoSamplerPromise: Promise<Tone.Sampler> | null = null;

type FeedbackKind = "good" | "hard" | "off";

type FeedbackRecord = Record<FeedbackKind, number>;

type NotePulse = (degree: string, durationMs: number) => void;

type ApiStatus = "checking" | "online" | "offline";

const feedbackLabels: Record<FeedbackKind, string> = {
  good: "好猜",
  hard: "太难",
  off: "不像",
};

const emptyFeedback: FeedbackRecord = {
  good: 0,
  hard: 0,
  off: 0,
};

function readStoredSongs() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MelodySong[];
    return parsed
      .filter((song) => song.kind === "melody" && song.title && song.notes)
      .map((song) => ({ ...song, category: song.category || "家庭歌本" }));
  } catch {
    return [];
  }
}

function readStoredFeedback() {
  try {
    const raw = localStorage.getItem(feedbackStorageKey);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, FeedbackRecord>;
  } catch {
    return {};
  }
}

function readStoredAdminToken() {
  try {
    return sessionStorage.getItem(adminTokenStorageKey) || "";
  } catch {
    return "";
  }
}

async function fetchJson<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function normalizeNotes(value: string) {
  return value
    .replace(/[，,]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

function getNoteTokens(notes: string) {
  return normalizeNotes(notes).split(" ").filter(Boolean);
}

function tokenToDegree(token: string) {
  return token.split(":")[0].match(/[1-7]/)?.[0] || "";
}

function tokenToMidi(token: string) {
  const degree = tokenToDegree(token);
  if (!degree) return null;
  const high = (token.match(/'/g) || []).length;
  const low = (token.match(/,/g) || []).length;
  return degreeToMidi[degree] + high * 12 - low * 12;
}

function parseNoteToken(token: string) {
  const [notePart, durationPart] = token.split(":");
  const duration = Number(durationPart);
  return {
    note: notePart,
    durationBeats: Number.isFinite(duration) && duration > 0 ? Math.min(duration, 4) : 1,
  };
}

function displayNoteToken(token: string) {
  const parsed = parseNoteToken(token);
  return parsed.durationBeats === 1 ? parsed.note : `${parsed.note}·${parsed.durationBeats}`;
}

function midiToFrequency(midi: number) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToNoteName(midi: number) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[midi % 12]}${octave}`;
}

async function getPianoSampler() {
  if (!pianoSamplerPromise) {
    pianoSamplerPromise = new Promise((resolve, reject) => {
      const sampler = new Tone.Sampler({
        urls: pianoSampleUrls,
        release: 1.25,
        baseUrl: pianoSampleBaseUrl,
        onload: () => resolve(sampler),
        onerror: (error) => reject(error),
      }).toDestination();
    });
  }
  await Tone.start();
  return pianoSamplerPromise;
}

async function playSingleTone(token: string, seconds = 0.42, onPulse?: NotePulse) {
  const midi = tokenToMidi(token);
  if (midi === null) return;
  const degree = tokenToDegree(token);
  if (degree) onPulse?.(degree, seconds * 1000);
  try {
    const sampler = await getPianoSampler();
    sampler.triggerAttackRelease(midiToNoteName(midi), seconds, undefined, 0.8);
    return;
  } catch {
    pianoSamplerPromise = null;
  }
  const context = new AudioContext();
  await context.resume();
  const start = context.currentTime + 0.02;
  const end = start + seconds;
  const gain = context.createGain();
  const main = context.createOscillator();
  const bright = context.createOscillator();

  main.type = "triangle";
  bright.type = "sine";
  main.frequency.value = midiToFrequency(midi);
  bright.frequency.value = midiToFrequency(midi) * 2.01;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.32, start + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.08, start + seconds * 0.55);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  main.connect(gain);
  bright.connect(gain);
  gain.connect(context.destination);
  main.start(start);
  bright.start(start);
  main.stop(end + 0.02);
  bright.stop(end + 0.02);
  window.setTimeout(() => void context.close(), (seconds + 0.2) * 1000);
}

async function playMelody(notes: string, onPulse?: NotePulse) {
  const tokens = getNoteTokens(notes);
  if (!tokens.length) return;
  try {
    const sampler = await getPianoSampler();
    let cursor = 0;
    const now = Tone.now() + 0.04;

    tokens.forEach((token) => {
      const parsed = parseNoteToken(token);
      const midi = tokenToMidi(parsed.note);
      if (midi === null) return;
      const noteLength = defaultBeatSeconds * parsed.durationBeats;
      const degree = tokenToDegree(parsed.note);
      if (degree) {
        window.setTimeout(() => onPulse?.(degree, noteLength * 1000), cursor * 1000);
      }
      sampler.triggerAttackRelease(
        midiToNoteName(midi),
        Math.max(0.16, noteLength - defaultGapSeconds),
        now + cursor,
        0.86
      );
      cursor += noteLength + defaultGapSeconds;
    });
    return;
  } catch {
    pianoSamplerPromise = null;
  }
  const context = new AudioContext();
  await context.resume();
  const now = context.currentTime + 0.04;
  let cursor = 0;

  tokens.forEach((token) => {
    const parsed = parseNoteToken(token);
    const midi = tokenToMidi(parsed.note);
    if (midi === null) return;
    const noteLength = defaultBeatSeconds * parsed.durationBeats;
    const degree = tokenToDegree(parsed.note);
    if (degree) {
      window.setTimeout(() => onPulse?.(degree, noteLength * 1000), cursor * 1000);
    }
    const start = now + cursor;
    const end = start + Math.max(0.12, noteLength - defaultGapSeconds);
    const gain = context.createGain();
    const main = context.createOscillator();
    const bright = context.createOscillator();
    const soft = context.createOscillator();

    main.type = "triangle";
    bright.type = "sine";
    soft.type = "sine";
    main.frequency.value = midiToFrequency(midi);
    bright.frequency.value = midiToFrequency(midi) * 2;
    soft.frequency.value = midiToFrequency(midi) * 0.5;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.07, start + noteLength * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    main.connect(gain);
    bright.connect(gain);
    soft.connect(gain);
    gain.connect(context.destination);
    main.start(start);
    bright.start(start);
    soft.start(start);
    main.stop(end + 0.04);
    bright.stop(end + 0.04);
    soft.stop(end + 0.04);
    cursor += noteLength + defaultGapSeconds;
  });

  window.setTimeout(() => void context.close(), (cursor + 0.5) * 1000);
}

function getMelodyHint(notes: string, hintLevel: number) {
  const tokens = getNoteTokens(notes);
  const limit = hintNoteLimits[Math.min(hintLevel, hintNoteLimits.length - 1)];
  return tokens.slice(0, Math.min(tokens.length, limit)).join(" ");
}

function getVisibleHintCount(song: Song, hintLevel: number) {
  if (song.kind === "audio") {
    return Math.min(song.duration, hintLevel === 0 ? 3 : hintLevel === 1 ? 5 : song.duration);
  }
  return getNoteTokens(getMelodyHint(song.notes, hintLevel)).length;
}

function hasMoreHint(song: Song, hintLevel: number) {
  if (song.kind === "audio") return getVisibleHintCount(song, hintLevel) < song.duration;
  return getVisibleHintCount(song, hintLevel) < getNoteTokens(song.notes).length;
}

function roundScoreForHint(hintLevel: number) {
  return Math.max(4, 10 - hintLevel * 3);
}

async function playRewardSound(level: number) {
  const baseNotes = level % 2 === 0 ? "1 3 5 1'" : "5 6 1' 3'";
  await playMelody(baseNotes);
}

function makeRound(songs: Song[], previousId?: string): GameRound {
  const pool = songs.length > 1 ? songs.filter((song) => song.id !== previousId) : songs;
  const song = pool[Math.floor(Math.random() * pool.length)];
  const titles = new Set([song.title]);

  while (titles.size < Math.min(4, songs.length)) {
    titles.add(songs[Math.floor(Math.random() * songs.length)].title);
  }

  return {
    song,
    options: Array.from(titles).sort(() => Math.random() - 0.5),
  };
}

function App() {
  const [customSongs, setCustomSongs] = useState<MelodySong[]>(readStoredSongs);
  const [audioSongs, setAudioSongs] = useState<AudioSong[]>([]);
  const [serverSongs, setServerSongs] = useState<Song[]>([]);
  const [round, setRound] = useState<GameRound>(() => makeRound(seedSongs));
  const [answerState, setAnswerState] = useState<AnswerState>("idle");
  const [selectedAnswer, setSelectedAnswer] = useState("");
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [challengeSuccess, setChallengeSuccess] = useState(0);
  const [rewardLevel, setRewardLevel] = useState(0);
  const [showReward, setShowReward] = useState(false);
  const [hintLevel, setHintLevel] = useState(0);
  const [feedbackBySong, setFeedbackBySong] = useState<Record<string, FeedbackRecord>>(readStoredFeedback);
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [gameMode, setGameMode] = useState<"全部" | SongCategory>("华语流行");
  const [tapNotes, setTapNotes] = useState("1 2 3 5 5");
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [songNotes, setSongNotes] = useState("1 2 3 5 5");
  const [songSourceUrl, setSongSourceUrl] = useState("");
  const [audioTitle, setAudioTitle] = useState("");
  const [audioArtist, setAudioArtist] = useState("");
  const [audioStart, setAudioStart] = useState(0);
  const [audioDuration, setAudioDuration] = useState(5);
  const [isPhoneMode, setIsPhoneMode] = useState(false);
  const [soundStatus, setSoundStatus] = useState("真实钢琴音色");
  const [activePianoKeys, setActivePianoKeys] = useState<string[]>([]);
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [adminMessage, setAdminMessage] = useState("正在连接后台...");
  const [adminToken, setAdminToken] = useState(readStoredAdminToken);
  const [adminUsername, setAdminUsername] = useState("admin");
  const [adminPassword, setAdminPassword] = useState("");
  const [loginMessage, setLoginMessage] = useState("后台入口需要账号密码。");
  const [isAdminRoute, setIsAdminRoute] = useState(() => window.location.hash === "#admin");
  const audioFileRef = useRef<File | null>(null);
  const playerRef = useRef<HTMLAudioElement>(null);
  const keyTimersRef = useRef<number[]>([]);
  const audioHintTimerRef = useRef<number | null>(null);

  const songs = useMemo<Song[]>(
    () => [...seedSongs, ...serverSongs, ...customSongs, ...audioSongs],
    [serverSongs, customSongs, audioSongs]
  );
  const playableSongs = useMemo(
    () => (gameMode === "全部" ? songs : songs.filter((song) => song.category === gameMode)),
    [gameMode, songs]
  );
  const melodySongs = songs.filter((song): song is MelodySong => song.kind === "melody");
  const nextRewardTarget = (rewardLevel + 1) * challengeStep;
  const challengeProgress = Math.min(100, (challengeSuccess / nextRewardTarget) * 100);
  const hintedNoteCount = getVisibleHintCount(round.song, hintLevel);
  const availableScore = roundScoreForHint(hintLevel);
  const songFeedback = feedbackBySong[round.song.id] || emptyFeedback;
  const isAdmin = Boolean(adminToken);
  const showAdminPanel = isAdminRoute && isAdmin;

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(customSongs));
  }, [customSongs]);

  useEffect(() => {
    localStorage.setItem(feedbackStorageKey, JSON.stringify(feedbackBySong));
  }, [feedbackBySong]);

  useEffect(() => {
    const updateRoute = () => setIsAdminRoute(window.location.hash === "#admin");
    window.addEventListener("hashchange", updateRoute);
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    let ignore = false;

    async function loadServerSongs() {
      try {
        await fetchJson<{ ok: boolean }>("/api/health");
        const loadedSongs = await fetchJson<Song[]>("/api/songs");
        if (ignore) return;
        setServerSongs(loadedSongs);
        setApiStatus("online");
        setAdminMessage(`后台已连接，已加载 ${loadedSongs.length} 首维护题。`);
      } catch {
        if (ignore) return;
        setApiStatus("offline");
        setAdminMessage("后台未启动，当前会先保存到本机浏览器。");
      }
    }

    void loadServerSongs();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      keyTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      if (audioHintTimerRef.current) window.clearTimeout(audioHintTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const detectPhoneMode = () => {
      const userAgentPhone = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent);
      const narrowScreen = window.matchMedia("(max-width: 760px)").matches;
      const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
      const hasTouch = navigator.maxTouchPoints > 0;
      setIsPhoneMode(userAgentPhone || (narrowScreen && (coarsePointer || hasTouch)));
    };

    detectPhoneMode();
    window.addEventListener("resize", detectPhoneMode);
    window.addEventListener("orientationchange", detectPhoneMode);
    return () => {
      window.removeEventListener("resize", detectPhoneMode);
      window.removeEventListener("orientationchange", detectPhoneMode);
    };
  }, []);

  useEffect(() => {
    if (!playableSongs.some((song) => song.id === round.song.id)) {
      setRound(makeRound(playableSongs.length ? playableSongs : songs));
    }
  }, [playableSongs, round.song.id, songs]);

  function nextRound() {
    const pool = playableSongs.length ? playableSongs : songs;
    setRound(makeRound(pool, round.song.id));
    setAnswerState("idle");
    setSelectedAnswer("");
    setHintLevel(0);
    setFeedbackMessage("");
    setActivePianoKeys([]);
    if (audioHintTimerRef.current) window.clearTimeout(audioHintTimerRef.current);
  }

  function changeGameMode(mode: "全部" | SongCategory) {
    const pool = mode === "全部" ? songs : songs.filter((song) => song.category === mode);
    setGameMode(mode);
    setRound(makeRound(pool.length ? pool : songs, round.song.id));
    setAnswerState("idle");
    setSelectedAnswer("");
    setChallengeSuccess(0);
    setHintLevel(0);
    setFeedbackMessage("");
    setActivePianoKeys([]);
    if (audioHintTimerRef.current) window.clearTimeout(audioHintTimerRef.current);
  }

  function pulsePianoKey(degree: string, durationMs: number) {
    keyTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    keyTimersRef.current = [];
    setActivePianoKeys([degree]);
    const timer = window.setTimeout(() => {
      setActivePianoKeys((current) => current.filter((item) => item !== degree));
    }, Math.max(120, durationMs));
    keyTimersRef.current.push(timer);
  }

  async function playCurrent() {
    setSoundStatus("钢琴音色加载中...");
    if (round.song.kind === "melody") {
      await playMelody(getMelodyHint(round.song.notes, hintLevel), pulsePianoKey);
      setSoundStatus("真实钢琴音色");
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (audioHintTimerRef.current) window.clearTimeout(audioHintTimerRef.current);
    player.pause();
    player.currentTime = round.song.startAt;
    await player.play();
    audioHintTimerRef.current = window.setTimeout(() => player.pause(), getVisibleHintCount(round.song, hintLevel) * 1000);
    setSoundStatus("MP3 片段播放");
  }

  async function playFullCurrent() {
    setSoundStatus(round.song.kind === "melody" ? "完整钢琴示范" : "整首音频播放");
    if (round.song.kind === "melody") {
      await playMelody(round.song.fullNotes || round.song.notes, pulsePianoKey);
      setSoundStatus("真实钢琴音色");
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (audioHintTimerRef.current) window.clearTimeout(audioHintTimerRef.current);
    player.pause();
    player.currentTime = 0;
    await player.play();
    setSoundStatus("整首音频播放");
  }

  function revealMoreHint() {
    if (!hasMoreHint(round.song, hintLevel)) return;
    setHintLevel((current) => Math.min(current + 1, hintNoteLimits.length - 1));
  }

  function chooseAnswer(answer: string) {
    if (answerState !== "idle") return;
    setSelectedAnswer(answer);
    if (answer === round.song.title) {
      const nextChallengeSuccess = challengeSuccess + 1;
      setAnswerState("correct");
      setScore((current) => current + availableScore);
      setStreak((current) => current + 1);
      setChallengeSuccess(nextChallengeSuccess);
      if (nextChallengeSuccess >= nextRewardTarget) {
        const nextRewardLevel = rewardLevel + 1;
        setRewardLevel(nextRewardLevel);
        setShowReward(true);
        void playRewardSound(nextRewardLevel);
      }
      return;
    }
    setAnswerState("wrong");
    setStreak(0);
    setChallengeSuccess(0);
  }

  function markFeedback(kind: FeedbackKind) {
    setFeedbackBySong((current) => {
      const currentSongFeedback = current[round.song.id] || emptyFeedback;
      return {
        ...current,
        [round.song.id]: {
          ...currentSongFeedback,
          [kind]: currentSongFeedback[kind] + 1,
        },
      };
    });
    setFeedbackMessage(`已记录：${feedbackLabels[kind]}`);
  }

  function adminHeaders(extra?: HeadersInit) {
    return {
      ...extra,
      Authorization: `Bearer ${adminToken}`,
    };
  }

  async function loginAdmin() {
    try {
      const result = await fetchJson<{ token: string; username: string }>("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUsername, password: adminPassword }),
      });
      sessionStorage.setItem(adminTokenStorageKey, result.token);
      setAdminToken(result.token);
      setAdminPassword("");
      setLoginMessage(`已登录：${result.username}`);
      setAdminMessage("后台已登录，可以维护题库。");
    } catch {
      setLoginMessage("账号或密码不正确，或者后台服务未启动。");
    }
  }

  async function logoutAdmin() {
    if (adminToken) {
      try {
        await fetchJson<{ ok: boolean }>("/api/admin/logout", {
          method: "POST",
          headers: adminHeaders(),
        });
      } catch {
        // The browser session should still be cleared even if the server already forgot the token.
      }
    }
    sessionStorage.removeItem(adminTokenStorageKey);
    setAdminToken("");
    setLoginMessage("已退出后台。");
    setAdminMessage("后台未登录。");
  }

  async function addMelodySong() {
    const title = songTitle.trim();
    const notes = normalizeNotes(songNotes);
    if (!title || !notes) return;
    const draftSong = {
      title,
      artist: songArtist.trim() || "家庭歌本",
      notes,
      sourceUrl: songSourceUrl.trim() || undefined,
      category: "家庭歌本",
      sourceStatus: "待校准",
    };

    if (apiStatus === "online") {
      try {
        const savedSong = await fetchJson<MelodySong>("/api/melody-songs", {
          method: "POST",
          headers: adminHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(draftSong),
        });
        setServerSongs((current) => [savedSong, ...current]);
        setAdminMessage(`已保存到后台：《${savedSong.title}》。`);
      } catch {
        setAdminMessage("后台保存失败，已临时保存到本机浏览器。");
        setCustomSongs((current) => [
          {
            id: `custom-${Date.now()}`,
            kind: "melody",
            ...draftSong,
            difficulty: notes.split(" ").length <= 5 ? "hard" : "normal",
            source: songSourceUrl.trim() ? "手动录入，有来源链接" : "手动录入",
          } as MelodySong,
          ...current,
        ]);
      }
    } else {
      setCustomSongs((current) => [
        {
          id: `custom-${Date.now()}`,
          kind: "melody",
          ...draftSong,
          difficulty: notes.split(" ").length <= 5 ? "hard" : "normal",
          source: songSourceUrl.trim() ? "手动录入，有来源链接" : "手动录入",
        } as MelodySong,
        ...current,
      ]);
      setAdminMessage("后台未连接，已临时保存到本机浏览器。");
    }

    setSongTitle("");
    setSongArtist("");
    setSongNotes("");
    setSongSourceUrl("");
  }

  async function addAudioSong() {
    const file = audioFileRef.current;
    const title = audioTitle.trim();
    if (!file || !title) return;
    if (apiStatus === "online") {
      try {
        const body = new FormData();
        body.append("title", title);
        body.append("artist", audioArtist.trim() || "MP3 片段");
        body.append("startAt", String(Math.max(0, Number(audioStart) || 0)));
        body.append("duration", String(Math.min(20, Math.max(2, Number(audioDuration) || 5))));
        body.append("audio", file);
        const savedSong = await fetchJson<AudioSong>("/api/audio-songs", {
          method: "POST",
          headers: adminHeaders(),
          body,
        });
        setServerSongs((current) => [savedSong, ...current]);
        setAdminMessage(`MP3 已上传到后台：《${savedSong.title}》。`);
        audioFileRef.current = null;
        setAudioTitle("");
        setAudioArtist("");
        setAudioStart(0);
        setAudioDuration(5);
        return;
      } catch {
        setAdminMessage("后台上传失败，已临时保存到当前会话。");
      }
    }

    setAudioSongs((current) => [
      {
        id: `audio-${Date.now()}`,
        kind: "audio",
        title,
        artist: audioArtist.trim() || "MP3 片段",
        fileName: file.name,
        objectUrl: URL.createObjectURL(file),
        startAt: Math.max(0, Number(audioStart) || 0),
        duration: Math.min(20, Math.max(2, Number(audioDuration) || 5)),
        category: "MP3",
        source: "本次上传",
      },
      ...current,
    ]);
    audioFileRef.current = null;
    setAudioTitle("");
    setAudioArtist("");
    setAudioStart(0);
    setAudioDuration(5);
  }

  async function removeSong(id: string) {
    if (id.startsWith("server-")) {
      try {
        await fetchJson<{ ok: boolean }>(`/api/songs/${id}`, {
          method: "DELETE",
          headers: adminHeaders(),
        });
        setServerSongs((current) => current.filter((song) => song.id !== id));
        setAdminMessage("已从后台删除。");
        return;
      } catch {
        setAdminMessage("后台删除失败，请确认服务是否启动。");
      }
    }
    setCustomSongs((current) => current.filter((song) => song.id !== id));
  }

  function appendTapNote(note: string) {
    const next = normalizeNotes(`${tapNotes} ${note}`);
    setTapNotes(next);
    setSoundStatus("真实钢琴音色");
    void playSingleTone(note, 0.42, pulsePianoKey);
  }

  function useScoreSource(source: (typeof gangqinpuSources)[number]) {
    setSongTitle(source.title);
    setSongArtist(source.artist);
    setSongSourceUrl(source.sourceUrl);
    setSongNotes("");
    document.getElementById("recorder")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <main className={`app-shell ${isPhoneMode ? "phone-mode" : "desktop-mode"} ${isAdminRoute ? "admin-route" : "player-route"}`}>
      <section className="game-stage" id="game">
        {showReward && (
          <div className="reward-overlay" role="dialog" aria-modal="true" aria-label="挑战奖励">
            <div className="confetti-field" aria-hidden="true">
              {Array.from({ length: 24 }).map((_, index) => (
                <i key={index} style={{ "--i": index } as CSSProperties} />
              ))}
            </div>
            <section className="reward-card">
              <div className="reward-icon">
                <PartyPopper size={34} />
              </div>
              <span>第 {rewardLevel} 次挑战成功</span>
              <h2>连续猜对 {rewardLevel * challengeStep} 首</h2>
              <p>奖励已解锁，下一关挑战 {nextRewardTarget} 首。</p>
              <button onClick={() => setShowReward(false)}>
                <CheckCircle2 size={18} />
                <span>继续挑战</span>
              </button>
            </section>
          </div>
        )}

        <div className="brand-row">
          <div className="brand-mark">
            <Music2 size={26} />
          </div>
          <div>
            <span>家庭音乐小游戏</span>
            <h1>五音猜歌</h1>
          </div>
          {isPhoneMode && (
            <span className="device-badge">
              <Smartphone size={15} />
              手机模式
            </span>
          )}
        </div>

        {isPhoneMode && showAdminPanel && (
          <nav className="mobile-quick-nav" aria-label="手机快捷入口">
            <a href="#game">猜歌</a>
            <a href="#admin">后台</a>
            <a href="#recorder">录音符</a>
            <a href="#songbook">歌本</a>
          </nav>
        )}

        <div className="score-strip">
          <div>
            <span>得分</span>
            <strong>{score}</strong>
          </div>
          <div>
            <span>连续答对</span>
            <strong>{streak}</strong>
          </div>
          <div>
            <span>{gameMode}</span>
            <strong>{playableSongs.length || songs.length}</strong>
          </div>
        </div>

        <section className="challenge-card" aria-label="挑战进度">
          <div>
            <span>当前挑战</span>
            <strong>{challengeSuccess} / {nextRewardTarget} 首</strong>
          </div>
          <div className="challenge-track">
            <i style={{ width: `${challengeProgress}%` }} />
          </div>
          <p>{challengeSuccess >= nextRewardTarget ? "奖励已达成" : `还差 ${nextRewardTarget - challengeSuccess} 首触发奖励特效`}</p>
        </section>

        <div className="mode-tabs" aria-label="题库模式">
          {gameModes.map((mode) => (
            <button key={mode} className={gameMode === mode ? "active" : ""} onClick={() => changeGameMode(mode)}>
              {mode}
            </button>
          ))}
        </div>

        <section className={`question-panel ${answerState}`}>
          <div className="question-meta">
            <span>{round.song.kind === "melody" ? "简谱旋律" : "MP3 片段"}</span>
            <span>{round.song.artist}</span>
            <span>本题 {availableScore} 分</span>
            <span>{round.song.kind === "melody" ? soundStatus : "音频片段"}</span>
          </div>

          <div className="play-cluster">
            <button className="play-button" onClick={playCurrent} title="播放题目">
              <Volume2 size={34} />
            </button>
            <div className="stage-piano" aria-label="播放中的模拟钢琴">
              {degrees.map((degree) => (
                <span key={degree} className={activePianoKeys.includes(degree) ? "active" : ""}>
                  {degree}
                </span>
              ))}
            </div>
            <button className="hint-button" onClick={revealMoreHint} disabled={answerState !== "idle" || !hasMoreHint(round.song, hintLevel)}>
              <Plus size={17} />
              <span>{round.song.kind === "audio" ? "多听几秒" : "再给几个音"}</span>
            </button>
          </div>

          {round.song.kind === "melody" ? (
            answerState === "idle" ? (
              <div className="hidden-note-block">
                <div className="hidden-note-preview" aria-label="当前提示节奏">
                  {getNoteTokens(getMelodyHint(round.song.notes, hintLevel)).map((note, index) => (
                    <i key={`${note}-${index}`} style={{ "--beats": parseNoteToken(note).durationBeats } as CSSProperties} />
                  ))}
                </div>
                <p>已给出前 {hintedNoteCount} 个音的节奏，答完后显示完整简谱。</p>
              </div>
            ) : (
              <div className="note-preview rhythm-preview" aria-label="当前旋律">
                {round.song.notes.split(" ").map((note, index) => (
                  <i key={`${note}-${index}`} style={{ "--beats": parseNoteToken(note).durationBeats } as CSSProperties}>
                    {displayNoteToken(note)}
                  </i>
                ))}
              </div>
            )
          ) : (
            <>
              <div className="hidden-note-block">
                <div className="audio-hint-meter">
                  <i style={{ width: `${Math.min(100, (hintedNoteCount / round.song.duration) * 100)}%` }} />
                </div>
                <p>当前只播放前 {hintedNoteCount} 秒，答完后可继续下一题。</p>
              </div>
              <audio ref={playerRef} src={round.song.objectUrl} preload="metadata" />
            </>
          )}

          <div className="answer-grid">
            {round.options.map((option) => {
              const isCorrect = answerState !== "idle" && option === round.song.title;
              const isWrong = answerState === "wrong" && option === selectedAnswer;
              return (
                <button
                  key={option}
                  className={`${isCorrect ? "correct" : ""} ${isWrong ? "wrong" : ""}`}
                  onClick={() => chooseAnswer(option)}
                >
                  <span>{option}</span>
                  {isCorrect && <CheckCircle2 size={20} />}
                  {isWrong && <XCircle size={20} />}
                </button>
              );
            })}
          </div>

          {answerState !== "idle" && (
            <section className="feedback-panel" aria-label="题目反馈">
              <div>
                <strong>这题感觉怎么样？</strong>
                <span>
                  好猜 {songFeedback.good} · 太难 {songFeedback.hard} · 不像 {songFeedback.off}
                </span>
              </div>
              <button className="full-song-button" onClick={playFullCurrent}>
                <PlayCircle size={18} />
                <span>{round.song.kind === "audio" ? "听整首 MP3" : "听完整示范"}</span>
              </button>
              <div className="source-row">
                <span>来源：{round.song.source}</span>
                {"sourceUrl" in round.song && round.song.sourceUrl && (
                  <a href={round.song.sourceUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} />
                    <span>查看谱源</span>
                  </a>
                )}
              </div>
              <div className="feedback-actions">
                {(Object.keys(feedbackLabels) as FeedbackKind[]).map((kind) => (
                  <button key={kind} onClick={() => markFeedback(kind)}>
                    {feedbackLabels[kind]}
                  </button>
                ))}
              </div>
              {feedbackMessage && <p>{feedbackMessage}</p>}
            </section>
          )}

          <div className="round-footer">
            <p>
              {answerState === "idle" && "先听短提示；猜不出再加提示，但本题分数会降低。"}
              {answerState === "correct" && `答对了，就是《${round.song.title}》，本题 +${availableScore} 分。`}
              {answerState === "wrong" && `差一点，答案是《${round.song.title}》。`}
            </p>
            <button onClick={nextRound}>
              <SkipForward size={18} />
              <span>下一题</span>
            </button>
          </div>
        </section>
      </section>

      {isAdminRoute && !isAdmin && (
        <aside className="studio admin-login-panel" id="admin">
          <section className="tool-section login-card">
            <div className="login-mark">
              <LockKeyhole size={28} />
            </div>
            <div className="section-title">
              <LogIn size={20} />
              <h2>后台登录</h2>
            </div>
            <div className="form-grid">
              <input value={adminUsername} onChange={(event) => setAdminUsername(event.target.value)} placeholder="账号" />
              <input
                type="password"
                value={adminPassword}
                onChange={(event) => setAdminPassword(event.target.value)}
                placeholder="密码"
                onKeyDown={(event) => {
                  if (event.key === "Enter") void loginAdmin();
                }}
              />
              <button className="primary-action" onClick={() => void loginAdmin()}>
                <LogIn size={18} />
                <span>登录后台</span>
              </button>
            </div>
            <p>{loginMessage}</p>
          </section>
        </aside>
      )}

      {showAdminPanel && (
      <aside className="studio">
        <section className={`tool-section admin-status ${apiStatus}`} id="admin">
          <div className="section-title">
            <Save size={20} />
            <h2>后台维护</h2>
          </div>
          <div className="admin-grid">
            <div>
              <span>连接状态</span>
              <strong>{apiStatus === "online" ? "已连接" : apiStatus === "checking" ? "连接中" : "未启动"}</strong>
            </div>
            <div>
              <span>后台题库</span>
              <strong>{serverSongs.length}</strong>
            </div>
          </div>
          <p>{adminMessage}</p>
          <button className="logout-button" onClick={() => void logoutAdmin()}>
            <LogOut size={16} />
            <span>退出后台</span>
          </button>
        </section>

        <section className="tool-section" id="recorder">
          <div className="section-title">
            <ListMusic size={20} />
            <h2>用 1-7 录旋律</h2>
          </div>
          <div className="piano-pad">
            {degrees.map((degree) => (
              <button key={degree} onClick={() => appendTapNote(degree)}>
                {degree}
              </button>
            ))}
          </div>
          <div className="tap-row">
            <button onClick={() => setTapNotes(tapNotes.split(" ").slice(0, -1).join(" "))}>
              <ArrowLeft size={16} />
            </button>
            <button onClick={() => void playMelody(tapNotes, pulsePianoKey)}>
              <Volume2 size={16} />
            </button>
            <button onClick={() => setSongNotes(tapNotes)}>
              <Plus size={16} />
            </button>
          </div>
          <output className="note-line">{tapNotes || "点击上面的 1-7"}</output>
          <p className="rhythm-hint">节奏写法：普通音 1，半拍 1:0.5，长音 5:1.5。</p>
        </section>

        <section className="tool-section">
          <div className="section-title">
            <Save size={20} />
            <h2>添加简谱题</h2>
          </div>
          <div className="form-grid">
            <input value={songTitle} onChange={(event) => setSongTitle(event.target.value)} placeholder="歌名，比如 花海" />
            <input value={songArtist} onChange={(event) => setSongArtist(event.target.value)} placeholder="歌手，可不填" />
            <input value={songNotes} onChange={(event) => setSongNotes(event.target.value)} placeholder="简谱，比如 1 2 3 5 5" />
            <input value={songSourceUrl} onChange={(event) => setSongSourceUrl(event.target.value)} placeholder="来源链接，可选" />
            <button className="primary-action" onClick={() => void addMelodySong()}>
              <Plus size={18} />
              <span>{apiStatus === "online" ? "保存到后台" : "加入歌本"}</span>
            </button>
          </div>
        </section>

        <section className="tool-section">
          <div className="section-title">
            <Upload size={20} />
            <h2>添加 MP3 题</h2>
          </div>
          <div className="form-grid">
            <input value={audioTitle} onChange={(event) => setAudioTitle(event.target.value)} placeholder="歌名" />
            <input value={audioArtist} onChange={(event) => setAudioArtist(event.target.value)} placeholder="歌手，可不填" />
            <input type="file" accept="audio/*" onChange={(event) => (audioFileRef.current = event.target.files?.[0] || null)} />
            <div className="number-row">
              <label>
                从第几秒
                <input type="number" min="0" value={audioStart} onChange={(event) => setAudioStart(Number(event.target.value))} />
              </label>
              <label>
                播几秒
                <input type="number" min="2" max="20" value={audioDuration} onChange={(event) => setAudioDuration(Number(event.target.value))} />
              </label>
            </div>
            <button className="primary-action" onClick={() => void addAudioSong()}>
              <Plus size={18} />
              <span>{apiStatus === "online" ? "上传到后台" : "加入歌本"}</span>
            </button>
          </div>
        </section>

        <section className="tool-section library-section" id="songbook">
          <div className="section-title">
            <Library size={20} />
            <h2>家庭歌本</h2>
          </div>
          <div className="library-list">
            {melodySongs.slice(0, 10).map((song) => (
              <article key={song.id}>
                <div>
                  <strong>{song.title}</strong>
                  <span>{song.sourceStatus ? `${song.sourceStatus} · ` : ""}{song.notes}</span>
                </div>
                {song.id.startsWith("custom-") || song.id.startsWith("server-") ? (
                  <button onClick={() => void removeSong(song.id)} title="删除">
                    <Trash2 size={16} />
                  </button>
                ) : (
                  <RefreshCw size={16} />
                )}
              </article>
            ))}
            {audioSongs.map((song) => (
              <article key={song.id}>
                <div>
                  <strong>{song.title}</strong>
                  <span>{song.fileName}</span>
                </div>
                <Upload size={16} />
              </article>
            ))}
            {serverSongs.filter((song): song is AudioSong => song.kind === "audio").map((song) => (
              <article key={song.id}>
                <div>
                  <strong>{song.title}</strong>
                  <span>{song.fileName}</span>
                </div>
                <button onClick={() => void removeSong(song.id)} title="删除">
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="tool-section source-section">
          <div className="section-title">
            <ExternalLink size={20} />
            <h2>虫虫谱源 20 首</h2>
          </div>
          <p className="source-note">只收录曲目和来源入口，简谱需要人工听辨/校准后再入题库。</p>
          <div className="source-list">
            {gangqinpuSources.map((source) => (
              <article key={source.id}>
                <div>
                  <strong>{source.title}</strong>
                  <span>{source.artist} · {source.status}</span>
                </div>
                <div className="source-actions">
                  <a href={source.sourceUrl} target="_blank" rel="noreferrer" title="打开谱源">
                    <ExternalLink size={15} />
                  </a>
                  <button onClick={() => useScoreSource(source)} title="填入添加简谱题">
                    <Plus size={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </aside>
      )}
    </main>
  );
}

export default App;
