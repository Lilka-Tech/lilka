import { type IconName, iconMap } from '@/client/lilka/components/atoms/Icon/iconMap';

export interface CoworkFolderFavorite {
  name: string;
  icon: IconName;
  segments: string[];
  locked?: boolean;
}

export const COWORK_FOLDER_FAVORITES_STORAGE_KEY = 'lilka:cowork:folderFavorites';

export const DEFAULT_COWORK_FOLDER_FAVORITES: CoworkFolderFavorite[] = [
  { name: 'Disco rígido', icon: 'HardDrive', segments: ['/'], locked: true },
  { name: 'Início', icon: 'Home', segments: ['~'] },
  { name: 'Mesa', icon: 'Box', segments: ['~', 'Desktop'] },
  { name: 'Documentos', icon: 'File', segments: ['~', 'Documents'] },
  { name: 'Downloads', icon: 'Download', segments: ['~', 'Downloads'] },
  { name: 'Imagens', icon: 'Image', segments: ['~', 'Pictures'] },
  { name: 'Músicas', icon: 'Music', segments: ['~', 'Music'] },
  { name: 'Filmes', icon: 'Film', segments: ['~', 'Movies'] },
];

const ROOT_FAVORITE = DEFAULT_COWORK_FOLDER_FAVORITES[0];

function isIconName(value: unknown): value is IconName {
  return typeof value === 'string' && value in iconMap;
}

export function coworkSegmentsToPath(segments: string[]): string {
  if (segments.length === 0) return '';
  if (segments[0] === '/') return segments.length === 1 ? '/' : `/${segments.slice(1).join('/')}`;
  return segments.join('/');
}

export function coworkPathToSegments(path: string): string[] {
  if (path === '/') return ['/'];
  if (path.startsWith('/')) return ['/', ...path.split('/').filter(Boolean)];
  return path.split('/').filter(Boolean);
}

export function coworkFavoriteKey(favorite: Pick<CoworkFolderFavorite, 'segments'>): string {
  return coworkSegmentsToPath(favorite.segments);
}

export function isLockedCoworkFavorite(favorite: Pick<CoworkFolderFavorite, 'segments' | 'locked'>): boolean {
  return favorite.locked === true || coworkSegmentsToPath(favorite.segments) === '/';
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
    locked: coworkSegmentsToPath(record.segments) === '/' || record.locked === true ? true : undefined,
  };
}

function normalizeFavorites(values: unknown): CoworkFolderFavorite[] {
  const parsedFavorites = Array.isArray(values)
    ? values.map(normalizeFavorite).filter((favorite): favorite is CoworkFolderFavorite => favorite !== null)
    : DEFAULT_COWORK_FOLDER_FAVORITES;
  const deduped = new Map<string, CoworkFolderFavorite>();
  deduped.set('/', ROOT_FAVORITE);
  for (const favorite of parsedFavorites) {
    const key = coworkFavoriteKey(favorite);
    deduped.set(key, key === '/' ? { ...ROOT_FAVORITE, ...favorite, locked: true } : favorite);
  }
  return [...deduped.values()];
}

export function readStoredCoworkFolderFavorites(): CoworkFolderFavorite[] {
  try {
    const raw = localStorage.getItem(COWORK_FOLDER_FAVORITES_STORAGE_KEY);
    if (!raw) return normalizeFavorites(DEFAULT_COWORK_FOLDER_FAVORITES);
    const parsed = JSON.parse(raw);
    return normalizeFavorites(parsed);
  } catch {
    return normalizeFavorites(DEFAULT_COWORK_FOLDER_FAVORITES);
  }
}

export function writeStoredCoworkFolderFavorites(favorites: CoworkFolderFavorite[]): void {
  try {
    localStorage.setItem(COWORK_FOLDER_FAVORITES_STORAGE_KEY, JSON.stringify(normalizeFavorites(favorites)));
  } catch {
    /* ignore */
  }
}
