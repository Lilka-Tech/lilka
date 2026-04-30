import { type IconName, iconMap } from '@/client/lilka/components/atoms/Icon/iconMap';

export interface CoworkFolderFavorite {
  name: string;
  icon: IconName;
  segments: string[];
}

export const COWORK_FOLDER_FAVORITES_STORAGE_KEY = 'lilka:cowork:folderFavorites';

export const DEFAULT_COWORK_FOLDER_FAVORITES: CoworkFolderFavorite[] = [
  { name: 'Recentes', icon: 'Clock', segments: ['~'] },
  { name: 'Downloads', icon: 'Download', segments: ['~', 'Downloads'] },
  { name: 'Documentos', icon: 'File', segments: ['~', 'Documents'] },
  { name: 'Projetos', icon: 'Folder', segments: ['~', 'Projects'] },
  { name: 'Desktop', icon: 'Box', segments: ['~', 'Desktop'] },
];

function isIconName(value: unknown): value is IconName {
  return typeof value === 'string' && value in iconMap;
}

function normalizeFavorite(value: unknown): CoworkFolderFavorite | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<CoworkFolderFavorite>;
  if (typeof record.name !== 'string' || record.name.trim().length === 0) return null;
  if (!Array.isArray(record.segments) || record.segments.length === 0 || record.segments.some((segment) => typeof segment !== 'string' || !segment))
    return null;
  return {
    name: record.name.trim(),
    icon: isIconName(record.icon) ? record.icon : 'Folder',
    segments: record.segments,
  };
}

export function readStoredCoworkFolderFavorites(): CoworkFolderFavorite[] {
  try {
    const raw = localStorage.getItem(COWORK_FOLDER_FAVORITES_STORAGE_KEY);
    if (!raw) return DEFAULT_COWORK_FOLDER_FAVORITES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COWORK_FOLDER_FAVORITES;
    const favorites = parsed.map(normalizeFavorite).filter((favorite): favorite is CoworkFolderFavorite => favorite !== null);
    return favorites;
  } catch {
    return DEFAULT_COWORK_FOLDER_FAVORITES;
  }
}

export function writeStoredCoworkFolderFavorites(favorites: CoworkFolderFavorite[]): void {
  try {
    localStorage.setItem(COWORK_FOLDER_FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
  } catch {
    /* ignore */
  }
}
