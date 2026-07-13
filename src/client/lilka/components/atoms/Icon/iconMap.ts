/** biome-ignore-all lint/style/useNamingConvention: PascalCase keys mirror the mock identifiers (e.g. `I.Chev`) intentionally */
import {
  ArrowRight,
  Bell,
  Bolt,
  Bot,
  Box,
  Briefcase,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CirclePlay,
  CircleStop,
  Clock,
  Code,
  Copy,
  Cpu,
  Database,
  DollarSign,
  Download,
  Ellipsis,
  EllipsisVertical,
  Eye,
  EyeOff,
  FileText,
  Film,
  Flag,
  Folder,
  FolderOpen,
  Funnel,
  GitBranch,
  Globe,
  HardDrive,
  Hash,
  Home,
  Image,
  Layers,
  LayoutGrid,
  List,
  Lock,
  LogIn,
  Mail,
  Menu,
  MessageSquare,
  MessageSquareText,
  Minimize2,
  Minus,
  Moon,
  Music,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Split,
  Square,
  Star,
  Store,
  Sun,
  Terminal,
  Trash2,
  User,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { Logo } from './customIcons/Logo';

/**
 * Icon registry. Keys mirror the short identifiers used by the original
 * mock (e.g. `I.Chev`, `I.Sparkles`) so designs can be ported verbatim.
 *
 * Most names map to a `lucide-react` export; a few intentional translations
 * are documented inline. Custom glyphs (e.g. `Logo`) live in `./customIcons`.
 */
export const iconMap = {
  // Navigation / chevrons
  Chev: ChevronDown,
  ChevL: ChevronLeft,
  ChevR: ChevronRight,
  Arrow: ArrowRight,

  // Brand
  Logo,

  // Editorial / agency / app surfaces
  Sparkles,
  Split, // graph-split / fork
  Flag,
  Console: Terminal,
  Chat: MessageSquare,
  Cowork: Users,
  CodeM: Code, // monaco / code module
  Agency: Briefcase,
  Agents: Bot,
  Market: Store,

  // Generic actions
  Search,
  Plus,
  X,
  Send,
  Copy,
  Refresh: RefreshCw,
  Download,
  Settings,
  Sliders: SlidersHorizontal,
  Filter: Funnel, // lucide-react 1.x renamed Filter -> Funnel
  Paperclip,
  Check,
  Minus,
  Moon,
  Sun,
  Trash: Trash2,

  // Domain entities
  Tool: Wrench,
  Model: Cpu,
  Web: Globe,
  File: FileText,
  DB: Database,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Image,
  Film,
  Music,
  Mail,
  Bell,
  User,
  Prompt: MessageSquareText,

  // Status / favorites
  Eye,
  EyeOff,
  Star,
  StarF: Star, // filled variant — caller passes fill="currentColor" via props
  Bolt,
  Zap,

  // Playback
  Play,
  PlayO: CirclePlay,
  Stop: CircleStop,
  Record: Circle,

  // Layout / structure
  Code,
  Git: GitBranch,
  Branch: GitBranch,
  Layers,
  Box,
  Clock,
  List,
  Lock,
  LogIn,
  Pencil,
  Grid: LayoutGrid,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Minimize: Minimize2,
  Dollar: DollarSign,
  Dots: Ellipsis,
  Dots2: EllipsisVertical,
  Menu,
  Hash,
  Square,
  Terminal,
} as const;

export type IconName = keyof typeof iconMap;

/** All icon names, alphabetised — handy for the foundation gallery. */
export const iconNames: readonly IconName[] = (Object.keys(iconMap) as IconName[]).sort();
