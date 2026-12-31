import type { ComponentType, CSSProperties } from 'react';
import {
  SiAndroidstudio,
  SiGradle,
  SiAnaconda,
  SiPoetry,
  SiUv,
  SiCypress,
  SiPuppeteer,
  SiElectron,
  SiNodedotjs,
  SiPnpm,
  SiYarn,
  SiBun,
  SiNpm,
  SiAndroid,
  SiFlutter,
  SiRust,
  SiComposer,
  SiLaravel,
  SiPhp,
  SiGo,
  SiPython,
  SiCocoapods,
  SiXcode,
  SiHomebrew,
  SiDocker,
  SiHuggingface,
  SiPytorch,
  SiUnity,
  SiUnrealengine,
  SiDotnet,
  SiRubyonrails,
  SiCplusplus,
  SiClaude,
  SiOpenai,
  SiGooglegemini,
  SiGithubcopilot,
  SiJetbrains,
  SiTelegram,
  SiDiscord,
  SiSpotify,
  SiVagrant,
  SiExpo,
  SiPrisma,
  SiKubernetes,
  SiHelm,
  SiKotlin,
  SiPrecommit,
  SiTrivy,
  SiTypescript,
  SiTerraform,
  SiElixir,
  SiZig,
  SiHaskell,
  SiGodotengine,
  SiApachemaven,
  SiScala,
  SiGooglechrome,
  SiFirefoxbrowser,
  SiSafari,
  SiBrave,
  SiArc,
  SiVivaldi,
  SiOpera,
} from 'react-icons/si';
import {
  Bot,
  Code2,
  Package,
  FolderCode,
  Wrench,
  Puzzle,
  HardDrive,
} from 'lucide-react';
import { brandKey } from './brandRules';

export interface BrandInfo {
  Icon: ComponentType<{ className?: string; style?: CSSProperties }>;
  color: string;
  name: string;
}

