import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import type { AppUser } from '../types.ts';

export type ActivePortalView = 'order' | 'track' | 'restaurant' | 'ops';

interface PortalHeaderProps {
  activeView: ActivePortalView;
  onChangeView: (view: ActivePortalView) => void;
  user: AppUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function PortalHeader({ activeView, onChangeView, user, onSignIn, onSignOut }: PortalHeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const canSeeStaffPortals = Boolean(user?.canAccessStaffPortals);

  const navItems: { id: ActivePortalView; label: string }[] = [
    { id: 'order', label: 'Order Food' },
    { id: 'track', label: 'Track Order' },
    ...(canSeeStaffPortals
      ? [
          { id: 'restaurant' as const, label: 'Kitchen Portal' },
          { id: 'ops' as const, label: 'Operations' },
        ]
      : []),
  ];

  const handleSelect = (id: ActivePortalView) => {
    onChangeView(id);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E2E5E1]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('order')}
          className="text-base sm:text-lg font-bold tracking-tight text-[#141715] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Rwanda Cloud Kitchens
        </button>

        {/* Zone 2: Clean single-line text links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4B544F]" aria-label="Primary">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                  active
                    ? 'text-[#0F4C3A] border-[#0F4C3A]'
                    : 'border-transparent hover:text-[#141715]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="hidden sm:inline-flex items-center justify-center min-h-[38px] px-4 py-1.5 text-xs font-medium text-[#141715] bg-[#EFF2EE] rounded-lg hover:bg-[#E2E6E0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="hidden sm:inline-flex items-center justify-center min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg hover:bg-[#0A372A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Staff Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[#141715] hover:bg-[#EFF2EE] cursor-pointer"
            aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E2E5E1] bg-white px-4 py-3 flex flex-col gap-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`min-h-[44px] text-left px-3 rounded-lg text-sm font-medium cursor-pointer ${
                activeView === item.id
                  ? 'bg-[#EFF5F2] text-[#0F4C3A]'
                  : 'text-[#37413B] hover:bg-[#F3F5F2]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 mt-1 border-t border-[#E2E5E1]">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  setMobileOpen(false);
                }}
                className="w-full min-h-[44px] rounded-lg bg-[#EFF2EE] text-[#141715] text-sm font-medium cursor-pointer"
              >
                Sign Out ({user.email})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onSignIn();
                  setMobileOpen(false);
                }}
                className="w-full min-h-[44px] rounded-lg bg-[#0F4C3A] text-white text-sm font-medium cursor-pointer"
              >
                Staff Sign In
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
