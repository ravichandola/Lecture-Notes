import type {CaptionRow, ChapterTiming} from './timeline.ts';
import type {Language} from './languages.ts';
import type {CardSchedule} from './review-schedule.ts';

export interface Lecture {
  id: string;
  title: string;
  duration?: number;
  watchedThrough?: number;
}

export interface Chapter extends ChapterTiming {
  title: string;
}

export interface Term {
  term: string;
  meaning: string;
}

export interface DiagramStep {
  label: string;
  detail: string;
  evidence: CaptionRow;
}

export interface NoteTopic {
  heading: string;
  explanation: string;
  caption: CaptionRow;
  points: {text: string; evidence: CaptionRow}[];
  terms?: Term[];
  takeaway?: string;
  code?: {label: string; snippet: string};
  example?: string;
  diagram?: {kind: 'flow' | 'comparison'; steps: DiagramStep[]};
}

export interface Screenshot {
  start: number;
  image: string;
  explanation?: string;
}

export interface UserNote {
  id: string;
  text: string;
  afterTopic?: number;
  createdAt?: number;
}

export interface NoteEdits {
  userLines?: UserNote[];
  ratings?: Record<string, {rating: 'good' | 'bad'; reason?: string}>;
  locked?: boolean;
}

export interface NoteSection {
  id: number;
  start: number;
  end: number;
  limit?: number;
  chapter?: Chapter;
  language?: Language;
  rows: CaptionRow[];
  frames: Screenshot[];
  topics?: NoteTopic[];
  state?: 'ready' | 'pending' | 'waiting' | 'captions' | 'skipped';
  edits?: NoteEdits;
  current?: boolean;
  regenerating?: boolean;
  regenError?: string;
  canUndo?: boolean;
  signature?: string;
}

export interface PrintDocument {
  lecture: Lecture;
  entries: NoteSection[];
  filename?: string;
}

export interface InterviewQuestion {
  question: string;
  answer: string;
  start: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  start: number;
}

export interface QuizResult {
  questions: QuizQuestion[];
  answers?: (number | null | undefined)[];
  graded?: boolean;
  sectionCount?: number;
}

export interface WeakTopic {
  key: string;
  topic: string;
  chapter: string;
  start: number;
  quizMisses: number;
  reviewMisses: number;
  lastMissedAt: number;
  resolved: boolean;
}

export interface Revision {
  cards: Record<string, CardSchedule>;
  weakTopics: Record<string, WeakTopic>;
}

export interface NoteReference {
  sectionId: number;
  heading: string;
  start: number;
}

export interface AnswerSegment {
  text: string;
  cues: CaptionRow[];
  noteRef?: NoteReference;
}

export interface AskTurn {
  question: string;
  found: boolean;
  segments?: AnswerSegment[];
  id?: string;
  createdAt?: number;
}