export const BRANDS: Record<string, BrandInfo> = {
  androidstudio: { Icon: SiAndroidstudio, color: '#3DDC84', name: 'Android Studio' },
  gradle: { Icon: SiGradle, color: '#1BA8CB', name: 'Gradle' },
  conda: { Icon: SiAnaconda, color: '#44A833', name: 'Conda' },
  poetry: { Icon: SiPoetry, color: '#60A5FA', name: 'Poetry' },
  uv: { Icon: SiUv, color: '#DE5FE9', name: 'uv' },
  playwright: { Icon: Package, color: '#2EAD33', name: 'Playwright' },
  cypress: { Icon: SiCypress, color: '#69D3A7', name: 'Cypress' },
  puppeteer: { Icon: SiPuppeteer, color: '#40B5A4', name: 'Puppeteer' },
  electron: { Icon: SiElectron, color: '#47848F', name: 'Electron' },
  node: { Icon: SiNodedotjs, color: '#339933', name: 'Node.js' },
  pnpm: { Icon: SiPnpm, color: '#F69220', name: 'pnpm' },
  yarn: { Icon: SiYarn, color: '#2C8EBB', name: 'Yarn' },
  bun: { Icon: SiBun, color: 'currentColor', name: 'Bun' },
  npm: { Icon: SiNpm, color: '#CB3837', name: 'npm' },
  android: { Icon: SiAndroid, color: '#3DDC84', name: 'Android' },
  flutter: { Icon: SiFlutter, color: '#02569B', name: 'Flutter' },
  rust: { Icon: SiRust, color: '#CE422B', name: 'Rust' },
  composer: { Icon: SiComposer, color: '#885630', name: 'Composer' },
  laravel: { Icon: SiLaravel, color: '#FF2D20', name: 'Laravel' },
  php: { Icon: SiPhp, color: '#777BB4', name: 'PHP' },
  go: { Icon: SiGo, color: '#00ADD8', name: 'Go' },
  python: { Icon: SiPython, color: '#3776AB', name: 'Python' },
  cocoapods: { Icon: SiCocoapods, color: '#EE3322', name: 'CocoaPods' },
  xcode: { Icon: SiXcode, color: '#147EFB', name: 'Xcode' },
  homebrew: { Icon: SiHomebrew, color: '#FBB040', name: 'Homebrew' },
  docker: { Icon: SiDocker, color: '#2496ED', name: 'Docker' },
  huggingface: { Icon: SiHuggingface, color: '#FFB000', name: 'Hugging Face' },
  pytorch: { Icon: SiPytorch, color: '#EE4C2C', name: 'PyTorch' },
  unity: { Icon: SiUnity, color: 'currentColor', name: 'Unity' },
  unreal: { Icon: SiUnrealengine, color: 'currentColor', name: 'Unreal Engine' },
  dotnet: { Icon: SiDotnet, color: '#512BD4', name: '.NET' },
  rails: { Icon: SiRubyonrails, color: '#CC0000', name: 'Ruby on Rails' },
  cpp: { Icon: SiCplusplus, color: '#00599C', name: 'C++' },
  claude: { Icon: SiClaude, color: '#D97757', name: 'Claude' },
  openai: { Icon: SiOpenai, color: '#10A37F', name: 'OpenAI' },
  gemini: { Icon: SiGooglegemini, color: '#8E75B2', name: 'Gemini' },
  copilot: { Icon: SiGithubcopilot, color: 'currentColor', name: 'GitHub Copilot' },
  cursor: { Icon: Bot, color: 'currentColor', name: 'Cursor' },
  vscode: { Icon: Code2, color: '#007ACC', name: 'VS Code' },
  jetbrains: { Icon: SiJetbrains, color: 'currentColor', name: 'JetBrains' },
  ai: { Icon: Bot, color: '#D97757', name: 'AI' },
  telegram: { Icon: SiTelegram, color: '#26A5E4', name: 'Telegram' },
  discord: { Icon: SiDiscord, color: '#5865F2', name: 'Discord' },
  spotify: { Icon: SiSpotify, color: '#1DB954', name: 'Spotify' },
  chrome: { Icon: SiGooglechrome, color: '#4285F4', name: 'Chrome' },
  firefox: { Icon: SiFirefoxbrowser, color: '#FF7139', name: 'Firefox' },
  safari: { Icon: SiSafari, color: '#0FB5EE', name: 'Safari' },
  brave: { Icon: SiBrave, color: '#FB542B', name: 'Brave' },
  arc: { Icon: SiArc, color: '#FCBFBD', name: 'Arc' },
  vivaldi: { Icon: SiVivaldi, color: '#EF3939', name: 'Vivaldi' },
  opera: { Icon: SiOpera, color: '#FF1B2D', name: 'Opera' },
  terraform: { Icon: SiTerraform, color: '#844FBA', name: 'Terraform' },
  elixir: { Icon: SiElixir, color: '#8B5CF6', name: 'Elixir' },
  zig: { Icon: SiZig, color: '#F7A41D', name: 'Zig' },
  haskell: { Icon: SiHaskell, color: '#8F6BB3', name: 'Haskell' },
  godot: { Icon: SiGodotengine, color: '#478CBF', name: 'Godot' },
  maven: { Icon: SiApachemaven, color: '#C71A36', name: 'Maven' },
  scala: { Icon: SiScala, color: '#DC322F', name: 'Scala' },
  expo: { Icon: SiExpo, color: 'currentColor', name: 'Expo' },
  prisma: { Icon: SiPrisma, color: 'currentColor', name: 'Prisma' },
  kubernetes: { Icon: SiKubernetes, color: '#326CE5', name: 'Kubernetes' },
  helm: { Icon: SiHelm, color: '#277A9F', name: 'Helm' },
  kotlin: { Icon: SiKotlin, color: '#7F52FF', name: 'Kotlin' },
  precommit: { Icon: SiPrecommit, color: '#FAB040', name: 'pre-commit' },
  trivy: { Icon: SiTrivy, color: '#1904DA', name: 'Trivy' },
  typescript: { Icon: SiTypescript, color: '#3178C6', name: 'TypeScript' },
  vagrant: { Icon: SiVagrant, color: '#1563FF', name: 'Vagrant' },
};

const GROUP_ICONS: Record<string, ComponentType<{ className?: string; style?: CSSProperties }>> = {
  'Projects': FolderCode,
  'Dev Tools': Wrench,
  'AI Tools': Bot,
  'Editors': Puzzle,
  'System & Apps': HardDrive,
};

export function groupIcon(group: string): ComponentType<{ className?: string; style?: CSSProperties }> {
  return GROUP_ICONS[group] ?? Package;
}

export function brandFor(item: Pick<CleanupItem, 'file_type' | 'type' | 'group'>): BrandInfo {
  const key = brandKey(item.file_type, item.type);
  if (key && BRANDS[key]) {
    return BRANDS[key];
  }

  const FallbackIcon = groupIcon(item.group);
  return {
    Icon: FallbackIcon,
    color: 'currentColor',
    name: item.group,
  };
}

/** Brand colors are made for white pages; a little darker, a white mark stays readable on them. */
export const tileColor = (color: string) =>
  color === 'currentColor' ? '#5b5f66' : `color-mix(in srgb, ${color} 84%, #000)`;

export function BrandTile({ item }: { item: Pick<CleanupItem, 'file_type' | 'type' | 'group'> }) {
  const brand = brandFor(item);
  const Icon = brand.Icon;
  const color = tileColor(brand.color);

  return (
    <span
      aria-hidden
      title={brand.name}
      className="w-[38px] h-[38px] rounded-xl grid place-items-center shrink-0 text-white"
      style={{ background: color, boxShadow: `inset 0 1px 1px rgba(255,255,255,.5), 0 3px 8px -2px ${color}` }}
    >
      <Icon className="w-[21px] h-[21px]" />
    </span>
  );
}
