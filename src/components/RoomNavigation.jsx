import { useEffect, useState } from 'react';
import {
  Activity,
  LayoutDashboard,
  LogOut,
  ReceiptText,
  UsersRound,
  WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CURRENCIES } from '../utils/currency';
import { ThemeSelector } from './roomUi';

const navigationItems = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', Icon: ReceiptText },
  { id: 'balances', label: 'Balances', Icon: WalletCards },
  { id: 'members', label: 'Members', Icon: UsersRound },
];

export default function RoomNavigation({
  theme,
  setTheme,
  currency,
  savingCurrency,
  onCurrencyChange,
  onOpenActivity,
  onOpenMembers,
  membersOpen,
}) {
  const [activeSection, setActiveSection] = useState('overview');

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return undefined;
    const observedSections = navigationItems
      .map(({ id }) => document.getElementById(id))
      .filter(Boolean);
    if (!observedSections.length) return undefined;
    const observer = new IntersectionObserver((entries) => {
      const visibleEntries = entries
        .filter((entry) => entry.isIntersecting)
        .sort((first, second) => second.intersectionRatio - first.intersectionRatio);
      if (visibleEntries[0]) setActiveSection(visibleEntries[0].target.id);
    }, { rootMargin: '-15% 0px -65% 0px', threshold: [0, 0.1, 0.4] });
    observedSections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const navigateTo = (event, id) => {
    event.preventDefault();
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <aside
        className="fixed left-0 top-16 z-20 hidden h-[calc(100vh-4rem)] w-[212px] flex-col border-r border-[#e5e7eb] bg-[#f4f4f4] px-3 py-5 lg:flex"
        style={{ left: 'max(0px, calc((100vw - 1600px) / 2))' }}
      >
        <nav aria-label="Room sections" className="space-y-1">
          {navigationItems.map(({ id, label, Icon }) => {
            const active = activeSection === id;
            const className = `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              active
                ? 'bg-white text-[#0f766e] shadow-sm'
                : 'text-[#64748b] hover:bg-white/70 hover:text-[#334155]'
            }`;
            if (id === 'members') {
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveSection(id);
                    onOpenMembers();
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={membersOpen}
                  className={`${className} w-full`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  {label}
                </button>
              );
            }
            return (
              <a
                key={id}
                href={`#${id}`}
                onClick={(event) => navigateTo(event, id)}
                aria-current={active ? 'location' : undefined}
                className={className}
              >
                <Icon className="h-[18px] w-[18px]" />
                {label}
              </a>
            );
          })}
        </nav>

        <div className="mt-auto space-y-4 border-t border-[#e5e7eb] pt-4">
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748b]" htmlFor="rail-currency">
            Room currency
            <select
              id="rail-currency"
              value={currency || 'PHP'}
              onChange={(event) => onCurrencyChange(event.target.value)}
              disabled={savingCurrency}
              className="room-currency-select mt-1.5 w-full rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-[10px] font-medium text-[#334155] disabled:opacity-50"
            >
              {CURRENCIES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <ThemeSelector theme={theme} setTheme={setTheme} />
          <div className="flex items-center justify-between">
            <button type="button" onClick={onOpenActivity} aria-label="Room activity" title="Room activity" className="rounded-lg p-2 text-[#64748b] transition hover:bg-white hover:text-[#0f766e]">
              <Activity className="h-4 w-4" />
            </button>
            <Link to="/" aria-label="Exit room" title="Exit room" className="rounded-lg p-2 text-[#64748b] transition hover:bg-white hover:text-[#be123c]">
              <LogOut className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </aside>

      <nav aria-label="Room sections" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-[#e5e7eb] bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1.5 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden">
        {navigationItems.map(({ id, label, Icon }) => {
          const active = activeSection === id;
          const className = `flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-medium transition ${
            active ? 'text-[#0f766e]' : 'text-[#64748b]'
          }`;
          if (id === 'members') {
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveSection(id);
                  onOpenMembers();
                }}
                aria-haspopup="dialog"
                aria-expanded={membersOpen}
                className={className}
              >
                <Icon className="h-[18px] w-[18px]" />
                {label}
              </button>
            );
          }
          return (
            <a
              key={id}
              href={`#${id}`}
              onClick={(event) => navigateTo(event, id)}
              aria-current={active ? 'location' : undefined}
              className={className}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </a>
          );
        })}
      </nav>
    </>
  );
}
