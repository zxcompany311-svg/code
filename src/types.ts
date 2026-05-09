export type QuestionKind = "melody" | "audio";

export type Difficulty = "easy" | "normal" | "hard";

export type SongCategory = "华语流行" | "儿歌" | "经典" | "家庭歌本" | "MP3";

export type MelodySong = {
  id: string;
  kind: "melody";
  title: string;
  artist: string;
  notes: string;
  fullNotes?: string;
  category: SongCategory;
  difficulty: Difficulty;
  source: string;
  sourceUrl?: string;
  sourceStatus?: "家庭记忆" | "待校准" | "已校准";
};

export type AudioSong = {
  id: string;
  kind: "audio";
  title: string;
  artist: string;
  fileName: string;
  objectUrl: string;
  startAt: number;
  duration: number;
  category: SongCategory;
  source: string;
  sourceUrl?: string;
};

export type Song = MelodySong | AudioSong;

export type ScoreSource = {
  id: string;
  title: string;
  artist: string;
  sourceUrl: string;
  site: string;
  status: "待人工校准";
};

export type AnswerState = "idle" | "correct" | "wrong";

export type GameRound = {
  song: Song;
  options: string[];
};
