import { BarChart3, Check, ChevronDown, Copy, Monitor, Moon, Sun, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { memberColor } from '../utils/memberColor';
import { secondaryButton } from '../utils/uiClasses';

export default function RoomHeader({
  roomName,
  currentUser,
  colors,
  onSwitchUser,
  copied,
  onCopyLink,
  onOpenAnalytics,
  theme,
  setTheme,
}) {
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'system' ? Monitor : Sun;
  const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';

  return (
    <header className="sticky top-0 z-40 border-b border-[#e6e3dc] bg-white">
      <div className="mx-auto flex min-h-14 max-w-[1600px] items-center justify-between gap-2 px-3 py-2 sm:min-h-16 sm:px-5 lg:px-7">
        <Link to="/" aria-label="Who2Pay home" className="flex min-w-0 items-center gap-2.5 text-[#0f172a]">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0f766e] text-white sm:h-9 sm:w-9">
            <Wallet className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <span className="truncate text-base font-bold tracking-tight sm:text-lg">{roomName}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setTheme(nextTheme)}
            aria-label={`Switch to ${nextTheme} theme`}
            title={`Theme: ${theme}. Click to switch to ${nextTheme}.`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#64748b] transition hover:bg-[#f1f5f9] lg:hidden"
          >
            <ThemeIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenAnalytics}
            aria-label="Analytics"
            title="Analytics"
            className={`${secondaryButton} !h-8 !w-8 !rounded-full !p-0 sm:!h-auto sm:!w-auto sm:!px-3 sm:!py-2`}
          >
            <BarChart3 aria-hidden="true" className="h-4 w-4" />
            <span className="sr-only sm:not-sr-only">Analytics</span>
          </button>
          <button
            type="button"
            onClick={onCopyLink}
            aria-label={copied ? 'Link copied' : 'Share room'}
            className={`${secondaryButton} !rounded-full !px-2.5 !py-2 sm:!px-3`}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span className="hidden min-[380px]:inline">{copied ? 'Copied' : 'Share'}</span>
          </button>
          <button
            type="button"
            onClick={onSwitchUser}
            aria-label={`Viewing as ${currentUser}`}
            className="inline-flex max-w-[112px] min-w-0 items-center gap-1.5 rounded-full border border-[#e6e3dc] bg-[#faf9f6] px-2 py-2 text-xs font-semibold text-[#334155] sm:max-w-none sm:px-3"
            title={`Viewing as ${currentUser}. Switch member`}
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: memberColor(currentUser, colors) }}
            />
            <span className="truncate">{currentUser}</span>
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </header>
  );
}
