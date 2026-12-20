/**
 * Quản lý Undo/Redo Stack (`Ctrl+Z` / `Ctrl+Y`) và Scene Bookmarks (`localStorage`) cho Celestia Lab v5.0.
 * Cho phép thử nghiệm không sợ mất trạng thái (Supernova, Đốt động cơ Hohmann, Chỉnh khối lượng)
 * và so sánh A/B tức thì giữa các cấu hình vật lý (Newton vs GR 1PN vs 2.5PN GW).
 */

import type { BodySeed, SimulationConfig, Vec3 } from '../physics/nbody';
import {
  parseLabSnapshot,
  serializeLabSnapshot,
  type LabVisualSettings
} from './labSnapshot';

export interface LabStateMemento {
  actionLabel: string;
  label: string;
  presetId: string | null;
  timeScale: number;
  reverseTime: boolean;
  config: SimulationConfig;
  visuals?: LabVisualSettings;
  camera?: { position: Vec3; target: Vec3 };
  selectedBodyId: string | null;
  seeds: BodySeed[];
  savedAt: number;
}

export interface SceneBookmarkEntry {
  id: string;
  name: string;
  bodyCount: number;
  savedAt: string;
  snapshotJson: string;
}

const MAX_UNDO_STACK = 25;
const MAX_BOOKMARKS = 12;
const BOOKMARKS_STORAGE_KEY = 'celestia_lab_bookmarks_v5';

function cloneSeeds(seeds: BodySeed[]): BodySeed[] {
  return seeds.map((s) => ({
    ...s,
    position: { ...s.position },
    velocity: { ...s.velocity }
  }));
}

function cloneMemento(m: LabStateMemento): LabStateMemento {
  return {
    ...m,
    config: { ...m.config },
    visuals: m.visuals ? { ...m.visuals } : undefined,
    camera: m.camera
      ? { position: { ...m.camera.position }, target: { ...m.camera.target } }
      : undefined,
    seeds: cloneSeeds(m.seeds)
  };
}

export class LabHistoryStack {
  private undoStack: LabStateMemento[] = [];
  private redoStack: LabStateMemento[] = [];

  public push(memento: LabStateMemento): void {
    // Bỏ qua hệ cực lớn > 600 vật nếu chỉ để tiết kiệm RAM, nhưng vẫn giữ tối đa 6 trạng thái cho thiên hà
    const limit = memento.seeds.length > 600 ? 6 : MAX_UNDO_STACK;
    this.undoStack.push(cloneMemento(memento));
    while (this.undoStack.length > limit) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(currentState: LabStateMemento): LabStateMemento | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(cloneMemento(currentState));
    if (this.redoStack.length > MAX_UNDO_STACK) {
      this.redoStack.shift();
    }
    return cloneMemento(prev);
  }

  public redo(currentState: LabStateMemento): LabStateMemento | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(cloneMemento(currentState));
    if (this.undoStack.length > MAX_UNDO_STACK) {
      this.undoStack.shift();
    }
    return cloneMemento(next);
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  public getCounts(): { undo: number; redo: number } {
    return { undo: this.undoStack.length, redo: this.redoStack.length };
  }
}

export class SceneBookmarkStore {
  private readonly storageKey: string;

  constructor(storageKey = BOOKMARKS_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  public list(): SceneBookmarkEntry[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item): item is SceneBookmarkEntry =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            typeof item.snapshotJson === 'string'
        )
        .slice(0, MAX_BOOKMARKS);
    } catch {
      return [];
    }
  }

  public save(input: {
    name: string;
    timeScale: number;
    reverseTime?: boolean;
    config: SimulationConfig;
    visuals?: LabVisualSettings;
    camera?: { position: Vec3; target: Vec3 };
    bodies: BodySeed[];
  }): SceneBookmarkEntry | null {
    // Giới hạn dung lượng bookmark cho localStorage (~5MB): bỏ qua hệ > 400 vật để không vượt quota
    if (input.bodies.length === 0 || input.bodies.length > 400) return null;
    const cleanName =
      input.name
        .replace(/[\u0000-\u001f\u007f<>`"'\\]/g, '')
        .trim()
        .slice(0, 42) || 'Bookmark';
    const snapshotJson = serializeLabSnapshot({
      label: cleanName,
      timeScale: input.timeScale,
      reverseTime: input.reverseTime,
      config: input.config,
      visuals: input.visuals,
      camera: input.camera,
      bodies: input.bodies
    });

    const entry: SceneBookmarkEntry = {
      id: `bm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      bodyCount: input.bodies.length,
      savedAt: new Date().toISOString(),
      snapshotJson
    };

    const existing = this.list();
    const next = [entry, ...existing].slice(0, MAX_BOOKMARKS);
    if (!this.persist(next)) return null;
    return entry;
  }

  public remove(id: string): boolean {
    const existing = this.list();
    const filtered = existing.filter((b) => b.id !== id);
    if (filtered.length === existing.length) return false;
    return this.persist(filtered);
  }

  public parseEntry(id: string) {
    const found = this.list().find((b) => b.id === id);
    if (!found) return null;
    return parseLabSnapshot(found.snapshotJson);
  }

  private persist(entries: SceneBookmarkEntry[]): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(this.storageKey, JSON.stringify(entries));
      return true;
    } catch {
      // Nếu đầy localStorage, giảm bớt bookmark cũ nhất và thử lại 1 lần
      try {
        if (entries.length > 1) {
          localStorage.setItem(this.storageKey, JSON.stringify(entries.slice(0, entries.length - 1)));
          return true;
        }
      } catch {
        // ignore
      }
      return false;
    }
  }
}
